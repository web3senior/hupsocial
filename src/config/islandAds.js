/**
 * @file config/islandAds.js
 * @description Hup Island ads, shared by the page and the server (lib/islandAds.js): the weekly
 * slots on the beach billboard and the checks an ad's picture, title and link must pass. A slot is
 * one UTC week from Monday 00:00 to the next Monday; a week is named by its Monday, 'YYYY-MM-DD'.
 * Pure.
 */

import { LayoutError } from '@/lib/islandLayout'

const DAY_MS = 86_400_000
const WEEK_MS = 7 * DAY_MS
const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/
const IPFS_RE = /^ipfs:\/\/[a-zA-Z0-9]{20,100}(\/[\w.-]+)?$/

/** The weekly price until the admin sets one, in USD. */
export const DEFAULT_AD_WEEK_USD = 50
/** How many weeks ahead can be booked (starting next Monday), and how many in one order. */
export const AD_WEEKS_AHEAD = 8
export const MAX_AD_WEEKS = 4
export const AD_TITLE_MAX = 48
export const AD_LINK_MAX = 200
/** The billboard's picture is 2:1 (other shapes are cropped to fill it); this is what an advertiser is asked for. */
export const AD_IMAGE_HINT = '2000 × 1000 px (2:1), PNG, JPG or WebP, up to 5 MB'
export const AD_IMAGE_MAX_BYTES = 5 * 1024 * 1024

/** The Monday 00:00 UTC that starts the week `ms` falls in, in ms. */
export const weekStartOf = (ms) => {
  const date = new Date(ms)
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  return midnight - ((date.getUTCDay() + 6) % 7) * DAY_MS
}

/** A week's name: its Monday, 'YYYY-MM-DD'. */
export const weekId = (ms) => new Date(weekStartOf(ms)).toISOString().slice(0, 10)

/** When a named week starts and ends, in ms (end exclusive), or null for a malformed name. */
export const weekRange = (id) => {
  if (!WEEK_RE.test(String(id))) return null
  const start = Date.parse(`${id}T00:00:00Z`)
  if (!Number.isFinite(start) || weekStartOf(start) !== start) return null
  return { start, end: start + WEEK_MS }
}

/** The weeks that can be booked at `now`: the next AD_WEEKS_AHEAD, starting next Monday. */
export const bookableWeeks = (now = Date.now()) => {
  const next = weekStartOf(now) + WEEK_MS
  return Array.from({ length: AD_WEEKS_AHEAD }, (_, i) => weekId(next + i * WEEK_MS))
}

/** The week running now. */
export const currentWeek = (now = Date.now()) => weekId(now)

/** An ad's title: one line, trimmed, 2 to AD_TITLE_MAX characters. */
export const normalizeAdTitle = (value) => {
  const title = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (title.length < 2) throw new LayoutError('Give the ad a title')
  if ([...title].length > AD_TITLE_MAX) throw new LayoutError(`Keep the title to ${AD_TITLE_MAX} characters`)
  return title
}

/** An ad's link: '' for none, or an https:// address. */
export const normalizeAdLink = (value) => {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (text.length > AD_LINK_MAX) throw new LayoutError('That link is too long')
  let url
  try {
    url = new URL(text)
  } catch {
    throw new LayoutError('The link must be a full https:// address')
  }
  if (url.protocol !== 'https:' || !url.hostname.includes('.')) throw new LayoutError('The link must be a full https:// address')
  return url.toString()
}

/** An ad's picture: an uploaded ipfs:// file. */
export const normalizeAdImage = (value) => {
  const uri = String(value ?? '').trim()
  if (!IPFS_RE.test(uri) || uri.length > 255) throw new LayoutError('Upload a picture for the ad')
  return uri
}

/** The weeks an order asks for: known, bookable now, 1 to MAX_AD_WEEKS of them, in order. */
export const normalizeAdWeeks = (value, now = Date.now()) => {
  const open = new Set(bookableWeeks(now))
  const weeks = [...new Set(Array.isArray(value) ? value.map(String) : [])].sort()
  if (!weeks.length) throw new LayoutError('Choose at least one week')
  if (weeks.length > MAX_AD_WEEKS) throw new LayoutError(`Up to ${MAX_AD_WEEKS} weeks at a time`)
  const late = weeks.find((week) => !open.has(week))
  if (late) throw new LayoutError(`The week of ${late} can't be booked`)
  return weeks
}
