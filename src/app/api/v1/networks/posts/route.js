/**
 * @file api/v1/posts/route.js
 * @description Fetches indexed posts with multichain support filtering by chain_id, computes live engagement metrics from the unified posts table, and verifies viewer likes.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { communityJoin, communityJoinPin } from '@/lib/communityJoin'
import { fulfillUniversalProfiles } from '@/lib/profileHelper'
import { attachTipUsdTotals } from '@/lib/tipTotals'
import { attachSalesUsdTotals } from '@/lib/salesTotals'
import { readFollowingAddresses } from '@/lib/socialFollows'
import { hasTable } from '@/lib/schema'
import { HUPSTER_TAG } from '@/lib/roles'
import { blockedFeedFilter, readUserBlocks } from '@/lib/blockUsers'
import { normalizeAddress } from '@/lib/address'

export const runtime = 'nodejs'

// An anonymous feed page is byte-identical for every caller with the same query, so it can sit on
// the CDN and absorb the background polls instead of running the query per reader. Anything with a
// viewer attached carries per-reader state (has_liked, has_bookmarked, community seats) and must
// never be shared. CDN-Cache-Control is set alongside because Next rewrites Cache-Control on
// dynamic route handlers — the edge reads the CDN- header in preference.
const ANON_FEED_CACHE = 'public, max-age=0, s-maxage=20, stale-while-revalidate=60'
const ANON_FEED_CDN_CACHE = 'public, s-maxage=20, stale-while-revalidate=60'

const feedCacheHeaders = (viewerAddress) =>
  viewerAddress
    ? { 'Cache-Control': 'private, no-store' }
    : { 'Cache-Control': ANON_FEED_CACHE, 'CDN-Cache-Control': ANON_FEED_CDN_CACHE }

// Pinned to the current HupCommunity deployment per network — an unpinned join multiplies every
// community post by the number of deployments that chain has hosted (see lib/communityJoin.js)
const COMMUNITY_JOIN = communityJoin()

// The viewer holds an active seat in the row's community. Binds ONE placeholder (the viewer
// address). Pinned to the current deployment per network the same way COMMUNITY_JOIN is, so a
// seat on a retired deployment that happened to reuse the id can't unlock the post. LOWER() on
// the wallet because cidex stores checksummed addresses in binary-collated columns.
const VIEWER_IS_MEMBER = `EXISTS (
  SELECT 1 FROM community_members cm
  WHERE cm.network_id = p.network_id
    AND cm.community_id = p.community_id
    AND LOWER(cm.wallet_address) = LOWER(?)
    AND cm.is_member = 1
    AND cm.is_banned = 0${communityJoinPin('cm')}
)`

// --- Trending feed configuration ---
// Velocity ranking: posts are scored by engagement RECEIVED inside a trailing
// window (not by post age), so an older post that catches fire can still trend.
// The ranked candidate list is identical for every viewer, so it is cached in
// module scope; only the viewer's community-membership filter and viewer flags
// (has_liked/has_bookmarked) run per request.
const TRENDING_CACHE_TTL_MS = 60_000
const TRENDING_CANDIDATE_LIMIT = 100
const TRENDING_MIN_SCORE = 2
const TRENDING_WINDOWS_HOURS = [24, 168] // 24h first; 7-day fallback keeps a quiet network from an empty tab
const TRENDING_COMMENT_WEIGHT = 3 // comments are costlier to fake than likes

const trendingCache = new Map()

// --- Shorts feed column probe ---
// posts.has_video is a stored generated column applied by hand (cidex/scripts/add-posts-has-video.sql),
// and a deploy is a separate action from a migration — so this code can and does reach a database
// where that ALTER has not been run yet. Naming a column that isn't there fails the entire query,
// which took the whole shorts feed down with a 500 rather than merely losing the index. The feed is
// therefore expressed against whichever form the database actually has: the column where it exists,
// otherwise the same JSON walk inline, which is what the column stores anyway.
const HAS_VIDEO_COLUMN_PREDICATE = 'p.has_video = 1'
const HAS_VIDEO_INLINE_PREDICATE =
  "(JSON_VALID(p.content) AND JSON_SEARCH(p.content, 'one', 'video', NULL, '$.elements[1].data.items[*].type') IS NOT NULL)"

// Re-probed at most this often while the answer is "no". A "yes" is cached for the life of the
// process — a column cannot un-exist — so applying the migration to a live database promotes the
// fast path on its own, without waiting for a redeploy to recycle the instance.
const HAS_VIDEO_PROBE_RETRY_MS = 5 * 60_000

let hasVideoColumn = false
let hasVideoProbedAt = 0

const shortsPredicate = async () => {
  if (hasVideoColumn) return HAS_VIDEO_COLUMN_PREDICATE
  if (hasVideoProbedAt && Date.now() - hasVideoProbedAt < HAS_VIDEO_PROBE_RETRY_MS) return HAS_VIDEO_INLINE_PREDICATE

  hasVideoProbedAt = Date.now()
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posts' AND COLUMN_NAME = 'has_video' LIMIT 1`
    )
    hasVideoColumn = rows.length > 0
  } catch (error) {
    /* A failed probe says nothing about the column, so fall back to the form that always parses.
       A real connection problem surfaces on the feed query itself a moment later. */
    console.error('[posts] has_video probe failed:', error)
    hasVideoColumn = false
  }

  if (!hasVideoColumn) {
    console.warn('[posts] posts.has_video is missing — the shorts feed is scanning content JSON. Apply cidex/scripts/add-posts-has-video.sql.')
  }

  return hasVideoColumn ? HAS_VIDEO_COLUMN_PREDICATE : HAS_VIDEO_INLINE_PREDICATE
}

