/**
 * @file lib/insights/readInsights.js
 * @description Everything the Insights page shows about one account, read from the database.
 * Server only. The sums are in insightsMath.js; what is decided here is which rows count.
 *
 * What counts: other people's likes, comments, reposts, quotes and views on the account's own
 * posts. Its comments on other posts, its own likes and views, and anything deleted do not.
 */
import { normalizeAddress } from '@/lib/address'
import pool from '@/lib/db'
import {
  POST_METRICS,
  foldActivity,
  followerHistory,
  insightsWindow,
  isEnoughToTell,
  rankPosts,
  reactionsOf,
  visitsFromSlots,
  weekGrid,
  zoneClock,
} from '@/lib/insights/insightsMath'
import { postFormat, postThumbnail } from '@/lib/insights/postFormats'
import { getPostPreviewText } from '@/lib/postPreview'
import { truncate } from '@/lib/postSummary'
import { hasColumn } from '@/lib/schema'

const HOUR = 3600
const DAY = 24 * HOUR
const TOP_POSTS = 5
const TOP_PEOPLE = 5
const EXCERPT_LENGTH = 160
/* How far back "when all of Hup is active" looks, and how long one answer serves everybody */
const HUP_DAYS = 30
const HUP_TTL = HOUR

/* Times are stored two ways: what happened onchain (posts, likes) as a DATETIME in UTC, and what
   this app records itself (views, follows) in the database's own zone. All of them are read out
   as seconds, so the two are never mixed. */
const chainSeconds = (column) => `TIMESTAMPDIFF(SECOND, '1970-01-01 00:00:00', ${column})`
const chainDate = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 19).replace('T', ' ')

const OWN_POST = 'p.wallet_address = ? AND p.is_comment IS NULL AND p.is_repost IS NULL AND p.is_deleted = 0'

/* One row per action, in one read. Starting from the account's own posts keeps every part on an
   index, and one connection answers it all: production has three. */
const ACTIVITY_SQL = `
  SELECT 'views' AS metric, p.id AS post_id, p.network_id AS network_id, v.viewer_id AS who, UNIX_TIMESTAMP(v.viewed_at) AS at
  FROM posts p
  JOIN post_views v ON v.post_id = p.id AND v.network_id = p.network_id
  WHERE ${OWN_POST} AND v.viewed_at >= FROM_UNIXTIME(?)
  UNION ALL
  SELECT 'likes', p.id, p.network_id, l.liker_address, ${chainSeconds('l.liked_at')}
  FROM posts p
  JOIN post_likes l ON l.post_id = p.id AND l.network_id = p.network_id AND l.is_active = 1
  WHERE ${OWN_POST} AND l.liked_at >= ?
  UNION ALL
  SELECT 'comments', p.id, p.network_id, c.wallet_address, ${chainSeconds('c.created_at')}
  FROM posts p
  JOIN posts c ON c.is_comment = p.id AND c.network_id = p.network_id AND c.is_deleted = 0
  WHERE ${OWN_POST} AND c.created_at >= ?
  UNION ALL
  SELECT 'reposts', p.id, p.network_id, r.wallet_address, ${chainSeconds('r.created_at')}
  FROM posts p
  JOIN posts r ON r.is_repost = p.id AND r.network_id = p.network_id AND r.is_deleted = 0
  WHERE ${OWN_POST} AND r.created_at >= ?
  UNION ALL
  -- A quote is an ordinary post that names the one it quotes. The LIKE spares parsing the rest.
  SELECT 'reposts', p.id, p.network_id, q.wallet_address, ${chainSeconds('q.created_at')}
  FROM posts q
  JOIN posts p ON p.network_id = q.network_id
    AND p.id = CASE WHEN JSON_VALID(q.content) THEN CAST(JSON_VALUE(q.content, '$.quoteOf') AS UNSIGNED) END
  WHERE ${OWN_POST} AND q.created_at >= ? AND q.is_deleted = 0 AND q.content LIKE '%"quoteOf"%'
  UNION ALL
  SELECT 'profile_views', NULL, NULL, v.viewer_id, UNIX_TIMESTAMP(v.viewed_at)
  FROM profile_views v
  WHERE v.wallet_address = ? AND v.viewed_at >= FROM_UNIXTIME(?)`

