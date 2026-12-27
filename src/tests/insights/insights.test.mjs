// The arithmetic behind /insights: periods in the reader's time zone, followers over time, what
// counts and what does not. Run with `pnpm insights:test`.
import assert from 'node:assert/strict'
import test from 'node:test'

const math = await import('@/lib/insights/insightsMath')
const { postFormat, postThumbnail, POST_FORMAT_LABELS } = await import('@/lib/insights/postFormats')
const { findInsightsPeriod, INSIGHTS_PERIODS, isPremiumPeriod, periodName } = await import('@/lib/insights/periods')
const { FREE_INSIGHTS_DAYS } = await import('@/lib/premium')

const at = (iso) => Date.parse(iso) / 1000
const ME = '0x00000000000000000000000000000000000000aa'
const sum = (list) => list.reduce((total, value) => total + value, 0)

const windowOf = (now, days, { zone = 'UTC', step = 1 } = {}) => math.insightsWindow({ now: at(now), days, step, clock: math.zoneClock(zone) })

// --- Dates ---

test('a wall clock reads half-hour and quarter-hour zones', () => {
  const tehran = math.zoneClock('Asia/Tehran')
  // 20:30 UTC is midnight in Tehran: a minute earlier is still the day before
  assert.deepEqual(tehran(at('2026-09-16T20:29:00Z')), { day: tehran(at('2026-09-16T12:00:00Z')).day, weekday: 3, hour: 23 })
  assert.equal(tehran(at('2026-09-16T20:30:00Z')).day, tehran(at('2026-09-16T12:00:00Z')).day + 1)
  assert.deepEqual([tehran(at('2026-09-16T20:30:00Z')).hour, tehran(at('2026-09-16T20:30:00Z')).weekday], [0, 4])
  assert.equal(math.zoneClock('Asia/Kathmandu')(at('2026-09-16T18:15:00Z')).hour, 0)
})

test('a wall clock follows daylight saving, on the day it changes too', () => {
  const newYork = math.zoneClock('America/New_York')
  // Clocks go from 01:59 to 03:00 at 07:00 UTC on 8 March 2026
  assert.equal(newYork(at('2026-03-08T06:59:00Z')).hour, 1)
  assert.equal(newYork(at('2026-03-08T07:00:00Z')).hour, 3)
  // And back from 01:59 to 01:00 at 06:00 UTC on 1 November
  assert.equal(newYork(at('2026-11-01T05:59:00Z')).hour, 1)
  assert.equal(newYork(at('2026-11-01T06:00:00Z')).hour, 1)
  assert.equal(newYork(at('2026-11-01T07:00:00Z')).hour, 2)
})

