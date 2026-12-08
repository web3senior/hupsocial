/**
 * @file api/v1/islands/market/route.js
 * @description Hup Island real estate (lib/islandMarket.js). GET `?wallet=0x…`: islands for sale,
 * recent deals, the market contract and its fee, and that wallet's offers made and received.
 * POST: one signed action (list, delist, accept, decline, offer, withdraw), its message from
 * lib/islandMarketMessage.js. Islands can't be given away.
 */

import pool from '@/lib/db'
import { islandMarketAction, readMarket } from '@/lib/islandMarket'
import { verifyWalletSignature } from '@/lib/walletSignature'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    return ok(await readMarket(pool, new URL(request.url).searchParams.get('wallet')))
  } catch (error) {
    return fail(error, 'ISLAND_MARKET_ERROR', 'Could not load island real estate')
  }
}

export async function POST(request) {
  try {
    return ok(await islandMarketAction(pool, await request.json().catch(() => null), verifyWalletSignature))
  } catch (error) {
    return fail(error, 'ISLAND_MARKET_ERROR', 'Could not do that')
  }
}