/* The driver hands the same id back as text from one query and as a number from another, and the
   two have to meet in one map */
const postIdOf = (id, networkId) => ({ post_id: id === null ? null : String(id), network_id: networkId === null ? null : Number(networkId) })

async function readActivity(wallet, since) {
  const date = chainDate(since)
  const [rows] = await pool.execute(ACTIVITY_SQL, [wallet, since, wallet, date, wallet, date, wallet, date, wallet, date, wallet, since])
  return rows.map((row) => ({ metric: row.metric, ...postIdOf(row.post_id, row.network_id), who: normalizeAddress(row.who), at: Number(row.at) }))
}

async function readFollows(wallet) {
  const [rows] = await pool.execute(
    `SELECT follower_address, network_id, is_following, block_number, UNIX_TIMESTAMP(updated_at) AS at
     FROM follows WHERE followed_address = ?`,
    [wallet],
  )
  return rows.map((row) => ({
    follower: row.follower_address,
    network_id: Number(row.network_id),
    following: Boolean(row.is_following),
    block: Number(row.block_number) || null,
    at: Number(row.at),
  }))
}

const parseContent = (content) => {
  try {
    return JSON.parse(content)
  } catch {
    return null
  }
}

const POST_COLUMNS = `p.id, p.network_id, p.content, ${chainSeconds('p.created_at')} AS at`
const toPost = (row) => ({ id: String(row.id), network_id: Number(row.network_id), at: Number(row.at), content: parseContent(row.content) })
const keyOf = (post) => `${post.network_id}:${post.id}`

async function readOwnPosts(wallet, since) {
  const [rows] = await pool.execute(`SELECT ${POST_COLUMNS} FROM posts p WHERE ${OWN_POST} AND p.created_at >= ?`, [wallet, chainDate(since)])
  return rows.map(toPost)
}

/** Posts from before the period that people still reacted to in it. */
async function readOlderPosts(posts) {
  if (!posts.length) return []
  const [rows] = await pool.execute(
    `SELECT ${POST_COLUMNS} FROM posts p WHERE ${posts.map(() => '(p.id = ? AND p.network_id = ?)').join(' OR ')}`,
    posts.flatMap((post) => [post.id, post.network_id]),
  )
  return rows.map(toPost)
}

/** The posts that lead on any one metric, or on all reactions together, with what a list shows of them. */
async function describeTopPosts(counted, recent) {
  const leaders = new Map([...POST_METRICS, 'all'].flatMap((metric) => rankPosts(counted, metric, TOP_POSTS)).map((post) => [keyOf(post), post]))
  const known = new Map(recent.map((post) => [keyOf(post), post]))
  for (const post of await readOlderPosts([...leaders.values()].filter((leader) => !known.has(keyOf(leader))))) known.set(keyOf(post), post)

  const described = []
  for (const [key, counts] of leaders) {
    const post = known.get(key)
    if (!post) continue
    const words = post.content?.encrypted ? '' : post.content?.article?.title || (await getPostPreviewText(post))
    described.push({
      ...counts,
      at: post.at,
      format: postFormat(post.content),
      text: truncate(words, EXCERPT_LENGTH) || null,
      image: postThumbnail(post.content),
    })
  }
  return described
}

async function describePeople(people) {
  const top = people
    .sort((a, b) => reactionsOf(b) - reactionsOf(a) || b.comments - a.comments || (a.wallet_address < b.wallet_address ? -1 : 1))
    .slice(0, TOP_PEOPLE)
  if (!top.length) return []

  const username = (await hasColumn('users', 'username')) ? 'username' : 'NULL AS username'
  const [rows] = await pool.execute(
    `SELECT wallet_address, name AS display_name, profileImage AS profile_image, ${username}
     FROM users WHERE wallet_address IN (${top.map(() => '?').join(', ')})`,
    top.map((person) => person.wallet_address),
  )
  const names = new Map(rows.map((row) => [normalizeAddress(row.wallet_address), row]))
  return top.map(({ views: _views, ...person }) => ({ ...person, ...names.get(person.wallet_address), wallet_address: person.wallet_address }))
}

