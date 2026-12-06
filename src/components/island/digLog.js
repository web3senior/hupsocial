/**
 * @file components/island/digLog.js
 * @description Words for one dig log entry (lib/islandDig's readDigLog): where it was, what it found
 * and what it cost. Shared by the Treasure dialog's History tab and the admin's dig log.
 */

import { FINDS, GOLDEN_PIECES, SHOVELS } from '@/config/islandDig'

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
  if (entry.coins > 0) parts.push({ emoji: '🪙', text: `${entry.coins} coins` })
  else if (entry.coins === null && !parts.length) parts.push({ emoji: '🪙', text: 'Coins' })
  return parts
}
