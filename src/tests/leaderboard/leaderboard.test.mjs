// The arithmetic behind /leaderboard: where points come from, and how ranks are compared with last
// week's. Run with `pnpm leaderboard:test`. Nothing here touches a database; network.test.mjs does.
import assert from 'node:assert/strict'
import test, { after } from 'node:test'

const { scoreParts } = await import('@/lib/scoreParts')
const { comparisonTime, keepPastRanks, RANK_HISTORY_DAYS, withPreviousRank } = await import('@/lib/rankHistory')
const { SOCIAL_SCORE_WEIGHTS: W } = await import('@/config/points')

// The ranking code opens the connection pool, and an open pool keeps the test process running
const { default: pool } = await import('@/lib/db')
after(() => pool.end())

const DAY = 24 * 3600 * 1000
const sum = (parts) => parts.reduce((total, part) => total + part.points, 0)
const settled = () => new Promise((resolve) => setImmediate(resolve))

// --- Where points come from ---

test('the parts of a row add up to what the server scores it', () => {
  const row = {
    root_posts: 3, comments_made: 4, reposts_made: 2, likes_received: 17, likes_given: 9, views_received: 210,
    tips_received: 1, tips_given: 2, follower_count: 82, agents_launched: 1,
  }
  // SCORE_SQL in lib/leaderboard.js, written out
  const actions = row.root_posts + row.comments_made + row.reposts_made + row.likes_given + row.tips_given
  const score = row.root_posts * W.post + row.comments_made * W.comment + row.reposts_made * W.repost + row.likes_received * W.likeReceived +
    row.likes_given * W.likeGiven + row.views_received * W.view + row.tips_received * W.tipReceived + row.tips_given * W.tipGiven +
    Math.floor(Math.sqrt(row.follower_count) * W.followerScale) + row.agents_launched * W.agent + actions * W.perAction
  assert.equal(sum(scoreParts(row)), score)
})

test('the parts come biggest first, each with its count', () => {
  const parts = scoreParts({ root_posts: 1, views_received: 5, tips_received: 2, follower_count: 25, achievements: ['og'] })
  assert.deepEqual(parts.map((part) => [part.id, part.count, part.points]), [
    ['followers', 25, 5 * W.followerScale],
    ['tips-received', 2, 2 * W.tipReceived],
    ['posts', 1, W.post + W.perAction],
    ['views', 5, 5 * W.view],
  ])
})

test('parts worth nothing are left out, and an empty or missing row has none', () => {
  assert.deepEqual(scoreParts({ root_posts: 0, follower_count: 0 }), [])
  assert.deepEqual(scoreParts(null), [])
})

// --- Last week's ranks ---

test('ranks are compared with the start of the day a week ago, the same moment all day', () => {
  const morning = Date.parse('2026-12-28T00:00:01Z')
  const night = Date.parse('2026-12-28T23:59:59Z')
  assert.equal(new Date(comparisonTime(morning)).toISOString(), '2026-12-21T00:00:00.000Z')
  assert.equal(comparisonTime(morning), comparisonTime(night))
  assert.equal(comparisonTime(night + 1000), comparisonTime(night) + DAY)
  assert.equal(RANK_HISTORY_DAYS, 7)
})

test('a request never waits for a comparison, and one read serves the whole day', async () => {
  const now = Date.parse('2026-12-28T10:00:00Z')
  let reads = 0
  const pastRanks = keepPastRanks(async () => new Map([['0xa', ++reads]]))
  assert.equal(pastRanks(now), null, 'nothing in hand yet')
  assert.equal(pastRanks(now), null, 'the read under way is not started twice')
  await settled()
  const first = pastRanks(now + 5 * 3600_000)
  assert.equal(first.ranks.get('0xa'), 1)
  assert.equal(first.asOf, comparisonTime(now))
  assert.equal(reads, 1)

  // The next day keeps showing yesterday's comparison until its own has landed
  assert.equal(pastRanks(now + DAY).asOf, comparisonTime(now))
  await settled()
  assert.equal(pastRanks(now + DAY).asOf, comparisonTime(now + DAY))
  assert.equal(reads, 2)
})

test('a failed comparison is left alone for a while, then tried again', async () => {
  const log = console.error
  console.error = () => {}
  try {
    let reads = 0
    const pastRanks = keepPastRanks(async () => {
      reads++
      throw new Error('database is away')
    })
    assert.equal(pastRanks(), null)
    await settled()
    assert.equal(pastRanks(), null)
    await settled()
    assert.equal(reads, 1)
    pastRanks(Date.now() + 11 * 60_000)
    await settled()
    assert.equal(reads, 2)
  } finally {
    console.error = log
  }
})

test('rows gain the rank they held, null for a newcomer, and nothing at all without a comparison', () => {
  const rows = [{ wallet_address: '0xAB', rank: 1 }, { wallet_address: '0xCD', rank: 2 }]
  assert.deepEqual(withPreviousRank(rows, { ranks: new Map([['0xab', 4]]) }).map((row) => row.previous_rank), [4, null])
  assert.equal(withPreviousRank(rows, null), rows)
})