test('a wall clock agrees with Intl in every zone it is asked about', () => {
  const zones = ['UTC', 'Asia/Tehran', 'Asia/Kathmandu', 'America/New_York', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Australia/Lord_Howe', 'Europe/London']
  for (const timeZone of zones) {
    const clock = math.zoneClock(timeZone)
    const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    for (let moment = at('2026-01-01T00:07:00Z'); moment < at('2027-01-01T00:00:00Z'); moment += 7 * 3600 + 900) {
      const { day, hour } = clock(moment)
      const [date, expectedHour] = format.format(moment * 1000).split(', ')
      assert.equal(`${math.dayKey(day)} ${hour}`, `${date} ${Number(expectedHour)}`, `${timeZone} at ${new Date(moment * 1000).toISOString()}`)
    }
  }
})

test('an unknown or missing time zone falls back to UTC', () => {
  assert.equal(math.readTimeZone('Asia/Tehran'), 'Asia/Tehran')
  assert.equal(math.readTimeZone('Mars/Olympus'), 'UTC')
  assert.equal(math.readTimeZone("UTC'; DROP TABLE posts"), 'UTC')
  assert.equal(math.readTimeZone(null), 'UTC')
})

test('a period ends today and starts the right number of days back, in the reader’s own days', () => {
  const window = windowOf('2026-09-16T21:00:00Z', 30, { zone: 'Asia/Tehran' })
  assert.equal(window.buckets.length, 30)
  assert.equal(window.buckets.at(-1).start, '2026-09-17', 'it is already the 17th in Tehran')
  assert.equal(window.buckets[0].start, '2026-08-19')
  assert.deepEqual(window.place(at('2026-08-17T20:45:00Z')), { current: false, bucket: 29 }, 'just into the 18th of August there')
})

test('the earlier period stops at the same time of day', () => {
  const window = windowOf('2026-09-16T09:00:00Z', 7)
  assert.deepEqual(window.place(at('2026-09-16T08:59:00Z')), { current: true, bucket: 6 })
  assert.deepEqual(window.place(at('2026-09-10T00:00:00Z')), { current: true, bucket: 0 })
  assert.deepEqual(window.place(at('2026-09-09T08:59:00Z')), { current: false, bucket: 6 })
  assert.equal(window.place(at('2026-09-09T09:01:00Z')), null, 'later on the last day of the earlier period')
  assert.deepEqual(window.place(at('2026-09-03T00:00:00Z')), { current: false, bucket: 0 })
  assert.equal(window.place(at('2026-09-02T23:59:00Z')), null)
  assert.equal(window.place(at('2026-09-16T09:01:00Z')), null, 'nothing from the future')
})

test('a year is 52 full weeks, the last one ending today', () => {
  const period = findInsightsPeriod('365d')
  const window = windowOf('2026-09-16T09:00:00Z', period.days, { step: period.step })
  assert.equal(window.buckets.length, 52)
  assert.deepEqual(window.buckets.at(-1), { start: '2026-09-10', end: '2026-09-16' })
  assert.deepEqual(window.place(at('2026-09-09T23:00:00Z')), { current: true, bucket: 50 })
})

test('queries reach back far enough for a reader anywhere on Earth', () => {
  for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Tehran', 'UTC']) {
    const window = windowOf('2026-09-16T09:00:00Z', 30, { zone })
    assert.notEqual(window.place(window.since + 26 * 3600), null, zone)
    assert.equal(window.place(window.since - 1), null, zone)
  }
})

// --- Activity ---

const event = (metric, moment, who, postId = 1, networkId = 42) => ({ metric, at: at(moment), who, post_id: postId, network_id: networkId })

test('own likes and views do not count, and the parts add up to the totals', () => {
  const window = windowOf('2026-09-16T12:00:00Z', 7)
  const folded = math.foldActivity(
    [
      event('views', '2026-09-15T10:00:00Z', 'guest_1'),
      event('views', '2026-09-15T10:05:00Z', '0xb'),
      event('views', '2026-09-15T10:06:00Z', ME),
      event('likes', '2026-09-15T10:07:00Z', '0xb', 2),
      event('likes', '2026-09-15T10:08:00Z', ME, 2),
      event('comments', '2026-09-16T01:00:00Z', '0xb', 2, 8453),
      event('reposts', '2026-09-08T01:00:00Z', '0xc'),
      event('profile_views', '2026-09-16T02:00:00Z', 'guest_9', null, null),
    ],
    window,
    { self: ME },
  )

  assert.equal(folded.metrics.views.total, 2)
  assert.equal(folded.metrics.likes.total, 1)
  assert.deepEqual([folded.metrics.reposts.total, folded.metrics.reposts.previous], [0, 1])
  assert.equal(sum(folded.metrics.views.series), folded.metrics.views.total)
  for (const metric of math.POST_METRICS) {
    assert.equal(sum(folded.posts.map((post) => post[metric])), folded.metrics[metric].total, `${metric} by post`)
  }
  // The same id on two networks is two posts
  assert.equal(folded.posts.length, 3)
})

test('people are named for likes, comments and reposts, never for looking', () => {
  const window = windowOf('2026-09-16T12:00:00Z', 7)
  const folded = math.foldActivity(
    [event('views', '2026-09-15T10:00:00Z', '0xlooker'), event('profile_views', '2026-09-15T10:00:00Z', '0xlooker', null, null), event('likes', '2026-09-15T10:00:00Z', '0xfan')],
    window,
  )
  assert.deepEqual(folded.people.map((person) => person.wallet_address), ['0xfan'])
})

