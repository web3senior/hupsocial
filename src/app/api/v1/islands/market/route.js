/**
 * @file api/v1/islands/market/route.js
 * @description Hup Island real estate (lib/islandMarket.js). GET `?wallet=0x…`: islands for sale,
 * recent deals, the market contract and its fee, the offers contract (lib/islandOffers.js), and
 * that wallet's escrowed offers made and received. POST: one signed action (list, delist, gift,
 * accept, decline), its message from lib/islandMarketMessage.js; accept and decline answer with
 * the ticket the owner sends to the offers contract.
 */

import pool from '@/lib/db'
import { islandMarketAction, readMarket } from '@/lib/islandMarket'
import { offerTicket, readOffers } from '@/lib/islandOffers'
import { verifyWalletSignature } from '@/lib/walletSignature'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const [market, offers] = await Promise.all([readMarket(pool), readOffers(pool, new URL(request.url).searchParams.get('wallet'))])
    return ok({ ...market, ...offers })
  } catch (error) {
    return fail(error, 'ISLAND_MARKET_ERROR', 'Could not load island real estate')
  }
}

export async function POST(request) {
  try {
    return ok(await islandMarketAction(pool, await request.json().catch(() => null), verifyWalletSignature, offerTicket))
  } catch (error) {
    return fail(error, 'ISLAND_MARKET_ERROR', 'Could not do that')
  }
}