/** Totals for each group of posts, however they are grouped. */
function sumBy(posts, groupOf) {
  const groups = new Map()
  for (const post of posts) {
    const name = groupOf(post)
    const group = groups.get(name) ?? { posts: 0, views: 0, likes: 0, comments: 0, reposts: 0 }
    group.posts += post.published ? 1 : 0
    for (const metric of POST_METRICS) group[metric] += post[metric]
    groups.set(name, group)
  }
  return groups
}

let hupSlots = null

/** Likes across all of Hup by quarter hour, so they can be read in any time zone. */
async function readHupSlots(now) {
  if (hupSlots && Math.abs(now - hupSlots.now) < HUP_TTL) return hupSlots.rows
  const [rows] = await pool.execute(
    `SELECT ${chainSeconds('liked_at')} DIV 900 * 900 AS at, COUNT(DISTINCT liker_address) AS people
     FROM post_likes WHERE is_active = 1 AND liked_at >= ? AND liked_at < ?
     GROUP BY 1`,
    [chainDate(now - (HUP_DAYS + 1) * DAY), chainDate(now)],
  )
  hupSlots = { now, rows: rows.map((row) => ({ at: Number(row.at), people: Number(row.people) })) }
  return hupSlots.rows
}

/** When people are around: this account's readers, or everyone on Hup until it has enough of them. */
async function describeHours(activity, window) {
  if (isEnoughToTell(activity.visits, activity.visitors)) return { source: 'own', ...weekGrid(activity.visits, window) }

  const hupWindow = insightsWindow({ now: window.now, days: HUP_DAYS, clock: window.clock })
  const visits = visitsFromSlots(await readHupSlots(window.now), hupWindow)
  return isEnoughToTell(visits, Infinity) ? { source: 'hup', ...weekGrid(visits, hupWindow) } : null
}

/**
 * @param {Object} options
 * @param {string} options.wallet The account, as normalizeAddress leaves it.
 * @param {number} options.days How far back to look.
 * @param {number} options.step How many days one bar covers.
 * @param {string} options.timeZone The reader's zone, already checked by readTimeZone.
 * @param {number} [options.now] The moment to look back from, in seconds.
 */
export async function readInsights({ wallet, days, step, timeZone, now = Math.floor(Date.now() / 1000) }) {
  const window = insightsWindow({ now, days, step, clock: zoneClock(timeZone) })
  const [events, follows, ownPosts] = await Promise.all([readActivity(wallet, window.since), readFollows(wallet), readOwnPosts(wallet, window.since)])

  const activity = foldActivity(events, window, { self: wallet })
  const counted = new Map(activity.posts.map((post) => [keyOf(post), post]))

  const published = ownPosts.filter((post) => window.place(post.at)?.current)
  const none = Object.fromEntries(POST_METRICS.map((metric) => [metric, 0]))
  const publishedCounts = published.map((post) => ({ ...none, ...counted.get(keyOf(post)), ...post, published: true }))
  const publishedKeys = new Set(published.map(keyOf))
  const olderCounts = activity.posts.filter((post) => !publishedKeys.has(keyOf(post)))

  const [posts, people, hours] = await Promise.all([
    describeTopPosts(activity.posts, ownPosts),
    describePeople(activity.people),
    describeHours(activity, window),
  ])

  return {
    time_zone: timeZone,
    step,
    buckets: window.buckets,
    metrics: { ...activity.metrics, followers: followerHistory(follows, window) },
    published: published.length,
    // Only posts from this period: an old post has had longer to collect its likes
    formats: [...sumBy(publishedCounts, (post) => postFormat(post.content))].map(([format, counts]) => ({ format, ...counts })),
    networks: [...sumBy([...publishedCounts, ...olderCounts], (post) => post.network_id)].map(([networkId, counts]) => ({ network_id: networkId, ...counts })),
    posts,
    people,
    hours,
  }
}
