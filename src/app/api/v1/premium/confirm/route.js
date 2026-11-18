/**
 * @file api/v1/premium/confirm/route.js
 * @description Adds a plan's time to the recipient's premium once the transfer paying its order
 * checks out onchain. Safe to call again for the same order and transfer: a client that lost the
 * response, or one finishing a purchase on its next visit, gets the same answer.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { PaymentError } from '@/lib/onchainPayment'
import { PremiumError, confirmPremiumOrder, premiumTablesMissing } from '@/lib/premiumShop'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    return NextResponse.json({ success: true, data: await confirmPremiumOrder(pool, body) }, { headers })
  } catch (caught) {
    const error = premiumTablesMissing(caught) ?? caught
    const known = error instanceof PremiumError || error instanceof PaymentError
    if (!known) console.error('[PREMIUM_CONFIRM_ERROR]:', error.message)
    return NextResponse.json(
      { success: false, error: known ? error.message : 'Could not confirm that purchase' },
      { status: known ? error.status : 500, headers },
    )
  }
}
