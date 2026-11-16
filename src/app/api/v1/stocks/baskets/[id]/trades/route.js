/**
 * @file app/api/v1/stocks/baskets/[id]/trades/route.js
 * @description Books a confirmed swap against a basket after reading its receipt from the chain:
 * one swap ({ txHash, token }, lib/stocks/baskets.js recordTrade) or a one-signature batch of them
 * ({ txHash, legs: [{ token, usd }] }, recordBatch). The owner only.
 */

import { recordBatch, recordTrade } from '@/lib/stocks/baskets'
import { fail, failFrom, ok, ownedBasket } from '@/lib/stocks/http'

export const runtime = 'nodejs'

export async function POST(request, { params }) {
  const { id } = await params
  const { basket, error } = await ownedBasket(request, id)
  if (error) return error
  if (basket.status !== 'active') return fail('Fund the basket first')
  const body = await request.json().catch(() => ({}))
  try {
    if (Array.isArray(body.legs)) return ok({ trades: await recordBatch(basket, { txHash: body.txHash, legs: body.legs }) })
    return ok({ trade: await recordTrade(basket, { txHash: body.txHash, token: body.token }) })
  } catch (caught) {
    return failFrom(caught, 'trade')
  }
}
