// Round times for every length, from 1 minute to 30 days: countdowns that grow days and hours,
// and round labels that carry the date once a round runs a day or longer.

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dated = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const DAY = 86_400

const pad = (value) => String(value).padStart(2, '0')

/**
 * The countdown's units, largest first: Days·Hrs·Mins·Secs for a day or more left, Hrs·Mins·Secs
 * for an hour or more, otherwise Mins·Secs.
 * @param {number} seconds Time left; negative counts as zero.
 * @returns {Array<{ value: number, unit: string }>}
 */
export function countdownParts(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  const days = Math.floor(s / DAY)
  const hours = Math.floor((s % DAY) / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  const secs = s % 60
  if (days > 0) return [{ value: days, unit: days === 1 ? 'Day' : 'Days' }, { value: hours, unit: 'Hrs' }, { value: minutes, unit: 'Mins' }, { value: secs, unit: 'Secs' }]
  if (hours > 0) return [{ value: hours, unit: 'Hrs' }, { value: minutes, unit: 'Mins' }, { value: secs, unit: 'Secs' }]
  return [{ value: minutes, unit: 'Mins' }, { value: secs, unit: 'Secs' }]
}

/** Time left as text: "6d 23h 04m 09s", "2:04:59" or "04:59". */
export function remainingText(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  const days = Math.floor(s / DAY)
  const hours = Math.floor((s % DAY) / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h ${pad(minutes)}m ${pad(s % 60)}s`
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(s % 60)}`
  return `${pad(minutes)}:${pad(s % 60)}`
}

/** When a round starts: the time of day, plus the date for rounds a day or longer. */
export function roundStartText(startsAt, duration) {
  return (duration >= DAY ? dated : clock).format(startsAt * 1000)
}

/** A round's span: "1:05 PM–1:10 PM", or "Nov 26, 1:00 AM – Dec 3, 1:00 AM" for long rounds. */
export function roundRangeText(startsAt, endsAt, duration) {
  if (duration >= DAY) return `${dated.format(startsAt * 1000)} – ${dated.format(endsAt * 1000)}`
  return `${clock.format(startsAt * 1000)}–${clock.format(endsAt * 1000)}`
}
