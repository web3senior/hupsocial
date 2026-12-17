/**
 * @file components/island/digLog.js
 * @description Words for one dig log entry (lib/islandDig's readDigLog): where it was, what it found
 * and what it cost; when it was, and how a dig round reads. Shared by the Treasure dialog's
 * History and Rounds tabs and the admin's dig log.
 */

import { COIN_GLYPH, FINDS, GOLDEN_PIECES, SHOVELS, periodHoursAt } from '@/config/islandDig'

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const roundDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
const localClock = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })

/** "just now", "12 minutes ago", "5 hours ago", then the date and time. */
export const digWhen = (at, now) => {
  const minutes = Math.round((now - at) / 60000)
  if (minutes < 1) return relative.format(0, 'second')
  if (minutes < 60) return relative.format(-minutes, 'minute')
  if (minutes < 24 * 60) return relative.format(-Math.round(minutes / 60), 'hour')
  return shortDate.format(at)
}

/**
 * A dig round as people read it, from its start (ms): `utc` "Sat, Dec 19 · 12:00–24:00 UTC"
 * (the rounds turn on UTC) and `local` the same hours on this browser's clock. Each round runs
 * as long as rounds did then (6 hours before 2026-12-17).
 */
export const roundLabel = (start) => {
  const hour = new Date(start).getUTCHours()
  const hours = periodHoursAt(start)
  const clock = (h) => `${String(h).padStart(2, '0')}:00`
  return {
    utc: `${roundDay.format(start)} · ${clock(hour)}–${clock(hour + hours)} UTC`,
    local: `${localClock.format(start)} – ${localClock.format(start + hours * 3600 * 1000)} your time`,
  }
}

/** Where a dig was: a public X, an island owner's private X, a hidden chest or the jackpot chest. */
export function digPlace(entry) {
  if (entry.kind === 'jackpot') return 'Jackpot chest'
  if (entry.kind === 'chest') return 'Hidden chest'
  if (entry.kind === 'private') return `Pink X on island #${entry.plot}`
  // Spots count from 0 in the database; people count from 1
  return `Gold X #${entry.spot + 1}`
}

/** What a dig cost: a free dig, a bought one, none (chests), or null for rows from before the log. */
export function digPaid(entry) {
  if (entry.kind === 'chest' || entry.kind === 'jackpot') return 'No dig spent'
  if (entry.paidWith === 'free') return 'Free dig'
  if (entry.paidWith === 'bought') return 'Bought dig'
  return null
}

/** The shovel a dig was made with, or null for rows from before the log. */
export const digShovel = (entry) => (entry.level === null ? null : SHOVELS[entry.level] ?? null)

/**
 * What a dig turned up, biggest first: `[{ emoji, text }]`. Rows from before the log know their
 * find but not how many coins, so a coin dig there reads just "Coins".
 */
export function digHaul(entry) {
  const parts = []
  if (entry.kind === 'jackpot') parts.push({ emoji: '🏆', text: 'The LYX jackpot' })
  if (entry.goldenPiece) {
    const piece = GOLDEN_PIECES.find((item) => item.id === entry.goldenPiece)
    parts.push({ emoji: piece?.emoji ?? '🧭', text: piece?.name ?? 'Golden piece' })
  }
  // A diamond shovel digs twice, so the same find can come up two times
  const finds = new Map()
  for (const id of entry.finds) finds.set(id, (finds.get(id) || 0) + 1)
  const rank = { legendary: 0, rare: 1, common: 2 }
  ;[...finds]
    .sort(([a], [b]) => (rank[FINDS[a]?.rarity] ?? 3) - (rank[FINDS[b]?.rarity] ?? 3))
    .forEach(([id, quantity]) => {
      const find = FINDS[id]
      parts.push({ emoji: find?.emoji ?? '❔', text: `${find?.name ?? id}${quantity > 1 ? ` ×${quantity}` : ''}` })
    })
  if (entry.coins > 0) parts.push({ emoji: COIN_GLYPH, text: `${entry.coins} coins` })
  else if (entry.coins === null && !parts.length) parts.push({ emoji: COIN_GLYPH, text: 'Coins' })
  return parts
}
