/**
 * @file api/v1/admin/radio/route.js
 * @description The admin's controls for Hup Radio.
 *
 * GET is behind the admin pass (lib/adminPassServer.js): every station, the latest orders and the
 * totals. POST applies one action (give, extend, take down, revoke, confirm an order) only for a
 * signature from the admin wallet over radioAdminMessage plus a fresh nonce, burned before
 * anything is written, the way /api/v1/admin/decorations does.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { PaymentError } from '@/lib/onchainPayment'
import { radioAdminMessage } from '@/lib/radio/shared'
import { RadioError, applyRadioAdminAction, readRadioAdmin } from '@/lib/radio/server'
import { verifyWalletSignature } from '@/lib/walletSignature'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const headers = { 'Cache-Control': 'private, no-store' }

const fail = (error, status = 400) => NextResponse.json({ success: false, error }, { status, headers })

export async function GET(request) {
  if (!(await hasAdminPass(request))) return fail('Admin pass required', 401)
  try {
    return NextResponse.json({ success: true, data: await readRadioAdmin() }, { headers })
  } catch (error) {
    console.error('[ADMIN_RADIO_READ_ERROR]:', error.message)
    return fail('Could not load Hup Radio', 500)
  }
}

export async function POST(request) {
  if (!ADMIN_WALLET) return fail('Admin is not configured.', 503)

  try {
    const body = await request.json().catch(() => null)
    if (typeof body?.signature !== 'string' || typeof body?.nonce !== 'string') return fail('A signature and nonce are required.')

    const message = radioAdminMessage(body)
    if (!(await verifyWalletSignature(ADMIN_WALLET, message, body.signature, { chainId: body.chainId }))) return fail('Forbidden', 403)

    const [burn] = await pool.execute('DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [body.nonce, ADMIN_WALLET])
    if (burn.affectedRows === 0) return fail('Invalid or expired nonce', 401)

    return NextResponse.json({ success: true, data: await applyRadioAdminAction(body) }, { headers })
  } catch (error) {
    if (error instanceof RadioError || error instanceof PaymentError) return fail(error.message, error.status)
    console.error('[ADMIN_RADIO_WRITE_ERROR]:', error.message)
    return fail('Could not apply that change.', 500)
  }
}
