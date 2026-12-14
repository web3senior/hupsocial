/**
 * @file api/v1/islands/coin-price/route.js
 * @description A payment network's coin price in US dollars (lib/onchainPayment's coinPrice), so the
 * island's shops can show their dollar prices in the coin the buyer pays with. Only for showing: the
 * amount actually paid is fixed by the quote (lib/islandShop) at the price of that moment.
 */

import { coinPrice, paymentChain } from '@/lib/onchainPayment'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'

// Shared by every shopper for a minute; a price that old is close enough to show
const CACHE_MS = 60000
const cache = new Map()

export async function GET(request) {
  try {
    const chain = paymentChain(new URL(request.url).searchParams.get('chainId'))
    const hit = cache.get(chain.id)
    if (!hit || Date.now() - hit.at > CACHE_MS) cache.set(chain.id, { at: Date.now(), usd: await coinPrice(chain) })
    return ok({ chainId: chain.id, symbol: chain.nativeCurrency.symbol, usd: cache.get(chain.id).usd }, { 'Cache-Control': 'public, max-age=60' })
  } catch (error) {
    return fail(error, 'ISLAND_COIN_PRICE_ERROR', 'Could not read the coin price')
  }
}
