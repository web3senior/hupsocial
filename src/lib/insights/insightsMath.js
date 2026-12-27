/**
 * @file lib/insights/insightsMath.js
 * @description The arithmetic behind the Insights page, with no database in it: days in the
 * reader's own time zone, a period against the one before it, followers over time, and when
 * people are around. lib/insights/readInsights.js feeds it rows; the page uses the rankings.
 */

const HOUR = 3600
const DAY = 24 * HOUR

/** What a post collects, and what a profile does. Followers are counted apart, from `follows`. */
export const POST_METRICS = ['views', 'likes', 'comments', 'reposts']
export const ACTIVITY_METRICS = [...POST_METRICS, 'profile_views']

/** Hours in one column of the "when people are around" grid. */
export const BAND_HOURS = 2
const BANDS = 24 / BAND_HOURS

/* Below this a grid shows one keen reader's habits, not an audience's */
const MIN_VISITS = 30
const MIN_VISITORS = 5

/* The smallest number worth taking a percentage of */
const MIN_PERCENT_BASE = 10

// --- Dates ---

/**
 * @param {string|null|undefined} name An IANA zone, as the reader's browser reports it.
 * @returns {string} The same zone, or 'UTC' for one this server does not know.
 */
export function readTimeZone(name) {
  if (!name) return 'UTC'
  try {
    return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone
  } catch {
    return 'UTC'
  }
}

/**
 * A wall clock for one time zone. Days come out as whole numbers (days since 1 January 1970 on
 * that zone's calendar), so a period is plain addition and a clock change never shortens one.
 * @param {string} timeZone
 * @returns {(seconds: number) => {day: number, weekday: number, hour: number}} Weekday 0 is Sunday.
 */
export function zoneClock(timeZone) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })

  const measure = (seconds) => {
    const part = Object.fromEntries(format.formatToParts(seconds * 1000).map(({ type, value }) => [type, Number(value)]))
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) / 1000 - seconds
  }

  // A zone's offset changes twice a year at most, and measuring one is slow. So each UTC day is
  // measured at its two ends, and only a day the ends disagree on is measured again per moment.
  const measured = new Map()
  const offsetAtStartOf = (utcDay) => {
    if (!measured.has(utcDay)) measured.set(utcDay, measure(utcDay * DAY))
    return measured.get(utcDay)
  }

  return (seconds) => {
    const utcDay = Math.floor(seconds / DAY)
    const offset = offsetAtStartOf(utcDay)
    const wall = seconds + (offset === offsetAtStartOf(utcDay + 1) ? offset : measure(seconds))
    const day = Math.floor(wall / DAY)
    // Day 0 was a Thursday
    return { day, weekday: (((day + 4) % 7) + 7) % 7, hour: Math.floor((wall - day * DAY) / HOUR) }
  }
}

/** A calendar day's number as 'YYYY-MM-DD'. */
export const dayKey = (day) => new Date(day * DAY * 1000).toISOString().slice(0, 10)

/**
 * The period being looked at, and the one just before it.
 *
 * Today is only part of a day, so the earlier period stops at this same moment of its own last
 * day: a morning is compared with a morning rather than with a whole day.
 * @param {{now: number, days: number, step?: number, clock: Function}} options `now` in seconds;
 *   `step` is how many days one bar covers.
 */
export function insightsWindow({ now, days, step = 1, clock }) {
  const today = clock(now).day
  const first = today - days + 1
  const previousFirst = first - days
  const previousEnd = now - days * DAY

  return {
    now,
    step,
    clock,
    first,
    today,
    /** What each bar covers, first and last day. The earlier period has as many. */
    buckets: Array.from({ length: days / step }, (_, index) => ({
      start: dayKey(first + index * step),
      end: dayKey(first + (index + 1) * step - 1),
    })),
    // The earliest moment a query needs. No zone is over 14 hours ahead of UTC, so this is
    // never too late; `place` leaves out what comes back from before the period.
    since: previousFirst * DAY - 14 * HOUR,
    /** Which bar a moment belongs to, and in which of the two periods. Null when in neither. */
    place(at, { day } = clock(at)) {
      if (at > now) return null
      if (day >= first) return { current: true, bucket: Math.floor((day - first) / step) }
      if (day >= previousFirst && at <= previousEnd) return { current: false, bucket: Math.floor((day - previousFirst) / step) }
      return null
    },
  }
}

// --- Comparing ---

/**
 * How a number moved against the period before. It is a percentage only once there is enough to
 * take a percentage of: going from 1 to 3 is "2 more", not "up 200%".
 * @returns {{direction: 'up'|'down'|'same', difference: number, percent: number|null}}
 */
