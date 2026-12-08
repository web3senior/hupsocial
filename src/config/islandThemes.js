/**
 * @file config/islandThemes.js
 * @description Hup Island seasons and holidays, shared by the admin page, the server
 * (lib/islandThemes.js) and the island (SeasonScene). A theme is how the island looks between two
 * dates, built from the blocks below, so a new season or holiday is something the admin puts
 * together, never new code:
 *   weather      what falls from the sky (WEATHER), and how much
 *   snowCover    how white the ground and the tops of trees and rocks turn (0 to 1)
 *   tint         a colour laid over the light, fog and sky, and how strongly (a cold winter blue,
 *                a Halloween violet)
 *   pieces       set pieces placed on the island for it (PIECES), such as the Christmas tree
 *   greeting     a line each visitor is greeted with once while it runs
 * Only a new kind of set piece or weather needs code: one entry here and its part in SeasonScene.
 * Pure.
 */

/** What can fall from the sky. */
export const WEATHER = {
  none: { label: 'Clear' },
  snow: { label: 'Snow' },
  rain: { label: 'Rain' },
  leaves: { label: 'Falling leaves' },
  petals: { label: 'Blossom petals' },
}

/** Set pieces a theme can place, each drawn by SeasonScene. */
export const PIECES = {
  christmasTree: { label: 'Christmas tree', blurb: 'A tall decorated tree with presents and snowmen, straight ahead of arriving visitors' },
  santaHat: { label: 'Santa hat on Coco', blurb: 'Coco the island dog wears a Santa hat' },
}

export const GREETING_MAX = 90
const NAME_MAX = 64
const HEX_RE = /^#[0-9a-f]{6}$/i

/** A theme that changes nothing: the island's own summer look. */
export const PLAIN_THEME = { weather: 'none', weatherAmount: 0.6, snowCover: 0, tint: '#ffffff', tintAmount: 0, pieces: [], greeting: '' }

const clamp01 = (value, fallback) => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(1, Math.max(0, Math.round(number * 100) / 100)) : fallback
}

/** A theme's settings, cleaned: unknown blocks dropped, numbers held to their range. */
export function normalizeThemeConfig(input) {
  const source = input && typeof input === 'object' ? input : {}
  return {
    weather: Object.hasOwn(WEATHER, source.weather) ? source.weather : PLAIN_THEME.weather,
    weatherAmount: clamp01(source.weatherAmount, PLAIN_THEME.weatherAmount),
    snowCover: clamp01(source.snowCover, PLAIN_THEME.snowCover),
    tint: HEX_RE.test(String(source.tint ?? '')) ? String(source.tint).toLowerCase() : PLAIN_THEME.tint,
    // More than half a tint and the island stops looking like itself
    tintAmount: Math.min(0.5, clamp01(source.tintAmount, PLAIN_THEME.tintAmount)),
    pieces: [...new Set(Array.isArray(source.pieces) ? source.pieces : [])].filter((piece) => Object.hasOwn(PIECES, piece)),
    greeting: String(source.greeting ?? '').replace(/\s+/g, ' ').trim().slice(0, GREETING_MAX),
  }
}

/** A theme's name: one line, 2 to 64 characters, or null when it isn't one. */
export const normalizeThemeName = (value) => {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim()
  return name.length >= 2 && name.length <= NAME_MAX ? name : null
}

/**
 * Ready-made starting points for the admin's form: a name, settings and the dates it usually runs
 * (month and day, UTC; an end before the start runs into the next year). Picking one only fills the
 * form; everything stays editable.
 */
export const PRESETS = {
  christmas: {
    name: 'Christmas',
    from: [12, 10],
    to: [1, 7],
    config: { weather: 'snow', weatherAmount: 0.7, snowCover: 0.85, tint: '#cfe0ff', tintAmount: 0.18, pieces: ['christmasTree', 'santaHat'], greeting: '🎄 Merry Christmas from Hup Island! Find the tree on the beach.' },
  },
  winter: {
    name: 'Winter',
    from: [1, 7],
    to: [2, 28],
    config: { weather: 'snow', weatherAmount: 0.45, snowCover: 0.6, tint: '#d6e4ff', tintAmount: 0.15, pieces: [], greeting: '❄️ Winter has come to Hup Island.' },
  },
  valentines: {
    name: 'Valentine’s',
    from: [2, 10],
    to: [2, 15],
    config: { weather: 'petals', weatherAmount: 0.5, snowCover: 0, tint: '#ffc6dc', tintAmount: 0.12, pieces: [], greeting: '💕 Love is in the air on Hup Island.' },
  },
  spring: {
    name: 'Spring',
    from: [3, 20],
    to: [5, 31],
    config: { weather: 'petals', weatherAmount: 0.35, snowCover: 0, tint: '#fff0f6', tintAmount: 0.06, pieces: [], greeting: '🌸 Spring is blooming on Hup Island.' },
  },
  autumn: {
    name: 'Autumn',
    from: [9, 22],
    to: [10, 24],
    config: { weather: 'leaves', weatherAmount: 0.45, snowCover: 0, tint: '#ffd9a8', tintAmount: 0.14, pieces: [], greeting: '🍂 Autumn leaves are falling on Hup Island.' },
  },
  halloween: {
    name: 'Halloween',
    from: [10, 24],
    to: [11, 2],
    config: { weather: 'leaves', weatherAmount: 0.4, snowCover: 0, tint: '#9b7bd6', tintAmount: 0.28, pieces: [], greeting: '🎃 Spooky days on Hup Island.' },
  },
  rain: {
    name: 'Rainy days',
    from: null,
    to: null,
    config: { weather: 'rain', weatherAmount: 0.6, snowCover: 0, tint: '#aab8c8', tintAmount: 0.22, pieces: [], greeting: '' },
  },
}

/**
 * A preset's next window from `now`: this year's, or next year's once this year's has ended. A
 * preset without dates runs a week from now. In ms.
 */
export function presetWindow(id, now = Date.now()) {
  const preset = PRESETS[id]
  if (!preset?.from) return { start: now, end: now + 7 * 86_400_000 }
  const year = new Date(now).getUTCFullYear()
  const window = (y) => {
    const start = Date.UTC(y, preset.from[0] - 1, preset.from[1])
    const endYear = preset.to[0] < preset.from[0] ? y + 1 : y
    return { start, end: Date.UTC(endYear, preset.to[0] - 1, preset.to[1], 23, 59) }
  }
  // A window that wraps the new year may still be running from last year
  const last = window(year - 1)
  if (last.end > now) return last
  const current = window(year)
  return current.end > now ? current : window(year + 1)
}
