/**
 * @file lib/scheduleTimes.js
 * @description The times the schedule window offers in one tap, and the trip between a moment and
 * what its date and time fields hold. All of it is in the viewer's own time zone.
 */

const MORNING_HOUR = 9
const EVENING_HOUR = 20
const DAWN_HOUR = 5
const SATURDAY = 6
const MONDAY = 1
const MAX_PICKS = 4
// "Tonight" this close to now would only repeat "In 1 hour"
const MIN_GAP_MS = 90 * 60 * 1000

const pad2 = (value) => String(value).padStart(2, '0')

/** An hour from `now`, rounded up to the next five minutes: always valid, and close to what most mean. */
export const inAnHour = (now) => {
  const date = new Date(now.getTime() + 60 * 60 * 1000)
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5, 0, 0)
  return date
}

/**
 * Four times worth offering, soonest first.
 * @param {Date} now
 * @returns {Array<{id: string, label: string, date: Date, isSoon: boolean}>} `isSoon` is today or
 *   tomorrow, when the hour says enough on its own.
 */
export const quickTimes = (now) => {
  const at = (days, hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour)
  const daysUntil = (weekday) => (weekday - now.getDay() + 7) % 7 || 7
  // At two in the morning "tomorrow morning" is the one about to come
  const isNight = now.getHours() < DAWN_HOUR

  const later = [
    { id: 'tonight', label: 'Tonight', days: 0, hour: EVENING_HOUR },
    { id: 'morning', label: isNight ? 'This morning' : 'Tomorrow morning', days: isNight ? 0 : 1, hour: MORNING_HOUR },
    { id: 'monday', label: 'Monday morning', days: daysUntil(MONDAY), hour: MORNING_HOUR },
    { id: 'evening', label: 'Tomorrow evening', days: 1, hour: EVENING_HOUR },
    { id: 'saturday', label: 'Saturday morning', days: daysUntil(SATURDAY), hour: MORNING_HOUR },
  ]
    // A weekday's name is for a day that is not already called tomorrow
    .filter(({ id, days }) => days > 1 || !['monday', 'saturday'].includes(id))
    .map(({ days, hour, ...pick }) => ({ ...pick, date: at(days, hour), isSoon: days < 2 }))
    .filter(({ date }) => date - now >= MIN_GAP_MS)

  return [{ id: 'hour', label: 'In 1 hour', date: inAnHour(now), isSoon: true }, ...later].slice(0, MAX_PICKS).sort((a, b) => a.date - b.date)
}

/** What `<input type="date">` and `<input type="time">` hold for a moment. */
export const fieldsFromDate = (date) => ({
  day: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
  time: `${pad2(date.getHours())}:${pad2(date.getMinutes())}`,
})

/**
 * The moment two fields name, or null while either is empty. A time that the clocks skip in spring
 * counts from after the jump; one they repeat in autumn is the first of the two.
 * @param {{day: string, time: string}} fields
 * @returns {number|null} Unix seconds.
 */
export const unixFromFields = ({ day, time }) => {
  // No zone in the text, so it is read in the viewer's
  const ms = day && time ? new Date(`${day}T${time}`).getTime() : Number.NaN
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000)
}
