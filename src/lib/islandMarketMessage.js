/**
 * @file lib/islandMarketMessage.js
 * @description The message a wallet signs for each Hup Island market action (lib/islandMarket.js),
 * built the same way in the browser and on the server so the two always agree. Pure.
 *
 *   list      the owner lists an island, or changes its price   { plot, priceWei }
 *   delist    the owner takes it off the market                  { plot }
 *   accept    the owner accepts an offer                         { offer }
 *   decline   the owner declines an offer                        { offer }
 *   offer     a buyer offers a price                             { plot, priceWei }
 *   withdraw  a buyer takes an offer back                        { offer }
 *
 * Islands only change hands by sale, through the market contract and its fee: there is no gift.
 */

import { formatEther } from 'viem'

export const MARKET_ACTIONS = ['list', 'delist', 'accept', 'decline', 'offer', 'withdraw']

const TITLES = {
  list: 'List my island for sale',
  delist: 'Take my island off the market',
  accept: 'Accept an offer on my island',
  decline: 'Decline an offer on my island',
  offer: 'Make an offer on an island',
  withdraw: 'Withdraw my offer',
}

/**
 * The text to sign: what is being done, to which island or offer, at what price, by which wallet
 * and when. Each field appears only for the actions that use it.
 * @param {{ action: string, address: string, signedAt: number, plot?: number, priceWei?: string, offer?: number }} params
 */
export function islandMarketMessage({ action, address, signedAt, plot, priceWei, offer }) {
  const lines = ['Hup Island real estate', TITLES[action] ?? action]
  if (plot !== undefined && plot !== null) lines.push(`Island: #${plot}`)
  if (priceWei !== undefined && priceWei !== null) lines.push(`Price: ${formatEther(BigInt(priceWei))} LYX (${priceWei} wei)`)
  if (offer !== undefined && offer !== null) lines.push(`Offer: ${offer}`)
  lines.push(`Wallet: ${address}`, `Signed at: ${signedAt}`)
  return lines.join('\n')
}
