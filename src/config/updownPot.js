/**
 * @file config/updownPot.js
 * @description The Up or Down monthly pot: a share of every settled round's pot, paid to the most
 * profitable wallets of the month. Shared by the standings API, the page and the admin payout card,
 * so the rules read the same everywhere.
 *
 * The contract takes its fee from the whole pot of each settled round; this share is set aside from
 * that fee (it never changes what bettors are paid). The pot is paid offchain by the admin after the
 * month closes, and each payout is recorded with its transaction.
 */

// Out of every settled round's pot, in basis points: 50 = 0.5%, carved out of the round's fee
export const POT_SHARE_BPS = 50
// Prize split for first, second and third, in percent
export const PRIZE_SPLIT = [50, 30, 20]
// Rounds a wallet must bet in during the month to place
export const MIN_ROUNDS = 5

/** 00:00 UTC on the 1st of the month holding `ms`. */
export const monthStartOf = (ms) => {
  const date = new Date(ms)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
}

/** [start, end) of the month holding `ms`, unix ms: calendar months in UTC. */
export const monthBounds = (ms) => {
  const start = monthStartOf(ms)
  const date = new Date(start)
  return { start, end: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) }
}

/** The month before the one holding `ms`, as its start. */
export const previousMonthStart = (ms) => monthStartOf(monthStartOf(ms) - 1)

/** "2026-11": the month's key. */
export const monthKey = (startMs) => new Date(startMs).toISOString().slice(0, 7)

/** Parses a month key back to its start, or null when it isn't one. */
export const parseMonthKey = (key) => {
  if (typeof key !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return null
  const ms = Date.parse(`${key}-01T00:00:00Z`)
  return Number.isFinite(ms) ? ms : null
}

/** "November 2026" */
export const monthName = (startMs) => new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(startMs)

/** What the admin signs to record one prize as paid. */
export const potPayoutMessage = ({ month, rank, account, amount, txHash, nonce }) =>
  [
    'Record Up or Down monthly pot payout',
    '',
    `Month: ${month}`,
    `Rank: ${rank}`,
    `Winner: ${String(account ?? '').toLowerCase()}`,
    `Amount (wei): ${amount}`,
    `Transaction: ${String(txHash ?? '').toLowerCase()}`,
    `Nonce: ${nonce}`,
  ].join('\n')
