/**
 * @file api/v1/admin/swap-fee/route.js
 * @description Hup's fee on swaps between ETH and LYX, for the admin, behind the admin pass
 * (lib/adminPassServer.js). GET: the rate and the treasury it is paid to. POST `{ bps }` sets the
 * rate, 0 to turn it off. The treasury is the island's, from the server's env, and not set here.
 */

import { NextResponse } from 'next/server'
import { MAX_SWAP_FEE_BPS, validSwapFeeBps } from '@/config/swap'
import { hasAdminPass } from '@/lib/adminPassServer'
import pool from '@/lib/db'
import { readSwapFee, saveSwapFee } from '@/lib/swapFeeServer'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'private, no-store' }
const ok = (data) => NextResponse.json({ success: true, data }, { headers })
const fail = (error, status) => NextResponse.json({ success: false, error }, { status, headers })

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) return fail('Admin pass required', 401)
    return ok(await readSwapFee(pool))
  } catch (error) {
    console.error('[ADMIN_SWAP_FEE_READ_ERROR]:', error.message)
    return fail('Could not load the swap fee', 500)
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) return fail('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    const bps = validSwapFeeBps(body?.bps)
    if (bps === null) return fail(`The fee must be between 0% and ${MAX_SWAP_FEE_BPS / 100}%`, 400)
    await saveSwapFee(pool, bps)
    return ok(await readSwapFee(pool))
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return fail('The swap fee cannot be saved yet: run the 20261225-swap-fee.sql migration.', 503)
    console.error('[ADMIN_SWAP_FEE_WRITE_ERROR]:', error.message)
    return fail('Could not save the swap fee', 500)
  }
}