// --- Author cooldown (chronological discovery feeds) ---
// Posting is onchain, so nothing can rate-limit a spammer at write time — the feed has to do it
// at read time. Each author gets at most AUTHOR_BURST_CAP posts per AUTHOR_BURST_WINDOW_HOURS
// bucket and AUTHOR_DAILY_CAP per day; the overflow never enters the feed (it stays reachable on
// the author's profile and by permalink). Buckets are fixed wall-clock slices rather than a
// rolling gap so the ranking is deterministic — an offset-paginated feed whose filter depends on
// which rows preceded it would shift posts between pages.
const AUTHOR_BURST_WINDOW_HOURS = 1
const AUTHOR_BURST_CAP = 2
const AUTHOR_DAILY_CAP = 6

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)

    // Pagination parameters
    const page = parseInt(searchParams.get('page')) || 1
    const limit = parseInt(searchParams.get('limit')) || 20
    const offset = (page - 1) * limit

    // Filters and viewer context
    const networkId = searchParams.get('network_id')
    const walletAddress = searchParams.get('wallet_address')
    const communityId = searchParams.get('community_id')
    const viewerAddress = searchParams.get('viewer_address')
    const feedType = searchParams.get('feed_type')
    const postType = searchParams.get('post_type')

    // Trending is viewer-independent in its ranking, so it short-circuits into
    // its own cached pipeline before the per-viewer query below.
    if (feedType === 'trending') {
      return await handleTrendingFeed({ networkId, viewerAddress, page, limit, offset })
    }

    // "Following" mode reads the one follow graph (offchain plus LUKSO, config/socialGraph.js), so
    // it is the same list on every network; an empty one short-circuits before the feed query.
    let followingAddresses = null
    if (feedType === 'following') {
      if (!networkId || !viewerAddress) {
        return NextResponse.json(
          { success: false, error: 'feed_type=following requires network_id and viewer_address' },
          { status: 400 },
        )
      }

      const addresses = await readFollowingAddresses(pool, viewerAddress.toLowerCase())
      if (addresses.length === 0) {
        return NextResponse.json({
          success: true,
          data: [],
          nextPage: null,
          meta: { page, count: 0, hasMore: false, followingSupported: true },
        })
      }
      followingAddresses = addresses
    }

    // WHERE clause and its params are built separately from the SELECT so the same filters can
    // drive both the page query and the profile total-count query below.
    // `reply` (the profile's Replies tab) inverts the comment exclusion, matching a reply the same
    // two ways the per-post comments route and total_comments do: is_comment, or a non-zero
    // parent_id on a comment-typed row.
    let whereClause = postType === 'reply'
      ? ` WHERE (p.is_comment IS NOT NULL OR (NULLIF(p.parent_id, 0) IS NOT NULL AND p.content_type = 1)) AND p.is_deleted = 0`
      : ` WHERE p.is_comment IS NULL AND p.is_deleted = 0`
    const whereParams = []
    const blockedAddresses = await readUserBlocks(pool, viewerAddress)
    const blockFilter = blockedFeedFilter(blockedAddresses)
    whereClause += blockFilter.sql
    whereParams.push(...blockFilter.params)

    // "Premium" (bazaar) = posts with an active HupBazaar listing. Listings live onchain keyed
    // by postId with no enumeration, so this reads the store_listings discovery index, which
    // the cidex indexer maintains from ItemListed/ItemUpdated/ItemBought events. Everything
    // else — ordering, visibility rules, pagination — rides the same pipeline as the home feed.
    if (feedType === 'premium') {
      whereClause += ` AND EXISTS (
        SELECT 1 FROM store_listings sl
        WHERE sl.network_id = p.network_id AND sl.post_id = p.id AND sl.is_active = 1
      )`
    }

    // "NFT" (market) = posts carrying an active (1) or sold (2) HupTrade listing —
    // cancelled (3) stays hidden. The listing reference lives inside the post's content
    // JSON; the nft_listing_id generated column (maintained by the cidex schema)
    // materializes it so this joins against the nft_listings replay state the cidex
    // runTradeSync runner keeps current.
    if (feedType === 'nft') {
      whereClause += ` AND p.nft_listing_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM nft_listings nl
        WHERE nl.network_id = p.network_id AND nl.listing_id = p.nft_listing_id AND nl.status IN (1, 2)
      )`
    }

    // "Hupsters" = the /hupsters proof feed: posts by current Hupsters that carry #hupsters, each
    // linking to what they published elsewhere, so anyone can check the link and tip from here.
    // Read off user_roles live, so a revoked Hupster's posts leave the feed with the mark.
    if (feedType === 'hupsters') {
      if (!(await hasTable('user_roles'))) {
        return NextResponse.json({ success: true, data: [], nextPage: null, meta: { page, count: 0, hasMore: false } })
      }
      whereClause += ` AND p.wallet_address IN (SELECT r.wallet_address FROM user_roles r WHERE r.role = 'ambassador')
        AND p.content LIKE ?`
      whereParams.push(`%#${HUPSTER_TAG}%`)
    }

    // "Shorts" = posts carrying at least one video attachment. Normally has_video, a generated
    // column (cidex/scripts/add-posts-has-video.sql) that runs the JSON walk at write time, so this
    // stays a plain indexed per-row check inside the paginated derived table rather than a scan
    // that parses every post's content on every page. Where that column has not been applied yet
    // the same walk runs inline instead — slower, but a feed that scans beats a feed that 500s.
    if (feedType === 'shorts') {
      whereClause += ` AND ${await shortsPredicate()}`
    }

    // Home-tab feeds pass exclude_nft=1 so posts carrying a HupTrade NFT listing live only
    // in the dedicated NFT tab. nft_listing_id is a generated column, so the first predicate
    // is a plain per-row check inside the paginated derived table. Reposts and quotes render
    // the ORIGINAL post's listing module client-side, so the sale leaks through them too:
    // the EXISTS resolves the referenced post (is_repost holds its id; quotes keep it in
    // content.quoteOf, mirroring the nft_listing_id column's own JSON_VALUE extraction) via
    // a primary-key point lookup and hides the wrapper when the target sells an NFT.
    if (searchParams.get('exclude_nft') === '1' && feedType !== 'nft') {
      whereClause += ` AND p.nft_listing_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM posts orig
        WHERE orig.network_id = p.network_id
          AND orig.id = COALESCE(
            NULLIF(p.is_repost, 0),
            CASE WHEN JSON_VALID(p.content) THEN CAST(JSON_VALUE(p.content, '$.quoteOf') AS UNSIGNED) ELSE NULL END
          )
          AND orig.nft_listing_id IS NOT NULL
      )`
    }

    // The profile splits a wallet's timeline across two tabs: `original` drops repost rows
    // (Posts), `repost` keeps only them (Reposts). Quote posts carry the author's own
    // commentary, so they stay with the originals. is_repost is NULL on a normal post, but
    // older indexed rows can hold 0 — both mean "not a repost". Living in whereClause keeps
    // the tab's meta.total count in step with the list it labels.
    if (postType === 'repost') {
      whereClause += ` AND COALESCE(p.is_repost, 0) <> 0`
    } else if (postType === 'original') {
      whereClause += ` AND COALESCE(p.is_repost, 0) = 0`
    } else if (postType === 'media') {
      // The profile's Media tab: the author's own posts carrying at least one attachment. Media
      // lives at elements[1].data.items (the same slot has_video walks), and the wallet filter
      // below narrows the scan to one author before this JSON check runs per row.
      whereClause += ` AND COALESCE(p.is_repost, 0) = 0
        AND JSON_VALID(p.content) AND JSON_LENGTH(p.content, '$.elements[1].data.items') > 0`
    }

    // Apply dynamic filters using the direct performance indexes set on the posts table
    if (networkId) {
      whereClause += ` AND p.network_id = ?`
      whereParams.push(networkId)
    }
    if (followingAddresses) {
      whereClause += ` AND p.wallet_address IN (${followingAddresses.map(() => '?').join(',')})`
      whereParams.push(...followingAddresses)
    } else if (walletAddress) {
      whereClause += ` AND p.wallet_address = ?`
      whereParams.push(walletAddress)
    }
    if (communityId) {
      whereClause += ` AND p.community_id = ?`
      whereParams.push(communityId)
    } else if (walletAddress && !followingAddresses) {
      // A profile timeline is a deliberate look at one author, so it keeps the widest rule the
      // chain allows. A community post surfaces on TWO independent axes — the same split the
      // contract itself makes, and the reason this can't be read off `membership_type` alone:
      //
      //   is_encrypted   whether posts are sealed (cidex sets it from KeyInitialized)
      //   membership_type  the AdmissionMode enum: 0 Open, 1-4 gated
      //
      // ENCRYPTED communities never appear here at all — not even for their own members and
      // authors. Their content only decrypts inside the community room (it needs the vault
      // unlocked and the right key version), so listing it elsewhere shows a member ciphertext
      // and shows everyone else the author-plus-existence metadata that the sealing was meant
      // to withhold. The room is the one place these belong.
      //
      // UNENCRYPTED communities: Open (0) is public and surfaces for everyone; gated ones (1-4)
      // are readable by anyone who queries the chain, but the community drew a line around
      // itself, so their posts are listed only for the author or an active member. Unresolvable
      // communities (comm row not indexed yet) stay hidden for all viewers.
      if (viewerAddress) {
        whereClause += ` AND (
          p.community_id IS NULL
          OR (
            comm.is_encrypted = 0
            AND (comm.membership_type = 0 OR LOWER(p.wallet_address) = LOWER(?) OR ${VIEWER_IS_MEMBER})
          )
        )`
        whereParams.push(viewerAddress, viewerAddress)
      } else {
        // Anonymous viewers (no connected wallet) only ever see open, unencrypted communities.
        whereClause += ` AND (p.community_id IS NULL OR (comm.membership_type = 0 AND comm.is_encrypted = 0))`
      }
    } else if (viewerAddress) {
      // Home-style feeds (For you, network tabs, NFTs, Bazaar, Shorts, Following) are the
      // viewer's own timeline, and a community belongs in it only once the viewer has joined:
      // an Open community is joinable by anyone, but it is still a room, not a broadcast, so
      // its posts reach the home feeds of members alone (plus the author's own). Encrypted
      // communities stay out for everyone, for the reasons the profile rule spells out, and
      // unresolvable ones (comm row not indexed yet) fail the is_encrypted test the same way.
      whereClause += ` AND (
        p.community_id IS NULL
        OR (comm.is_encrypted = 0 AND (LOWER(p.wallet_address) = LOWER(?) OR ${VIEWER_IS_MEMBER}))
      )`
      whereParams.push(viewerAddress, viewerAddress)
    } else {
      // No wallet, no seats: an anonymous home feed carries no community posts at all.
      whereClause += ` AND p.community_id IS NULL`
    }

    // Profile feeds show a total post count next to each tab, so a wallet-scoped request also gets
    // the full filtered count (page-independent) in meta.total.
    const isProfileScope = Boolean(walletAddress && !followingAddresses)
    const countTotal = async () => {
      const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM posts p
         JOIN networks n ON p.network_id = n.id
         ${COMMUNITY_JOIN}
         ${whereClause}`,
        whereParams,
      )
      return Number(countRows[0]?.total ?? 0)
    }

    // The profile's closed tabs only need their badge number, not a hydrated page: the count is
    // one indexed COUNT(*), the page is a dozen correlated subqueries per post.
    if (searchParams.get('count_only') === '1' && isProfileScope) {
      return NextResponse.json({
        success: true,
        data: [],
        nextPage: null,
        meta: { page, count: 0, total: await countTotal(), hasMore: false },
      }, { headers: feedCacheHeaders(viewerAddress) })
    }

    // Sort within the filtered profile list so a pin cannot expose a hidden post or repeat across pages.
    const showPins = isProfileScope && postType === 'original' && !networkId && !communityId && !feedType &&
      await hasTable('profile_pins')
    const chronologicalOrder = `p.created_at DESC, p.id DESC${showPins ? ', p.network_id DESC' : ''}`
    // Push the viewer address parameter first (twice) if it exists to match the conditional subquery placements
    const queryParams = []
    if (viewerAddress) {
      queryParams.push(viewerAddress, viewerAddress)
    }
    if (showPins) queryParams.push(normalizeAddress(walletAddress))
    queryParams.push(...whereParams)

    // Discovery feeds (home, premium, nft) rate-limit each author so a single wallet can't own
    // the timeline. Profile timelines, community rooms and following are deliberate subscriptions
    // to one author or one room, so they stay complete; trending does its own per-author dedup.
    // The Hupsters proof feed is a review queue — every proof has to reach its tippers.
    const applyAuthorCooldown = !walletAddress && !communityId && feedType !== 'following' && feedType !== 'hupsters'

    // Paginate FIRST inside a derived table (filter + sort on the bare posts table), then join
    // back to hydrate the page. Applying whereClause directly to buildPostSelect let the
    // optimizer materialize the metric subqueries for EVERY matching post before the filesort,
    // so LIMIT never limited the work (14s unfiltered feeds in production).
    const pageSubquery = applyAuthorCooldown
      ? `SELECT pid, pnid FROM (${buildAuthorCooldownRanking(whereClause)}) ranked
         WHERE (burst_seq <= ${AUTHOR_BURST_CAP} AND day_seq <= ${AUTHOR_DAILY_CAP})
           ${viewerAddress ? `OR LOWER(pwallet) = LOWER(?)` : ''}
         ORDER BY pcreated DESC, pid DESC
         LIMIT ? OFFSET ?`
      : `SELECT p.id AS pid, p.network_id AS pnid ${showPins ? ', pin.post_id IS NOT NULL AS is_pinned' : ''}
         FROM posts p
         ${showPins ? 'LEFT JOIN profile_pins pin ON pin.wallet_address = ? AND pin.network_id = p.network_id AND pin.post_id = p.id' : ''}
         ${COMMUNITY_JOIN}
         ${whereClause}
         ORDER BY ${showPins ? 'is_pinned DESC, ' : ''}${chronologicalOrder}
         LIMIT ? OFFSET ?`

    const query = `${buildPostSelect(viewerAddress, showPins)}
      JOIN (
        ${pageSubquery}
      ) page ON page.pid = p.id AND page.pnid = p.network_id
      ORDER BY ${showPins ? 'page.is_pinned DESC, ' : ''}${chronologicalOrder}`
    // The exemption placeholder sits after the WHERE params and before LIMIT/OFFSET in the SQL text
    if (applyAuthorCooldown && viewerAddress) queryParams.push(viewerAddress)
    queryParams.push(limit + 1, offset)

    /* Execute using standardized pool */
    const [rows] = await pool.execute(query, queryParams)

    const total = isProfileScope ? await countTotal() : null

    // Handle "Has More" for infinite scroll
    const hasMore = rows.length > limit
    const postsToSend = hasMore ? rows.slice(0, limit) : rows
    const nextPage = hasMore ? page + 1 : null
    const pinned = showPins && postsToSend.find((row) => row.is_pinned)
    // Profile ordering belongs to this feed's metadata, never to the shared post cache.
    if (showPins) {
      for (const post of postsToSend) delete post.is_pinned
    }

    // Fulfill any missing Universal Profile fields
    await fulfillUniversalProfiles(postsToSend, pool)

    // Dollars for the tip badge — costs nothing on pages where nothing was tipped
    await attachTipUsdTotals(postsToSend)
    await attachSalesUsdTotals(postsToSend)

    // Hydrate repost rows with their original post and commented rows with their
    // newest reply, so the client renders both without per-card round trips.
    await attachRepostOriginals(postsToSend, viewerAddress)
    await attachLastComments(postsToSend, viewerAddress)
    if (postType === 'reply') await attachReplyParents(postsToSend)

    return NextResponse.json({
      success: true,
      data: postsToSend.map(post => ({
        ...post,
        // Map the boolean identifier to match your frontend expectations cleanly
        is_liked: Boolean(post.has_liked),
        is_bookmarked: Boolean(post.has_bookmarked),
        // Safely handle IPFS JSON data
        content: parseIPFSContent(post.content)
      })),
      nextPage,
      meta: {
        page,
        count: postsToSend.length,
        ...(showPins && { pinnedPostKey: pinned ? `${pinned.network_id}:${pinned.id}` : null }),
        total,
        hasMore,
        filter_chain_id: networkId || 'all',
        filter_community_id: communityId || null
      }
    }, { headers: feedCacheHeaders(viewerAddress) })

  } catch (error) {
    console.error('[POSTS_FETCH_ERROR]:', error.message)
    return NextResponse.json(
      { success: false, error: 'Failed to fetch posts' }, 
      { status: 500 }
    )
  }
}

/**
 * Helper to safely handle IPFS JSON data stored in the DB
 */
function parseIPFSContent(content) {
  try {
    return JSON.parse(content)
  } catch (e) {
    return content
  }
}

/**
 * Tags reply rows with the post they answer under `reply_parent` ({ id, wallet_address,
 * display_name }) so the profile's Replies tab can say who each reply was to. One point-lookup
 * query per page; the parent id resolves the way PostDetails does (parent_id, else is_comment).
 */
async function attachReplyParents(rows) {
  const parentIdOf = (row) => Number(row.parent_id) || Number(row.is_comment) || null
  const pairs = [
    ...new Map(
      rows
        .filter((row) => parentIdOf(row))
        .map((row) => [`${row.network_id}:${parentIdOf(row)}`, [parentIdOf(row), row.network_id]]),
    ).values(),
  ]
  if (pairs.length === 0) return

  const [parentRows] = await pool.execute(
    `SELECT p.id, p.network_id, p.wallet_address, u.name AS display_name
     FROM posts p
     LEFT JOIN users u ON p.wallet_address = u.wallet_address
     WHERE (p.id, p.network_id) IN (${pairs.map(() => '(?, ?)').join(', ')})`,
    pairs.flat(),
  )
  await fulfillUniversalProfiles(parentRows, pool)

  const byKey = new Map(parentRows.map((row) => [`${row.network_id}:${row.id}`, row]))
  rows.forEach((row) => {
    const parent = byKey.get(`${row.network_id}:${parentIdOf(row)}`)
    if (!parent) return
    row.reply_parent = {
      id: parent.id,
      wallet_address: parent.wallet_address,
      display_name: parent.display_name ?? null,
    }
  })
}

/**
 * Hydrates repost rows in place with their original post under `repost_original`.
 * A repost row only carries the original's id (is_repost), so without this every
 * repost card pays an N+1 getPostById round trip after the feed paints — the
 * lone card-level shimmer in an otherwise loaded feed. One point-lookup query
 * per page, and only when the page actually contains repost rows. The select
 * mirrors the single-post route (viewer repost/bookmark state included) because
 * the embed replaces exactly that client fetch — dropping fields would regress
 * the repost menu's Undo state.
 */
async function attachRepostOriginals(rows, viewerAddress) {
  const repostRows = rows.filter((row) => Number(row.is_repost || 0) !== 0)
  if (repostRows.length === 0) return

  // Dedupe on (network, original id) — several reposts on a page can point at one post
  const pairs = [
    ...new Map(repostRows.map((row) => [`${row.network_id}:${row.is_repost}`, [row.is_repost, row.network_id]])).values(),
  ]

  const queryParams = []
  if (viewerAddress) {
    queryParams.push(viewerAddress, viewerAddress, viewerAddress, viewerAddress, viewerAddress)
  }
  pairs.forEach(([postId, networkId]) => queryParams.push(postId, networkId))

  const query = `
      SELECT
        p.*,
        u.name as display_name,
        u.profileImage as profile_image,
        n.name as network_name,
        n.explorer_url,
        comm.name as community_name,
        (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id AND network_id = p.network_id AND is_active = 1) as total_likes,
        (
          (SELECT COUNT(*) FROM posts child WHERE child.is_comment = p.id AND child.network_id = p.network_id
            AND child.contract_address <=> p.contract_address AND child.is_deleted = 0)
          + (SELECT COUNT(*) FROM posts child WHERE child.network_id = p.network_id
            AND child.contract_address <=> p.contract_address AND child.parent_id = p.id
            AND child.parent_id <> 0 AND child.is_deleted = 0
            AND NOT (child.is_comment <=> p.id)
            AND (child.content_type = 1 OR child.is_comment IS NOT NULL))
        ) as total_comments,
        (SELECT COUNT(*) FROM posts WHERE is_repost = p.id AND network_id = p.network_id AND is_deleted = 0)
        + (SELECT COUNT(*) FROM posts q WHERE q.network_id = p.network_id AND q.is_deleted = 0
           AND CASE WHEN JSON_VALID(q.content) THEN JSON_UNQUOTE(JSON_EXTRACT(q.content, '$.quoteOf')) = CAST(p.id AS CHAR) ELSE 0 END) as total_reposts,
        (SELECT COUNT(*) FROM post_views WHERE post_id = p.id AND network_id = p.network_id) as total_views,
        (SELECT COUNT(*) FROM tips WHERE post_id = p.id AND network_id = p.network_id) as total_tips,
        (SELECT COUNT(*) FROM user_reports WHERE post_id = p.id AND network_id = p.network_id AND status = 'actioned') as actioned_reports,
        ${viewerAddress ? `(SELECT EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND network_id = p.network_id AND liker_address = ? AND is_active = 1))` : '0'} as has_liked,
        ${viewerAddress ? `(SELECT EXISTS(SELECT 1 FROM post_bookmarks WHERE post_id = p.id AND network_id = p.network_id AND wallet_address = ?))` : '0'} as has_bookmarked,
        ${viewerAddress ? `(SELECT folder_id FROM post_bookmarks WHERE post_id = p.id AND network_id = p.network_id AND wallet_address = ?)` : 'NULL'} as folder_id,
        ${viewerAddress ? `(SELECT EXISTS(SELECT 1 FROM posts WHERE is_repost = p.id AND network_id = p.network_id AND wallet_address = ? AND is_deleted = 0))` : '0'} as has_reposted,
        ${viewerAddress ? `(SELECT id FROM posts WHERE is_repost = p.id AND network_id = p.network_id AND wallet_address = ? AND is_deleted = 0 LIMIT 1)` : 'NULL'} as viewer_repost_id
      FROM posts p
      LEFT JOIN users u ON p.wallet_address = u.wallet_address
      JOIN networks n ON p.network_id = n.id
      ${COMMUNITY_JOIN}
      WHERE (p.id, p.network_id) IN (${pairs.map(() => '(?, ?)').join(', ')}) AND p.is_deleted = 0
  `

  const [origRows] = await pool.execute(query, queryParams)
  await fulfillUniversalProfiles(origRows, pool)
  await attachTipUsdTotals(origRows)
  await attachSalesUsdTotals(origRows)

  const byKey = new Map(origRows.map((row) => [`${row.network_id}:${row.id}`, row]))
  repostRows.forEach((row) => {
    const orig = byKey.get(`${row.network_id}:${row.is_repost}`)
    if (!orig) return
    row.repost_original = {
      ...orig,
      content: parseIPFSContent(orig.content),
      has_liked: !!orig.has_liked,
      is_liked: !!orig.has_liked,
      is_bookmarked: !!orig.has_bookmarked,
      folder_id: orig.folder_id ?? null,
      has_reposted: !!orig.has_reposted,
      viewer_repost_id: orig.viewer_repost_id ?? null,
    }
  })
}

/**
 * Hydrates commented rows in place with their newest reply under `last_comment`,
 * replacing the client's per-card `comments?last=true` round trip — the preview
 * shimmer that pops in under cards after the feed paints and pushes the page
 * down. The newest reply per post is picked in a narrow window-function derived
 * table first (same paginate-then-hydrate rule as the feed query: metric
 * subqueries must only ever run on the final row set), then hydrated with the
 * comments route's exact field shape, since `PostCard` renders the embed through
 * the same `<Post>` markup the fetched row fed. A comment's feed post is
 * is_comment when set, else parent_id — mirroring the per-post route's
 * `(NULLIF(parent_id, 0) = ? OR is_comment = ?)` match.
 */
async function attachLastComments(rows, viewerAddress) {
  const commentedRows = rows.filter((row) => Number(row.total_comments) > 0)
  if (commentedRows.length === 0) return

  const pairs = [...new Map(commentedRows.map((row) => [`${row.network_id}:${row.id}`, [row.id, row.network_id]])).values()]

  // Newest reply per post via one UNION ALL of per-post point lookups — each
  // branch is the per-post comments route's own predicate and ORDER BY ... LIMIT 1,
  // so it rides the same indexes. (A ROW_NUMBER() OVER a tuple-IN-on-expression
  // derived table looked cleaner but is exactly the kind of exotic plan this
  // XAMPP MariaDB 10.4 build crashes on.)
  const commentBlocks = blockedFeedFilter(await readUserBlocks(pool, viewerAddress), 'c')
  const pickParams = []
  const pickQuery = pairs
    .map(([postId, networkId]) => {
      pickParams.push(postId, networkId, postId, postId, ...commentBlocks.params)
      return `(SELECT c.id, c.network_id, ? AS last_comment_of
        FROM posts c
        WHERE c.network_id = ?
          AND c.is_deleted = 0
          AND (c.content_type = 1 OR c.is_comment IS NOT NULL)
          AND (NULLIF(c.parent_id, 0) = ? OR c.is_comment = ?)
          ${commentBlocks.sql}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT 1)`
    })
    .join(' UNION ALL ')

  const [pickRows] = await pool.execute(pickQuery, pickParams)
  if (pickRows.length === 0) return

  const queryParams = []
  if (viewerAddress) {
    queryParams.push(viewerAddress)
  }
  pickRows.forEach((row) => queryParams.push(row.id, row.network_id))

  const query = `
      SELECT
        p.*,
        u.name as display_name,
        u.profileImage as profile_image,
        n.name as network_name,
        n.explorer_url,
        (
          SELECT COUNT(*)
          FROM post_likes pl
          WHERE pl.post_id = p.id
            AND pl.network_id = p.network_id
            AND pl.contract_address <=> p.contract_address
            AND pl.is_active = 1
        ) as total_likes,
        (
          (SELECT COUNT(*) FROM posts child WHERE child.is_comment = p.id AND child.network_id = p.network_id
            AND child.contract_address <=> p.contract_address AND child.is_deleted = 0)
          + (SELECT COUNT(*) FROM posts child WHERE child.network_id = p.network_id
            AND child.contract_address <=> p.contract_address AND child.parent_id = p.id
            AND child.parent_id <> 0 AND child.is_deleted = 0
            AND NOT (child.is_comment <=> p.id)
            AND (child.content_type = 1 OR child.is_comment IS NOT NULL))
        ) as total_comments,
        (SELECT COUNT(*) FROM posts reposter WHERE reposter.network_id = p.network_id
          AND reposter.is_deleted = 0 AND reposter.is_repost = p.id)
        + (SELECT COUNT(*) FROM posts q WHERE q.network_id = p.network_id AND q.is_deleted = 0
           AND CASE WHEN JSON_VALID(q.content) THEN JSON_UNQUOTE(JSON_EXTRACT(q.content, '$.quoteOf')) = CAST(p.id AS CHAR) ELSE 0 END) as total_reposts,
        (SELECT COUNT(*) FROM post_views pv WHERE pv.post_id = p.id AND pv.network_id = p.network_id) as total_views,
        ${viewerAddress ? `(
          SELECT EXISTS(
            SELECT 1
            FROM post_likes pl
            WHERE pl.post_id = p.id
              AND pl.network_id = p.network_id
              AND pl.contract_address <=> p.contract_address
              AND pl.liker_address = ?
              AND pl.is_active = 1
          )
        )` : '0'} as has_liked
      FROM posts p
      LEFT JOIN users u ON p.wallet_address = u.wallet_address
      JOIN networks n ON p.network_id = n.id
      WHERE (p.id, p.network_id) IN (${pickRows.map(() => '(?, ?)').join(', ')})
  `

  const [commentRows] = await pool.execute(query, queryParams)
  await fulfillUniversalProfiles(commentRows, pool)

  // pick told us which post each comment previews; the hydrated rows carry ids only
  const parentOf = new Map(pickRows.map((row) => [`${row.network_id}:${row.id}`, row.last_comment_of]))
  const byParent = new Map(commentRows.map((row) => [`${row.network_id}:${parentOf.get(`${row.network_id}:${row.id}`)}`, row]))
  commentedRows.forEach((row) => {
    const match = byParent.get(`${row.network_id}:${row.id}`)
    if (!match) return
    row.last_comment = {
      ...match,
      is_liked: Boolean(match.has_liked),
      content: parseIPFSContent(match.content),
    }
  })
}

/**
 * Ranks every post the feed filter matches by its position inside its author's time bucket, so
 * the caller can keep only the first few. Partitioning on the wallet alone (not wallet+network)
 * makes the cap cross-chain: reposting the same thing on nine networks is one author flooding one
 * feed. LOWER() because cidex writes checksummed addresses into binary-collated columns, so the
 * same wallet can differ in case between rows. Selects only the narrow columns the outer
 * pagination needs — the heavy metric subqueries still run on the final page slice alone.
 */
function buildAuthorCooldownRanking(whereClause) {
  // Buckets are cut from the stored DATETIME itself (DATE + HOUR), never UNIX_TIMESTAMP: that
  // function reads a DATETIME through the *session* time zone, so the same row would fall in
  // different buckets depending on the connection's TZ and would drift across a DST change.
  return `
        SELECT
          p.id AS pid,
          p.network_id AS pnid,
          p.created_at AS pcreated,
          p.wallet_address AS pwallet,
          ROW_NUMBER() OVER (
            PARTITION BY LOWER(p.wallet_address), DATE(p.created_at), FLOOR(HOUR(p.created_at) / ${AUTHOR_BURST_WINDOW_HOURS})
            ORDER BY p.created_at DESC, p.id DESC
          ) AS burst_seq,
          ROW_NUMBER() OVER (
            PARTITION BY LOWER(p.wallet_address), DATE(p.created_at)
            ORDER BY p.created_at DESC, p.id DESC
          ) AS day_seq
        FROM posts p
        ${COMMUNITY_JOIN}
        ${whereClause}
  `
}

/**
 * Shared SELECT skeleton (profile/network joins + unified metric subqueries)
 * used by both the chronological feed and the trending hydration query.
 * When viewerAddress is set, callers must push it TWICE at the head of their
 * params array to fill the has_liked/has_bookmarked placeholders.
 */
function buildPostSelect(viewerAddress, showPins = false) {
  return `
      SELECT
        p.*,
        ${showPins ? 'page.is_pinned,' : ''}
        u.name as display_name,
        u.profileImage as profile_image,
        n.name as network_name,
        n.explorer_url,
        comm.name as community_name,
        (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id AND network_id = p.network_id AND is_active = 1) as total_likes,
        (
          (SELECT COUNT(*) FROM posts child WHERE child.is_comment = p.id AND child.network_id = p.network_id
            AND child.contract_address <=> p.contract_address AND child.is_deleted = 0)
          + (SELECT COUNT(*) FROM posts child WHERE child.network_id = p.network_id
            AND child.contract_address <=> p.contract_address AND child.parent_id = p.id
            AND child.parent_id <> 0 AND child.is_deleted = 0
            AND NOT (child.is_comment <=> p.id)
            AND (child.content_type = 1 OR child.is_comment IS NOT NULL))
        ) as total_comments,
        (SELECT COUNT(*) FROM posts WHERE is_repost = p.id AND network_id = p.network_id AND is_deleted = 0)
        + (SELECT COUNT(*) FROM posts q WHERE q.network_id = p.network_id AND q.is_deleted = 0
           AND CASE WHEN JSON_VALID(q.content) THEN JSON_UNQUOTE(JSON_EXTRACT(q.content, '$.quoteOf')) = CAST(p.id AS CHAR) ELSE 0 END) as total_reposts,
        (SELECT COUNT(*) FROM post_views WHERE post_id = p.id AND network_id = p.network_id) as total_views,
        (SELECT COUNT(*) FROM tips WHERE post_id = p.id AND network_id = p.network_id) as total_tips,
        (SELECT COUNT(*) FROM user_reports WHERE post_id = p.id AND network_id = p.network_id AND status = 'actioned') as actioned_reports,
        ${viewerAddress ? `(SELECT EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND network_id = p.network_id AND liker_address = ? AND is_active = 1))` : '0'} as has_liked,
        ${viewerAddress ? `(SELECT EXISTS(SELECT 1 FROM post_bookmarks WHERE post_id = p.id AND network_id = p.network_id AND wallet_address = ?))` : '0'} as has_bookmarked
      FROM posts p
      LEFT JOIN users u ON p.wallet_address = u.wallet_address
      JOIN networks n ON p.network_id = n.id
      ${COMMUNITY_JOIN}
  `
}

/**
 * Serves feed_type=trending: paginates the cached viewer-independent ranking,
 * then hydrates only the requested slice with full rows + viewer flags.
 */
async function handleTrendingFeed({ networkId, viewerAddress, page, limit, offset }) {
  const { candidates, windowHours } = await getTrendingCandidates(networkId)

  // The cached ranking is viewer-independent; which community rows the viewer may see is not.
  // Filter first, then hand out one slot per author, so an author whose top post sits in a
  // room the viewer hasn't joined still trends with their next-best public post.
  const blocked = new Set(await readUserBlocks(pool, viewerAddress))
  const unblocked = candidates.filter((candidate) => !blocked.has(normalizeAddress(candidate.wallet_address)) && !blocked.has(normalizeAddress(candidate.original_wallet)))
  const visible = dedupeAuthors(await keepMemberCommunities(unblocked, viewerAddress))

  const slice = visible.slice(offset, offset + limit)
  const hasMore = offset + limit < visible.length
  const trendingMeta = { feed_type: 'trending', trending_window_hours: windowHours, filter_chain_id: networkId || 'all' }

  if (slice.length === 0) {
    return NextResponse.json({
      success: true,
      data: [],
      nextPage: null,
      meta: { page, count: 0, hasMore: false, ...trendingMeta },
    }, { headers: feedCacheHeaders(viewerAddress) })
  }

  const queryParams = []
  if (viewerAddress) {
    queryParams.push(viewerAddress, viewerAddress)
  }

  // Posts are keyed per network, so the slice is matched on (id, network_id) tuples
  const query = `${buildPostSelect(viewerAddress)}
      WHERE (p.id, p.network_id) IN (${slice.map(() => '(?, ?)').join(', ')})
  `
  slice.forEach((candidate) => queryParams.push(candidate.id, candidate.network_id))

  const [rows] = await pool.execute(query, queryParams)

  // IN() loses ranking order — restore it from the cached slice
  const rowsByKey = new Map(rows.map((row) => [`${row.network_id}:${row.id}`, row]))
  const orderedPosts = slice
    .map((candidate) => {
      const row = rowsByKey.get(`${candidate.network_id}:${candidate.id}`)
      return row ? { ...row, trending_score: Number(candidate.score) } : null
    })
    .filter(Boolean)

  await fulfillUniversalProfiles(orderedPosts, pool)
  await attachTipUsdTotals(orderedPosts)
  await attachSalesUsdTotals(orderedPosts)
  await attachRepostOriginals(orderedPosts, viewerAddress)
  await attachLastComments(orderedPosts, viewerAddress)

  return NextResponse.json({
    success: true,
    data: orderedPosts.map((post) => ({
      ...post,
      is_liked: Boolean(post.has_liked),
      is_bookmarked: Boolean(post.has_bookmarked),
      content: parseIPFSContent(post.content),
    })),
    nextPage: hasMore ? page + 1 : null,
    meta: { page, count: orderedPosts.length, hasMore, ...trendingMeta },
  }, { headers: feedCacheHeaders(viewerAddress) })
}

/**
 * Returns the cached trending ranking for a network scope, recomputing at most
 * once per TRENDING_CACHE_TTL_MS. Tries each window in order and keeps the
 * first one that yields results.
 */
async function getTrendingCandidates(networkId) {
  const cacheKey = networkId || 'all'
  const cached = trendingCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value

  let value = { candidates: [], windowHours: TRENDING_WINDOWS_HOURS[0] }
  for (const windowHours of TRENDING_WINDOWS_HOURS) {
    const candidates = await queryTrendingWindow(networkId, windowHours)
    if (candidates.length > 0) {
      value = { candidates, windowHours }
      break
    }
  }

  trendingCache.set(cacheKey, { value, expiresAt: Date.now() + TRENDING_CACHE_TTL_MS })
  return value
}

/**
 * Scores posts by engagement received inside the window (velocity), keeping
 * only non-actioned posts above the minimum score — trending is an
 * amplification surface, so moderation gates it harder than the feed.
 * Community rows carry the room they belong to so keepMemberCommunities can
 * apply the per-viewer rule to the cached list; the ranking itself is the same
 * for everyone. Window/weight values are module constants, never user input,
 * so they are interpolated directly.
 */
async function queryTrendingWindow(networkId, windowHours) {
  const params = []
  let query = `
    SELECT p.id, p.network_id, p.wallet_address, p.community_id, comm.contract_address AS community_contract, agg.score,
      (SELECT original.wallet_address FROM posts original WHERE original.network_id = p.network_id AND original.id = p.is_repost LIMIT 1) AS original_wallet
    FROM (
      SELECT post_id, network_id, SUM(pts) AS score
      FROM (
        SELECT post_id, network_id, 1 AS pts
        FROM post_likes
        WHERE is_active = 1 AND liked_at >= NOW() - INTERVAL ${windowHours} HOUR
        UNION ALL
        SELECT is_comment, network_id, ${TRENDING_COMMENT_WEIGHT}
        FROM posts
        WHERE is_comment IS NOT NULL AND is_deleted = 0 AND created_at >= NOW() - INTERVAL ${windowHours} HOUR
      ) events
      GROUP BY post_id, network_id
    ) agg
    JOIN posts p ON p.id = agg.post_id AND p.network_id = agg.network_id
    ${COMMUNITY_JOIN}
    WHERE p.is_comment IS NULL AND p.is_deleted = 0
      -- Encrypted rooms never leave the room; an unresolved community (no comm row) fails this too
      AND (p.community_id IS NULL OR comm.is_encrypted = 0)
      AND agg.score >= ${TRENDING_MIN_SCORE}
      AND NOT EXISTS (
        SELECT 1 FROM user_reports ur
        WHERE ur.post_id = p.id AND ur.network_id = p.network_id AND ur.status = 'actioned'
      )
  `
  if (networkId) {
    query += ` AND p.network_id = ?`
    params.push(networkId)
  }
  query += ` ORDER BY agg.score DESC, p.created_at DESC LIMIT ${TRENDING_CANDIDATE_LIMIT}`

  const [rows] = await pool.execute(query, params)
  return rows
}

/**
 * The home-feed community rule applied to the cached trending list: community rows survive only
 * for the author or an active member of that room. One seat lookup per request; anonymous
 * viewers hold no seats, so they keep only the rows outside any community. Seats are keyed on
 * the pinned contract, so a retired deployment that reused an id can't match.
 */
async function keepMemberCommunities(candidates, viewerAddress) {
  if (!candidates.some((candidate) => candidate.community_id != null)) return candidates
  if (!viewerAddress) return candidates.filter((candidate) => candidate.community_id == null)

  const [seats] = await pool.execute(
    `SELECT cm.network_id, cm.contract_address, cm.community_id
     FROM community_members cm
     WHERE LOWER(cm.wallet_address) = LOWER(?) AND cm.is_member = 1 AND cm.is_banned = 0${communityJoinPin('cm')}`,
    [viewerAddress],
  )
  const seatKey = (networkId, contract, communityId) => `${networkId}:${String(contract).toLowerCase()}:${communityId}`
  const seatKeys = new Set(seats.map((seat) => seatKey(seat.network_id, seat.contract_address, seat.community_id)))
  const viewer = viewerAddress.toLowerCase()

  return candidates.filter(
    (candidate) =>
      candidate.community_id == null ||
      String(candidate.wallet_address).toLowerCase() === viewer ||
      seatKeys.has(seatKey(candidate.network_id, candidate.community_contract, candidate.community_id)),
  )
}

/**
 * One trending slot per author (their highest-scored post) so a posting spree
 * can't occupy the whole surface.
 */
function dedupeAuthors(rows) {
  const seenAuthors = new Set()
  return rows.filter((row) => {
    if (seenAuthors.has(row.wallet_address)) return false
    seenAuthors.add(row.wallet_address)
    return true
  })
}
