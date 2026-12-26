/**
 * @file lib/chatTime.js
 * @description How a conversation names a moment: the day in words while it is near ("Today",
 * "Yesterday", "Thursday"), the date once it is not, and the time beside it. Every word comes from
 * Intl, so it follows the reader's own language and clock.
 *
 * Pure module. src/tests/dm imports it directly.
 */

const DAY_MS = 24 * 60 * 60 * 1000

const cache = new Map()
const formatter = (kind, locale, build) => {
  const key = `${kind}:${locale ?? ''}`
  if (!cache.has(key)) cache.set(key, build())
  return cache.get(key)
}

const midnight = (time) => {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

// Rounded, because a day that changes to or from summer time is an hour short or long
const daysBetween = (earlier, later) => Math.round((midnight(later) - midnight(earlier)) / DAY_MS)

const capitalize = (text, locale) => {
  const [first = '', ...rest] = Array.from(text)
  return first.toLocaleUpperCase(locale) + rest.join('')
}

/** @returns {number} Milliseconds for a stored time, whichever of the two date shapes it comes in. */
export const parseChatTime = (value) => new Date(String(value).replace(' ', 'T')).getTime()

/** Whether two moments fall on the same day of the reader's calendar. */
export const isSameChatDay = (a, b) => daysBetween(a, b) === 0

/**
 * @param {number} time Milliseconds.
 * @param {number} [now]
 * @param {string} [locale] The browser's own when left out.
 * @returns {string} "Today", "Yesterday", a weekday within the last week, "Dec 12", or "Dec 12, 2025".
 */
export const chatDay = (time, now = Date.now(), locale) => {
  if (!Number.isFinite(time)) return ''
  // A server clock a little ahead of this one never puts a line in tomorrow
  const days = Math.max(0, daysBetween(time, now))
  if (days < 2) {
    const relative = formatter('relative', locale, () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }))
    return capitalize(relative.format(days === 0 ? 0 : -1, 'day'), locale)
  }
  if (days < 7) return capitalize(formatter('weekday', locale, () => new Intl.DateTimeFormat(locale, { weekday: 'long' })).format(time), locale)
  if (new Date(time).getFullYear() === new Date(now).getFullYear()) {
    return formatter('date', locale, () => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })).format(time)
  }
  return formatter('year', locale, () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })).format(time)
}

/** @returns {string} The time of day, "6:52 PM". */
export const chatClock = (time, locale) =>
  Number.isFinite(time) ? formatter('clock', locale, () => new Intl.DateTimeFormat(locale, { timeStyle: 'short' })).format(time) : ''
