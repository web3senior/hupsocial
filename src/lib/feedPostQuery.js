/**
 * @file lib/feedPostQuery.js
 * @description How a list of posts is read for PostCard: every counter and flag the card shows,
 * which community posts may be listed at all, and whom a reply answers. The feed route and search
 * share it, so a post carries the same data in both and stays hidden from the same people.
 */
import pool from '@/lib/db'
import { communityJoin, communityJoinPin } from '@/lib/communityJoin'
import { fulfillUniversalProfiles } from '@/lib/profileHelper'

// Pinned to the current HupCommunity deployment per network — an unpinned join multiplies every
// community post by the number of deployments that chain has hosted (see lib/communityJoin.js)
export const COMMUNITY_JOIN = communityJoin()

// The viewer holds an active seat in the row's community. Binds ONE placeholder (the viewer
// address). Pinned to the current deployment per network the same way COMMUNITY_JOIN is, so a
// seat on a retired deployment that happened to reuse the id can't unlock the post. LOWER() on
// the wallet because cidex stores checksummed addresses in binary-collated columns.
export const VIEWER_IS_MEMBER = `EXISTS (
  SELECT 1 FROM community_members cm
  WHERE cm.network_id = p.network_id
    AND cm.community_id = p.community_id
    AND LOWER(cm.wallet_address) = LOWER(?)
    AND cm.is_member = 1
    AND cm.is_banned = 0${communityJoinPin('cm')}
)`

/**
 * Which community posts a deliberate look may list: a profile's timeline, or a search. It keeps
 * the widest rule the chain allows. A community post surfaces on TWO independent axes — the same
 * split the contract itself makes, and the reason this can't be read off `membership_type` alone:
 *
 *   is_encrypted   whether posts are sealed (cidex sets it from KeyInitialized)
 *   membership_type  the AdmissionMode enum: 0 Open, 1-4 gated
 *
 * ENCRYPTED communities never appear at all — not even for their own members and authors. Their
 * content only decrypts inside the community room (it needs the vault unlocked and the right key
 * version), so listing it elsewhere shows a member ciphertext and shows everyone else the
 * author-plus-existence metadata that the sealing was meant to withhold. The room is the one place
 * these belong.
 *
 * UNENCRYPTED communities: Open (0) is public and surfaces for everyone; gated ones (1-4) are
 * readable by anyone who queries the chain, but the community drew a line around itself, so their
 * posts are listed only for the author or an active member. Unresolvable communities (comm row not
 * indexed yet) stay hidden for all viewers.
 *
 * Needs COMMUNITY_JOIN in the query.
 * @param {string|null} viewerAddress Without one, only open, unencrypted communities are listed.
 * @returns {{sql: string, params: Array<string>}} An ` AND …` condition and what it binds.
 */
export const listedCommunityPosts = (viewerAddress) =>
  viewerAddress
    ? {
        sql: ` AND (
          p.community_id IS NULL
          OR (
            comm.is_encrypted = 0
            AND (comm.membership_type = 0 OR LOWER(p.wallet_address) = LOWER(?) OR ${VIEWER_IS_MEMBER})
          )
        )`,
        params: [viewerAddress, viewerAddress],
      }
    : { sql: ` AND (p.community_id IS NULL OR (comm.membership_type = 0 AND comm.is_encrypted = 0))`, params: [] }

/**
 * Shared SELECT skeleton (profile/network joins + unified metric subqueries).
 * When viewerAddress is set, callers must push it TWICE at the head of their
 * params array to fill the has_liked/has_bookmarked placeholders.
 * @param {string|null} viewerAddress
 * @param {boolean} [showPins] Adds the profile's pin flag, from a joined `page` table.
 * @returns {string} `SELECT … FROM posts p …`, ready for a JOIN or a WHERE.
 */
export function buildPostSelect(viewerAddress, showPins = false) {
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
 * Tags reply rows with the post they answer under `reply_parent` ({ id, wallet_address,
 * display_name }) so a list of replies can say who each one was to. One point-lookup query per
 * page; the parent id resolves the way PostDetails does (parent_id, else is_comment).
 * @param {Array<Object>} rows Post rows; tagged in place.
 */
export async function attachReplyParents(rows) {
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