export function changeFrom(previous, current) {
  const difference = current - previous
  return {
    direction: difference > 0 ? 'up' : difference < 0 ? 'down' : 'same',
    difference,
    percent: previous >= MIN_PERCENT_BASE ? difference / previous : null,
  }
}

export const reactionsOf = (row) => row.likes + row.comments + row.reposts

/** A post's (or a group of posts') score by one metric, or by every reaction for the other two. */
export const measureBy = (row, metric) => (POST_METRICS.includes(metric) ? row[metric] : reactionsOf(row))

/** The posts with the most of something, best first, without the ones that got none of it. */
export const rankPosts = (posts, metric, limit) =>
  posts
    .filter((post) => measureBy(post, metric) > 0)
    .sort((a, b) => measureBy(b, metric) - measureBy(a, metric) || reactionsOf(b) - reactionsOf(a) || b.views - a.views || b.at - a.at)
    .slice(0, limit)

/** Each kind of post by what one of them usually gets, best first. */
export const rankFormats = (formats, metric) =>
  formats
    .map((entry) => ({ ...entry, average: measureBy(entry, metric) / entry.posts }))
    .sort((a, b) => b.average - a.average || b.posts - a.posts)

// --- Activity ---

const emptyCounts = () => ({ views: 0, likes: 0, comments: 0, reposts: 0 })
const emptyGrid = () => Array.from({ length: 7 }, () => new Array(BANDS).fill(0))

/** The entry a map holds for a key, made first when there is none. */
const entryOf = (map, key, make) => {
  if (!map.has(key)) map.set(key, make())
  return map.get(key)
}

/**
 * Everything the page says about activity, from one pass over it, so the tiles, the chart, the
 * posts and the people always add up to each other.
 * @param {Array<{metric: string, at: number, who: string, post_id?: number|string, network_id?: number}>} events
 * @param {Object} window From insightsWindow.
 * @param {{self?: string}} [options] The account itself, whose own likes and views do not count.
 */
export function foldActivity(events, window, { self } = {}) {
  const metrics = Object.fromEntries(
    ACTIVITY_METRICS.map((metric) => [
      metric,
      { total: 0, previous: 0, series: window.buckets.map(() => 0), previous_series: window.buckets.map(() => 0) },
    ]),
  )
  const posts = new Map()
  const people = new Map()
  const visits = emptyGrid()
  const visitors = new Set()
  const counted = new Set()

  for (const { metric, at, who, post_id: postId, network_id: networkId } of events) {
    if (who === self) continue
    const moment = window.clock(at)
    const placed = window.place(at, moment)
    if (!placed) continue

    const counts = metrics[metric]
    if (!placed.current) {
      counts.previous += 1
      counts.previous_series[placed.bucket] += 1
      continue
    }
    counts.total += 1
    counts.series[placed.bucket] += 1

    if (metric !== 'profile_views') {
      entryOf(posts, `${networkId}:${postId}`, () => ({ id: postId, network_id: networkId, ...emptyCounts() }))[metric] += 1
      // Likes, comments and reposts are public. Who only looked is not, so views name nobody.
      if (metric !== 'views') entryOf(people, who, () => ({ wallet_address: who, ...emptyCounts() }))[metric] += 1
    }

    // Somebody who likes ten posts in one sitting was here once
    const band = Math.floor(moment.hour / BAND_HOURS)
    const visit = `${who}|${moment.day}|${band}`
    if (!counted.has(visit)) {
      counted.add(visit)
      visitors.add(who)
      visits[moment.weekday][band] += 1
    }
  }

  return { metrics, posts: [...posts.values()], people: [...people.values()], visits, visitors: visitors.size }
}

// --- When people are around ---

/** How often each slot of the week has come round in the period, which is not the same for all. */
function slotTurns({ first, today, now, clock }) {
  const turns = emptyGrid()
  const currentBand = Math.floor(clock(now).hour / BAND_HOURS)
  for (let day = first; day <= today; day += 1) {
    const bands = day === today ? currentBand + 1 : BANDS
    for (let band = 0; band < bands; band += 1) turns[(((day + 4) % 7) + 7) % 7][band] += 1
  }
  return turns
}

/**
 * Visits by weekday and time of day, as averages. A 30 day period holds five of some weekdays and
 * four of the others, so plain totals would favour whichever two came round once more.
 * @param {number[][]} visits Weekday by band.
 * @param {Object} window The window the visits were counted in.
 * @returns {{visits: number[][], turns: number[][], average: number[][], best: Array<{weekday: number, hour: number}>}}
 */