test('somebody who likes ten posts in one sitting was here once', () => {
  const window = windowOf('2026-09-16T12:00:00Z', 7)
  const spree = Array.from({ length: 10 }, (_, index) => event('likes', `2026-09-15T10:0${index}:00Z`, '0xb', index))
  const { visits, visitors } = math.foldActivity([...spree, event('likes', '2026-09-14T10:00:00Z', '0xb')], window)
  // Tuesday the 15th and Monday the 14th, both 10 AM to noon
  assert.equal(visits[2][5], 1)
  assert.equal(visits[1][5], 1)
  assert.equal(visitors, 1)
})

test('a change is a percentage only once there is enough to take one of', () => {
  assert.deepEqual(math.changeFrom(1, 3), { direction: 'up', difference: 2, percent: null })
  assert.deepEqual(math.changeFrom(0, 40), { direction: 'up', difference: 40, percent: null })
  assert.deepEqual(math.changeFrom(200, 150), { direction: 'down', difference: -50, percent: -0.25 })
  assert.equal(math.changeFrom(12, 12).direction, 'same')
})

test('posts and formats rank by the metric asked for', () => {
  const posts = [
    { id: 1, at: 1, views: 90, likes: 1, comments: 0, reposts: 0 },
    { id: 2, at: 2, views: 10, likes: 9, comments: 2, reposts: 1 },
    { id: 3, at: 3, views: 0, likes: 0, comments: 0, reposts: 0 },
  ]
  assert.deepEqual(math.rankPosts(posts, 'views', 5).map((post) => post.id), [1, 2])
  assert.deepEqual(math.rankPosts(posts, 'likes', 5).map((post) => post.id), [2, 1])
  assert.deepEqual(math.rankPosts(posts, 'followers', 1).map((post) => post.id), [2], 'any other metric means all reactions')

  const formats = [
    { format: 'text', posts: 10, views: 100, likes: 10, comments: 0, reposts: 0 },
    { format: 'photo', posts: 2, views: 30, likes: 1, comments: 0, reposts: 0 },
  ]
  assert.deepEqual(math.rankFormats(formats, 'views').map((entry) => [entry.format, entry.average]), [['photo', 15], ['text', 10]])
  assert.equal(math.rankFormats(formats, 'likes')[0].format, 'text')
})

// --- When people are around ---

test('weekdays that came round more often do not win for that alone', () => {
  // 30 days ending Wednesday 16 September hold five Tuesdays and Wednesdays, four of the others
  const window = windowOf('2026-09-16T23:59:00Z', 30)
  const visits = Array.from({ length: 7 }, () => new Array(12).fill(0))
  visits[2][5] = 10 // Tuesdays: 10 over 5
  visits[4][5] = 9 // Thursdays: 9 over 4
  const grid = math.weekGrid(visits, window)
  assert.equal(grid.turns[2][5], 5)
  assert.equal(grid.turns[4][5], 4)
  assert.equal(grid.average[2][5], 2)
  assert.deepEqual(grid.best[0], { weekday: 4, hour: 10 })
})

test('hours still to come today are not counted as quiet ones', () => {
  const window = windowOf('2026-09-16T09:30:00Z', 7)
  const { turns } = math.weekGrid(Array.from({ length: 7 }, () => new Array(12).fill(0)), window)
  assert.equal(turns[3][4], 1, 'Wednesday 8 to 10 AM has begun')
  assert.equal(turns[3][5], 0, 'Wednesday 10 AM to noon has not')
  assert.equal(sum(turns.flat()), 6 * 12 + 5)
})

test('one visit is chance, and a handful of people is not an audience', () => {
  const window = windowOf('2026-09-16T23:59:00Z', 7)
  const visits = Array.from({ length: 7 }, () => new Array(12).fill(0))
  visits[1][3] = 1
  assert.deepEqual(math.weekGrid(visits, window).best, [])
  visits[1][3] = 40
  assert.equal(math.isEnoughToTell(visits, 2), false)
  assert.equal(math.isEnoughToTell(visits, 12), true)
  visits[1][3] = 12
  assert.equal(math.isEnoughToTell(visits, 12), false)
})

