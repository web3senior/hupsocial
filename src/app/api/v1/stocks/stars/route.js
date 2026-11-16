/**
 * @file app/api/v1/stocks/stars/route.js
 * @description The signed-in wallet's starred stocks.
 *
 * GET                          the wallet's starred tickers
 * POST { ticker, starred }     stars (true) or unstars (false) one ticker
 * POST { merge: [tickers] }    adds the stars made in this browser before signing in
 */

import { listStars, mergeStars, setStar } from '@/lib/stocks/stars'
import { fail, failFrom, ok, walletOf } from '@/lib/stocks/http'

export const runtime = 'nodejs'

export async function GET(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in first', 401)
  try {
    return ok({ stars: await listStars(wallet) })
  } catch (error) {
    return failFrom(error, 'stars')
  }
}

export async function POST(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in first', 401)
  const body = await request.json().catch(() => ({}))
  try {
    if (Array.isArray(body.merge)) return ok({ stars: await mergeStars(wallet, body.merge) })
    return ok({ stars: await setStar(wallet, body.ticker, body.starred !== false) })
  } catch (error) {
    return failFrom(error, 'stars')
  }
}
