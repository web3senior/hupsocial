/**
 * @file app/api/v1/stocks/trades/route.js
 * @description A wallet's stock trade history (lib/stocks/trades.js).
 *
 * GET  ?owner=0x..[&ticker=NVDA]               the wallet's trades, stock-page and basket, newest first
 * GET  ?scope=all[&ticker=NVDA]                everyone's latest stock-page trades (basket trades stay private)
 * POST { chainId, txHash, token?, owner }       records a stock-page trade once its receipt checks out
 *                                               (with no token, the stock that moved is read from the receipt)
 *
 * No sign-in either way: the trades are public onchain, and a POST can only record what the
 * receipt proves the named wallet did.
 */

import { listRecentTrades, listStockTrades, recordStockTrade } from '@/lib/stocks/trades'
import { fail, failFrom, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

export async function GET(request) {
  const params = new URL(request.url).searchParams
  const owner = params.get('owner')
  try {
    if (params.get('scope') === 'all') {
      return ok({ trades: await listRecentTrades({ ticker: params.get('ticker') }) }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (!owner) return fail('Which wallet?', 400)
    return ok({ trades: await listStockTrades(owner, { ticker: params.get('ticker') }) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return failFrom(error, 'trades')
  }
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}))
  try {
    return ok({ trade: await recordStockTrade({ chainId: Number(body.chainId), txHash: body.txHash, token: body.token || null, owner: body.owner }) })
  } catch (error) {
    return failFrom(error, 'trades')
  }
}