test('counts grouped by moment land in the same grid, in the reader’s time', () => {
  const window = windowOf('2026-09-16T23:00:00Z', 30, { zone: 'Asia/Tehran' })
  const visits = math.visitsFromSlots(
    [{ at: at('2026-09-15T20:45:00Z'), people: 3 }, { at: at('2026-06-01T10:00:00Z'), people: 9 }, { at: at('2026-09-17T10:00:00Z'), people: 9 }],
    window,
  )
  assert.equal(visits[3][0], 3, '20:45 UTC on Tuesday is Wednesday just after midnight in Tehran')
  assert.equal(sum(visits.flat()), 3, 'and what lies outside the period is left out')
})

// --- Followers ---

let block = 8_000_000
const follow = (follower, moment, { following = true, network = 42, height = (block += 10) } = {}) => ({
  follower,
  network_id: network,
  following,
  block: height,
  at: at(moment),
})

test('the line ends on today’s real number and walks back from there', () => {
  const window = windowOf('2026-09-16T12:00:00Z', 7)
  const history = math.followerHistory(
    [
      follow('0xa', '2026-08-20T10:00:00Z'),
      follow('0xb', '2026-08-21T10:00:00Z'),
      follow('0xc', '2026-09-12T10:00:00Z'),
      follow('0xd', '2026-09-14T10:00:00Z', { following: false }),
    ],
    window,
  )
  assert.equal(history.total, 3)
  // 10th to 16th: a, b and d; then c joins on the 12th; then d leaves on the 14th
  assert.deepEqual(history.series, [3, 3, 4, 4, 3, 3, 3])
  assert.deepEqual([history.gained, history.lost, history.change], [1, 1, 0])
  assert.equal(history.known_from, null)
})

test('people who left long ago do not pull the count down', () => {
  const window = windowOf('2026-09-16T12:00:00Z', 7)
  const gone = Array.from({ length: 50 }, (_, index) => follow(`0xgone${index}`, '2026-08-25T10:00:00Z', { following: false }))
  const history = math.followerHistory([follow('0xa', '2026-08-25T11:00:00Z'), ...gone], window)
  assert.deepEqual([history.total, history.change], [1, 0])
  assert.ok(history.series.every((count) => count === 1), 'it used to end at −49')
})

test('one person following on two networks is one follower', () => {
  const window = windowOf('2026-09-16T12:00:00Z', 7)
  const history = math.followerHistory(
    [
      follow('0xa', '2026-08-25T10:00:00Z'),
      follow('0xa', '2026-09-13T10:00:00Z', { network: 8453, height: 50_000_000 }),
      // Left on one network, still there on the other: nobody left
      follow('0xb', '2026-08-25T10:00:00Z', { network: 8453, height: 49_000_000 }),
      follow('0xb', '2026-09-14T10:00:00Z', { following: false }),
    ],
    window,
  )
  assert.equal(history.total, 2)
  assert.deepEqual([history.gained, history.lost], [0, 0])
  assert.ok(history.series.every((count) => count === 2))
})

test('the day old follows were read in is not drawn as growth', () => {
  const window = windowOf('2026-09-16T12:00:00Z', 14)
  // Years of follows recorded in one evening, then two real ones, one of them the next day
  const old = Array.from({ length: 40 }, (_, index) => follow(`0xold${index}`, '2026-09-08T20:00:00Z', { height: 5_000_000 + index * 20_000 }))
  const history = math.followerHistory([...old, follow('0xnew', '2026-09-09T09:00:00Z', { height: 8_100_000 }), follow('0xnewer', '2026-09-12T10:00:00Z', { height: 8_120_000 })], window)
  assert.equal(history.known_from, '2026-09-08')
  assert.deepEqual(history.series.slice(0, 5), [null, null, null, null, null])
  assert.equal(history.series[5], 40, 'the evening of the 8th')
  assert.equal(history.series.at(-1), 42)
  assert.deepEqual([history.gained, history.change], [2, 2])
})

