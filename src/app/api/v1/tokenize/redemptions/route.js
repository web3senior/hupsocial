/**
 * @file app/api/v1/tokenize/redemptions/route.js
 * @description Burned tokens waiting to be shipped or served.
 *
 * POST  {chainId, dropId, txHash}   a holder books the burn they just made (read from the receipt)
 * GET   ?chainId=&dropId=           the creator sees every redemption; a holder sees their own
 * PATCH {chainId, dropId, id}       the creator marks one fulfilled
 *
 * Shipping details never come here: the holder sends them to the creator in an encrypted DM.
 */

import { fulfillRedemption, listRedemptions, recordRedemption } from '@/lib/tokenize/server'
import { fail, failFrom, ok, walletOf } from '@/lib/stocks/http'

export const runtime = 'nodejs'

export async function POST(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in first', 401)
  const body = await request.json().catch(() => ({}))
  try {
    return ok(await recordRedemption({ chainId: Number(body.chainId), dropId: body.dropId, txHash: body.txHash, holder: wallet }))
  } catch (error) {
    return failFrom(error, 'redeem')
  }
}

export async function GET(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in first', 401)
  const params = new URL(request.url).searchParams
  try {
    return ok(await listRedemptions({ chainId: Number(params.get('chainId')), dropId: params.get('dropId'), wallet }))
  } catch (error) {
    return failFrom(error, 'redemptions')
  }
}

export async function PATCH(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in first', 401)
  const body = await request.json().catch(() => ({}))
  try {
    await fulfillRedemption({ chainId: Number(body.chainId), dropId: body.dropId, id: body.id, wallet })
    return ok({ fulfilled: true })
  } catch (error) {
    return failFrom(error, 'fulfil')
  }
}
