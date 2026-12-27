/**
 * @file lib/music/length.js
 * @description How long songs are together: "15 min", "1 hr 5 min". The number never leaves its
 * unit at the end of a line.
 */

const HOUR_MINUTES = 60

const formatOf = (unit) => new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'short' })
const hours = formatOf('hour')
const minutes = formatOf('minute')

/** @param {number} seconds */
export const formatLength = (seconds) => {
  const all = Math.max(1, Math.round(seconds / 60))
  const whole = Math.floor(all / HOUR_MINUTES)
  const rest = all % HOUR_MINUTES
  return [whole > 0 && hours.format(whole), rest > 0 && minutes.format(rest)].filter(Boolean).join(' ').replaceAll(' ', '\u00a0')
}

/** @param {{ seconds: number }[]} songs */
export const lengthOf = (songs) => formatLength(songs.reduce((sum, { seconds }) => sum + seconds, 0))