test('a busy ordinary day is growth, on fast chains and slow ones', () => {
  const window = windowOf('2026-09-16T12:00:00Z', 7)
  const day = Array.from({ length: 24 }, (_, hour) => `2026-09-14T${String(hour).padStart(2, '0')}:00:00Z`)
  const lukso = day.map((moment, hour) => follow(`0xl${hour}`, moment, { height: 8_300_000 + hour * 300 }))
  // Monad: a block every 0.4 seconds, 9,000 an hour
  const monad = day.map((moment, hour) => follow(`0xm${hour}`, moment, { network: 143, height: 30_000_000 + hour * 9_000 }))
  const history = math.followerHistory([...lukso, ...monad], window)
  assert.equal(history.known_from, null)
  assert.deepEqual([history.gained, history.series[0], history.total], [48, 0, 48])
})

test('nobody following yet is a flat zero, not an error', () => {
  const history = math.followerHistory([], windowOf('2026-09-16T12:00:00Z', 7))
  assert.deepEqual(history, { total: 0, change: 0, gained: 0, lost: 0, series: [0, 0, 0, 0, 0, 0, 0], known_from: null })
})

// --- Posts and periods ---

const media = (...items) => ({ elements: [{ type: 'text', data: { text: 'hi' } }, { type: 'media', data: { items } }] })

test('a post is named for what it carries', () => {
  assert.equal(postFormat(media()), 'text')
  assert.equal(postFormat(media({ type: 'image', cid: 'ipfs://a' })), 'photo')
  assert.equal(postFormat(media({ type: 'image' }, { type: 'video' })), 'video')
  assert.equal(postFormat({ ...media({ type: 'image' }), poll: { pollId: '1' } }), 'poll')
  assert.equal(postFormat({ ...media(), song: { id: 60 } }), 'song')
  assert.equal(postFormat({ ...media(), quoteOf: '12' }), 'quote')
  assert.equal(postFormat({ ...media({ type: 'video' }), quoteOf: '12' }), 'video')
  assert.equal(postFormat({ encrypted: true, ciphertext: '…', poll: {} }), 'locked')
  assert.equal(postFormat('not json'), 'text')
  assert.equal(postFormat(null), 'text')
  for (const content of [media(), { ...media(), article: {} }, { ...media(), hupTask: {} }, { encrypted: true }]) {
    assert.ok(POST_FORMAT_LABELS[postFormat(content)])
  }
})

test('a thumbnail never gives away a spoiler or a locked post', () => {
  assert.equal(postThumbnail(media({ type: 'image', cid: 'ipfs://a' })), 'ipfs://a')
  assert.equal(postThumbnail(media({ type: 'video', cid: 'ipfs://v', poster: 'ipfs://p' })), 'ipfs://p')
  assert.equal(postThumbnail(media({ type: 'video', cid: 'ipfs://v' })), null)
  assert.equal(postThumbnail(media({ type: 'image', cid: 'ipfs://s', spoiler: true }, { type: 'image', cid: 'ipfs://b' })), 'ipfs://b')
  assert.equal(postThumbnail({ encrypted: true, ...media({ type: 'image', cid: 'ipfs://a' }) }), null)
  assert.equal(postThumbnail({ ...media(), article: { cover: 'ipfs://c' } }), 'ipfs://c')
})

test('the free periods stay free, and every period is whole bars', () => {
  assert.deepEqual(INSIGHTS_PERIODS.filter((period) => !isPremiumPeriod(period)).map((period) => period.value), ['7d', '14d', '30d'])
  assert.equal(findInsightsPeriod('nonsense').days, FREE_INSIGHTS_DAYS)
  assert.equal(findInsightsPeriod(null).value, '30d')
  for (const period of INSIGHTS_PERIODS) assert.equal(period.days % period.step, 0, period.value)
  assert.deepEqual([periodName(30), periodName(364)], ['30 days', '12 months'], 'nobody calls a year 364 days')
})
