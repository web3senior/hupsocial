/**
 * @file lib/islandThemes.js
 * @description Hup Island seasons and holidays, as the admin schedules them. Server-only. Each
 * theme is a name, a window and its settings (config/islandThemes.js); the island shows the one
 * running now (readActiveTheme, sent with the world), and while two overlap the later start wins,
 * so a short holiday can sit inside a long season.
 */

import { LayoutError } from '@/lib/islandLayout'
import { PRESETS, normalizeThemeConfig, normalizeThemeName } from '@/config/islandThemes'

// The longest a theme may run: a season, not a permanent change to the island
const MAX_DAYS = 120

const now = () => Math.floor(Date.now() / 1000)
const missing = (error) => error?.code === 'ER_NO_SUCH_TABLE'

const parseConfig = (text) => {
  try {
    return normalizeThemeConfig(JSON.parse(text))
  } catch {
    return normalizeThemeConfig(null)
  }
}

const themeView = (row) => ({
  id: Number(row.id),
  name: row.name,
  preset: row.preset || null,
  config: parseConfig(row.config),
  startsAt: Number(row.starts_at) * 1000,
  endsAt: Number(row.ends_at) * 1000,
})

/** The theme running now, or null (the island's own look). */
export async function readActiveTheme(db) {
  const at = now()
  try {
    const [[row]] = await db.execute('SELECT * FROM island_themes WHERE starts_at <= ? AND ends_at > ? ORDER BY starts_at DESC, id DESC LIMIT 1', [at, at])
    return row ? themeView(row) : null
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

/** One theme by id, whenever it runs: what the admin's preview link shows. */
export async function readTheme(db, id) {
  const themeId = Number(id)
  if (!Number.isInteger(themeId) || themeId <= 0) throw new LayoutError('There is no such theme', 404)
  const [[row]] = await db.execute('SELECT * FROM island_themes WHERE id = ?', [themeId])
  if (!row) throw new LayoutError('There is no such theme', 404)
  return themeView(row)
}

/** Every theme for the admin, latest start first, each marked running, upcoming or over. */
export async function listThemes(db) {
  const at = Date.now()
  const active = await readActiveTheme(db)
  try {
    const [rows] = await db.execute('SELECT * FROM island_themes ORDER BY starts_at DESC, id DESC')
    return rows.map((row) => {
      const theme = themeView(row)
      return { ...theme, state: theme.id === active?.id ? 'showing' : theme.endsAt <= at ? 'over' : theme.startsAt > at ? 'upcoming' : 'hidden' }
    })
  } catch (error) {
    if (missing(error)) throw new LayoutError('Apply deploy/migrations/20261210-island-themes.sql first', 503)
    throw error
  }
}

/**
 * Creates a theme, or updates one (`id`).
 * @param {Object} body `{ id?, name, preset?, startsAt, endsAt, config }`, times in ms.
 */
export async function saveTheme(db, body) {
  const name = normalizeThemeName(body?.name)
  if (!name) throw new LayoutError('Give the theme a name (2 to 64 characters)')
  const startsAt = Math.floor(Number(body?.startsAt) / 1000)
  const endsAt = Math.floor(Number(body?.endsAt) / 1000)
  if (!Number.isInteger(startsAt) || !Number.isInteger(endsAt) || startsAt <= 0) throw new LayoutError('Choose when it starts and ends')
  if (endsAt <= startsAt) throw new LayoutError('It has to end after it starts')
  if (endsAt - startsAt > MAX_DAYS * 86_400) throw new LayoutError(`A theme runs ${MAX_DAYS} days at most`)
  const preset = Object.hasOwn(PRESETS, body?.preset) ? body.preset : ''
  const config = JSON.stringify(normalizeThemeConfig(body?.config))
  const at = now()
  if (body?.id) {
    const [result] = await db.execute('UPDATE island_themes SET name = ?, preset = ?, config = ?, starts_at = ?, ends_at = ?, updated_at = ? WHERE id = ?', [name, preset, config, startsAt, endsAt, at, Number(body.id)])
    if (!result.affectedRows) throw new LayoutError('There is no such theme', 404)
  } else {
    await db.execute('INSERT INTO island_themes (name, preset, config, starts_at, ends_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [name, preset, config, startsAt, endsAt, at, at])
  }
}

/** Deletes a theme. */
export async function deleteTheme(db, id) {
  const [result] = await db.execute('DELETE FROM island_themes WHERE id = ?', [Number(id)])
  if (!result.affectedRows) throw new LayoutError('There is no such theme', 404)
}
