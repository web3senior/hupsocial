/**
 * @file api/v1/admin/premium/route.js
 * @description The admin's controls for offchain Hup Premium.
 *
 * GET is behind the admin pass (lib/adminPassServer.js): the price list, totals, comps and the
 * latest orders. POST applies one action (price, grant, comp, confirm an order) only for a
 * signature from the admin wallet over premiumAdminMessage plus a fresh nonce, burned before
 * anything is written, the way /api/v1/admin/radio does.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { PaymentError } from '@/lib/onchainPayment'
import { premiumAdminMessage } from '@/lib/premium'
import { PremiumError, applyPremiumAdminAction, premiumTablesMissing, readPremiumAdmin } from '@/lib/premiumShop'
import { verifyWalletSignature } from '@/lib/walletSignature'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const headers = { 'Cache-Control': 'private, no-store' }

const fail = (error, status = 400) => NextResponse.json({ success: false, error }, { status, headers })

export async function GET(request) {
  if (!(await hasAdminPass(request))) return fail('Admin pass required', 401)
  try {
    return NextResponse.json({ success: true, data: await readPremiumAdmin(pool) }, { headers })
  } catch (caught) {
    const error = premiumTablesMissing(caught) ?? caught
    if (error instanceof PremiumError) return fail(error.message, error.status)
    console.error('[ADMIN_PREMIUM_READ_ERROR]:', error.message)
    return fail('Could not load Hup Premium', 500)
  }
}

export async function POST(request) {
  if (!ADMIN_WALLET) return fail('Admin is not configured.', 503)

  try {
    const body = await request.json().catch(() => null)
    if (typeof body?.signature !== 'string' || typeof body?.nonce !== 'string') return fail('A signature and nonce are required.')

    const message = premiumAdminMessage(body)
    if (!(await verifyWalletSignature(ADMIN_WALLET, message, body.signature, { chainId: body.chainId }))) return fail('Forbidden', 403)

    const [burn] = await pool.execute('DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [body.nonce, ADMIN_WALLET])
    if (burn.affectedRows === 0) return fail('Invalid or expired nonce', 401)

    return NextResponse.json({ success: true, data: await applyPremiumAdminAction(pool, body, ADMIN_WALLET) }, { headers })
  } catch (caught) {
    const error = premiumTablesMissing(caught) ?? caught
    if (error instanceof PremiumError || error instanceof PaymentError) return fail(error.message, error.status)
    console.error('[ADMIN_PREMIUM_WRITE_ERROR]:', error.message)
    return fail('Could not apply that change.', 500)
  }
}
