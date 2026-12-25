/**
 * @file lib/swapIntent.js
 * @description Checks what someone, or a model on their behalf, asked to swap. Shared by Hupi's tool,
 * the voice assistant and the /swap link, so all three accept exactly the same thing: ETH on Ethereum
 * to LYX on LUKSO, or the other way round.
 */

import { otherCoin, swapCoin } from '../config/swap.js'

const AMOUNT = /^\d{1,15}(?:\.\d{1,18})?$/

/** An amount as plain digits, or null when there is none worth filling in. */
const readAmount = (value) => {
  const text = String(value ?? '').trim().replace(/,(?=\d{3}(?:\D|$))/g, '')
  return AMOUNT.test(text) && Number(text) > 0 ? text : null
}

/**
 * @param {{from?: string, to?: string, amount?: string|number}} input One coin is enough: the other follows.
 * @returns {{from: 'ETH'|'LYX', to: 'ETH'|'LYX', amount: string|null}|{error: string}}
 */
export const readSwapIntent = (input) => {
  const known = [input?.from, input?.to].map((symbol) => (symbol ? swapCoin(symbol) : null))
  const unknown = [input?.from, input?.to].find((symbol, index) => symbol && !known[index])
  if (unknown || (!known[0] && !known[1])) {
    return { error: `Hup only swaps ETH on Ethereum and LYX on LUKSO${unknown ? `, not ${JSON.stringify(String(unknown).slice(0, 60))}` : ''}.` }
  }
  const from = known[0] ?? otherCoin(known[1])
  const to = known[1] ?? otherCoin(known[0])
  if (from === to) return { error: 'Those are the same coin.' }
  return { from: from.symbol, to: to.symbol, amount: readAmount(input?.amount) }
}

/** The /swap link that opens with this swap filled in. */
export const swapPath = ({ from, to, amount }) => {
  const params = new URLSearchParams({ from, to })
  if (amount) params.set('amount', amount)
  return `/swap?${params}`
}
