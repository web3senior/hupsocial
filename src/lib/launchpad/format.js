/**
 * @file lib/launchpad/format.js
 * @description Display formatting, all through Intl.
 */

import { formatUnits } from 'viem'

export const shortAddress = (address, size = 4) => (address ? `${address.slice(0, 2 + size)}…${address.slice(-size)}` : '')

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 })
const plain = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 2 })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

const SUBSCRIPT = '₀₁₂₃₄₅₆₇₈₉'
// Below this, the zeros after the point are counted rather than written, as DEX screens do
const TINY = 0.0001

/**
 * A tiny number with its zeros counted: 0.0₉516 is 0.000000000516, the subscript being how many
 * zeros follow the point. Null for a number that is not tiny, which formats as usual.
 */
export function formatTiny(value, digits = 4) {
  if (!Number.isFinite(value) || value === 0 || Math.abs(value) >= TINY) return null
  const zeros = Math.floor(-Math.log10(Math.abs(value)))
  const mantissa = String(Math.round(Math.abs(value) * 10 ** (zeros + digits))).replace(/0+$/, '') || '0'
  const count = String(zeros).split('').map((digit) => SUBSCRIPT[digit]).join('')
  return `${value < 0 ? '-' : ''}0.0${count}${mantissa}`
}

export const formatUsd = (value) => value > 0 && value < 0.01 ? '<$0.01' : dollars.format(value)

/** A wei amount as a readable number; tiny prices keep their significant digits. */
export function formatAmount(wei, { decimals = 18, compactAbove = 100_000 } = {}) {
  const value = Number(formatUnits(BigInt(wei ?? 0), decimals))
  if (value === 0) return '0'
  if (Math.abs(value) >= compactAbove) return compact.format(value)
  const tiny = formatTiny(value, 3)
  if (tiny) return tiny
  return plain.format(value)
}

export const formatEth = (wei) => `${formatAmount(wei)} ETH`

/** An amount in a pair's base units with its symbol: ETH, or a stock's shares (config/launchpadStocks.js). */
export const formatPair = (amount, pair) => `${formatAmount(amount, { decimals: pair?.decimals ?? 18 })} ${pair?.symbol ?? 'ETH'}`

/** A price per token in a pair, held at 18 decimals whatever the pair's own (protocol.js priceFromSqrt). */
export const formatPairPrice = (priceX18, pair) => `${formatAmount(priceX18)} ${pair?.symbol ?? 'ETH'}`

export const formatBps = (bps) => percent.format(Number(bps) / 10000)

export const formatCount = (value) => compact.format(Number(value || 0))

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const relativeNarrow = new Intl.RelativeTimeFormat('en', { style: 'narrow' })

const relativeWait = new Intl.RelativeTimeFormat('en', { numeric: 'always' })

/** A short wait ahead, in words: "in 45 seconds", "in 2 minutes". */
export function formatWait(seconds) {
  const left = Math.max(1, Math.ceil(Number(seconds)))
  return left < 60 ? relativeWait.format(left, 'second') : relativeWait.format(Math.ceil(left / 60), 'minute')
}

/** `narrow` gives the card badge's "2mo ago"; the default reads "2 months ago". */
export function timeAgo(date, { narrow = false } = {}) {
  const format = narrow ? relativeNarrow : relative
  const seconds = Math.round((new Date(date).getTime() - Date.now()) / 1000)
  const steps = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [7, 'day'],
    [4.35, 'week'],
    [12, 'month'],
    [Infinity, 'year'],
  ]
  let value = seconds
  for (const [size, unit] of steps) {
    if (Math.abs(value) < size) return format.format(Math.round(value), unit)
    value /= size
  }
  return ''
}
