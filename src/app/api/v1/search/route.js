/**
 * @file api/v1/search/route.js
 * @description Finds posts by their words, a page at a time, for the search popup and /search. The
 * rows are the feed's own (lib/feedPostQuery.js), under the same rules about who may see them.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { blockedFeedFilter, readUserBlocks } from '@/lib/blockUsers'
import { attachReplyParents, buildPostSelect, COMMUNITY_JOIN, listedCommunityPosts } from '@/lib/feedPostQuery'
import { parsePostContent } from '@/lib/postRowQuery'
import { attachSalesUsdTotals } from '@/lib/salesTotals'
import { searchWords } from '@/lib/searchText'
import { attachTipUsdTotals } from '@/lib/tipTotals'

const MIN_QUERY_LENGTH = 2
const MAX_QUERY_LENGTH = 200
const MAX_POSTS = 20

// What a card shows in words. The stored JSON also holds its format's own vocabulary ("version",
// "type") and the label the composer gives every picture ("Hup asset image | …"), so searching all
// of it returns posts with the word nowhere to be seen. A sealed community post has none of these.
const VISIBLE_TEXT = `CONCAT_WS('\\n',
  JSON_VALUE(p.content, '$.elements[0].data.text'),
  JSON_VALUE(p.content, '$.article.title'),
  JSON_VALUE(p.content, '$.article.subtitle'),
  JSON_VALUE(p.content, '$.article.excerpt'),
  JSON_EXTRACT(p.content, '$.article.tags'),
  JSON_VALUE(p.content, '$.nftDrop.name')
)`

// Likes, plus replies at the weight Trending gives them, but over all time
const TOP_SCORE = `(
  (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id AND l.network_id = p.network_id AND l.is_active = 1)
  + 3 * (SELECT COUNT(*) FROM posts reply WHERE reply.is_comment = p.id AND reply.network_id = p.network_id AND reply.is_deleted = 0)
)`

// The ids make the order total, so no post repeats or goes missing between two pages
const NEWEST_FIRST = 'p.created_at DESC, p.id DESC, p.network_id DESC'

// LIKE's own wildcards are escaped, so "50%" and "dev_ops" mean those characters
const containing = (word) => `%${word.replace(/[\\%_]/g, (char) => `\\${char}`)}%`

const atLeastOne = (value, fallback) => Math.max(Number.parseInt(value, 10) || fallback, 1)

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const query = (searchParams.get('q') ?? '').trim().slice(0, MAX_QUERY_LENGTH)
    const networkId = searchParams.get('network_id')
    const viewerAddress = searchParams.get('viewer_address')
    const isTop = searchParams.get('sort') === 'top'
    const page = atLeastOne(searchParams.get('page'), 1)
    // The search popup previews a few; the results page takes the full set
    const limit = Math.min(atLeastOne(searchParams.get('limit'), MAX_POSTS), MAX_POSTS)

    const words = query.length < MIN_QUERY_LENGTH ? [] : searchWords(query)
    if (words.length === 0) {
      return NextResponse.json({ success: true, data: [], nextPage: null, meta: { page, count: 0, hasMore: false, total: 0 } })
    }

    const listed = listedCommunityPosts(viewerAddress)
    // Whoever the viewer blocked stays out of their results, the same as out of their feed
    const unblocked = blockedFeedFilter(await readUserBlocks(pool, viewerAddress))

    const matches = `
      FROM posts p
      ${COMMUNITY_JOIN}
      WHERE p.is_deleted = 0${` AND ${VISIBLE_TEXT} LIKE ?`.repeat(words.length)}
        ${listed.sql}
        ${unblocked.sql}
        ${networkId ? 'AND p.network_id = ?' : ''}`
    const matchParams = [...words.map(containing), ...listed.params, ...unblocked.params, ...(networkId ? [networkId] : [])]

    // The page is picked first and joined back for its counters: in one query, the database counts
    // likes, replies and views for every match before the limit applies
    const order = (score) => `${isTop ? `${score} DESC, ` : ''}${NEWEST_FIRST}`
    const pageQuery = `${await buildPostSelect(viewerAddress)}
      JOIN (
        SELECT p.id AS pid, p.network_id AS pnid${isTop ? `, ${TOP_SCORE} AS score` : ''}
        ${matches}
        ORDER BY ${order('score')}
        LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}
      ) page ON page.pid = p.id AND page.pnid = p.network_id
      ORDER BY ${order('page.score')}`

    const [[rows], total] = await Promise.all([
      pool.execute(pageQuery, [...(viewerAddress ? [viewerAddress, viewerAddress] : []), ...matchParams]),
      // Later pages do not change how many there are
      page === 1 ? pool.execute(`SELECT COUNT(*) AS total ${matches}`, matchParams).then(([[row]]) => Number(row.total)) : null,
    ])

    const hasMore = rows.length > limit
    const posts = rows.slice(0, limit)
    await Promise.all([attachTipUsdTotals(posts), attachSalesUsdTotals(posts), attachReplyParents(posts)])

    return NextResponse.json({
      success: true,
      data: posts.map((post) => ({
        ...post,
        is_liked: Boolean(post.has_liked),
        is_bookmarked: Boolean(post.has_bookmarked),
        content: parsePostContent(post.content),
      })),
      nextPage: hasMore ? page + 1 : null,
      meta: { page, count: posts.length, hasMore, total },
    })
  } catch (error) {
    console.error('[SEARCH_FETCH_ERROR]:', error.message)
    return NextResponse.json({ success: false }, { status: 500 })
  }
}
