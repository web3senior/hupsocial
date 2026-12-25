/**
 * @file lib/dayNightTheme.js
 * @description The menu's "Auto" theme: light by day and dark by night, on the reader's own clock.
 * next-themes stamps whatever name it has stored onto <html>, so it is only ever given a real
 * light or dark. That the reader wants the clock to pick is a flag stored beside it.
 */

/** The theme names next-themes can store; 'system' follows the device. */
const STORED_THEMES = ['light', 'dark', 'system']

/** The menu's id for the clock-driven choice. */
export const CLOCK_THEME = 'clock'

/** useStoredChoice key and values for the flag; the first value is the default. */
export const CLOCK_FLAG_KEY = 'theme-clock'
export const CLOCK_FLAG_VALUES = ['off', 'on']

const DAY_STARTS = 7
const NIGHT_STARTS = 19

const isDay = (hour) => hour >= DAY_STARTS && hour < NIGHT_STARTS

/**
 * The theme the clock calls for.
 * @param {Date} [date]
 * @returns {'light'|'dark'}
 */
export const themeAt = (date = new Date()) => (isDay(date.getHours()) ? 'light' : 'dark')

/**
 * How long until the clock calls for the other theme. Built from calendar hours rather than a
 * fixed 12, so the switch stays on the hour across a daylight saving change.
 * @param {Date} [date]
 * @returns {number} Milliseconds, always above zero.
 */
export const msUntilSwitch = (date = new Date()) => {
  const hour = date.getHours()
  const next = new Date(date)
  if (hour >= NIGHT_STARTS) next.setDate(next.getDate() + 1)
  next.setHours(isDay(hour) ? NIGHT_STARTS : DAY_STARTS, 0, 0, 0)
  return next - date
}

/**
 * Runs in <head>, ahead of next-themes' own script, so the first paint already has the right
 * theme: last night's stored dark becomes light when Hup is opened in the morning. A stored name
 * the app no longer has becomes dark, since the one theme ever retired was a dark one.
 */
export const THEME_CLOCK_SCRIPT = `(function(){try{var s=localStorage,t=s.getItem('theme'),h=new Date().getHours();if(s.getItem(${JSON.stringify(`${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX}${CLOCK_FLAG_KEY}`)})==='on')s.setItem('theme',h>=${DAY_STARTS}&&h<${NIGHT_STARTS}?'light':'dark');else if(t&&${JSON.stringify(STORED_THEMES)}.indexOf(t)<0)s.setItem('theme','dark')}catch(e){}})()`
