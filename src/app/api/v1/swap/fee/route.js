/**
 * @file api/v1/swap/fee/route.js
 * @description Hup's fee on swaps between ETH and LYX right now, `{ bps, recipient }`. Public: every swap form
 * builds its transaction with it. The rate is the admin's setting (lib/swapFeeServer.js).
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { readSwapFee } from '@/lib/swapFeeServer'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }

export async function GET() {
  try {
    return NextResponse.json({ success: true, data: await readSwapFee(pool) }, { headers })
  } catch (error) {
    console.error('[SWAP_FEE_READ_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'Could not read the swap fee' }, { status: 500, headers })
  }
}