export function weekGrid(visits, window) {
  const turns = slotTurns(window)
  const average = visits.map((row, weekday) => row.map((count, band) => (turns[weekday][band] ? count / turns[weekday][band] : 0)))

  const best = average
    .flatMap((row, weekday) => row.map((value, band) => ({ weekday, hour: band * BAND_HOURS, value, count: visits[weekday][band] })))
    // Once is chance
    .filter((slot) => slot.count > 1)
    .sort((a, b) => b.value - a.value || b.count - a.count)
    .slice(0, 3)
    .map(({ weekday, hour }) => ({ weekday, hour }))

  return { visits, turns, average, best }
}

/** Whether there were enough visits, by enough people, to call it an audience's habit. */
export const isEnoughToTell = (visits, visitors) => visitors >= MIN_VISITORS && visits.flat().reduce((sum, count) => sum + count, 0) >= MIN_VISITS

/** The same grid from counts already grouped by moment: `[{ at, people }]`. */
export function visitsFromSlots(slots, window) {
  const visits = emptyGrid()
  for (const { at, people } of slots) {
    const moment = window.clock(at)
    if (at > window.now || moment.day < window.first) continue
    visits[moment.weekday][Math.floor(moment.hour / BAND_HOURS)] += people
  }
  return visits
}

// --- Followers ---

/* LUKSO is the one chain whose follower registry is older than Hup. Everywhere else the shortest
   block time there is, so an ordinary day is never taken for an import. */
const BLOCK_SECONDS = { 42: 12, 4201: 12 }
const SHORTEST_BLOCK_SECONDS = 0.25

/**
 * The last moment at which a batch of old follows was read in, or null.
 *
 * A follow is dated when the indexer reads it, and the indexer read years of LUKSO follows in
 * its first two days. Those rows give themselves away by their blocks: follows recorded on one
 * day whose blocks lie weeks apart did not happen on that day.
 */
function lastImport(rows) {
  const days = new Map()
  for (const { network_id: networkId, block, at } of rows) {
    if (!block) continue
    const day = entryOf(days, `${networkId}:${Math.floor(at / DAY)}`, () => ({ networkId, low: block, high: block, at }))
    day.low = Math.min(day.low, block)
    day.high = Math.max(day.high, block)
    day.at = Math.max(day.at, at)
  }

  const imports = [...days.values()].filter(
    ({ networkId, low, high }) => (high - low) * (BLOCK_SECONDS[networkId] ?? SHORTEST_BLOCK_SECONDS) > 2 * DAY,
  )
  return imports.length ? Math.max(...imports.map((day) => day.at)) : null
}

/**
 * Followers over the period, worked back from today's real number.
 *
 * `follows` keeps one row per follower and network with how things stand now: following or not,
 * and since when. It is not a list of every follow and unfollow, so adding its rows up from the
 * start drifts away from the truth. Counting back from today cannot.
 * @param {Array<{follower: string, network_id: number, following: boolean, block: number|null, at: number}>} rows
 * @param {Object} window From insightsWindow.
 * @returns {{total: number, change: number, gained: number, lost: number, series: Array<number|null>, known_from: string|null}}
 *   `series` holds the count at the end of each bar. `known_from` is the first day it can say
 *   anything about, set only when that falls inside the period; earlier bars are null.
 */
export function followerHistory(rows, window) {
  const followers = new Map()
  for (const { follower, following, at } of rows) {
    const person = entryOf(followers, follower, () => ({ since: Infinity, left: -Infinity }))
    if (following) person.since = Math.min(person.since, at)
    else person.left = Math.max(person.left, at)
  }

  const imported = lastImport(rows)
  const joined = window.buckets.map(() => 0)
  const left = window.buckets.map(() => 0)
  let total = 0
  let gained = 0
  let lost = 0

  for (const person of followers.values()) {
    const follows = person.since !== Infinity
    if (follows) total += 1
    const at = follows ? person.since : person.left
    const placed = window.place(at)
    if (!placed?.current) continue
    ;(follows ? joined : left)[placed.bucket] += 1
    if (imported !== null && at <= imported) continue
    if (follows) gained += 1
    else lost += 1
  }

  const knownDay = imported === null ? -Infinity : window.clock(imported).day
  const series = []
  let count = total
  for (let bucket = window.buckets.length - 1; bucket >= 0; bucket -= 1) {
    const lastDay = window.first + (bucket + 1) * window.step - 1
    series[bucket] = lastDay < knownDay ? null : count
    count += left[bucket] - joined[bucket]
  }

  return {
    total,
    change: gained - lost,
    gained,
    lost,
    series,
    known_from: knownDay >= window.first ? dayKey(knownDay) : null,
  }
}
