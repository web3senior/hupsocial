/**
 * @file api/v1/premium/quote/route.js
 * @description Opens an order for a premium plan: what it costs in the chosen network's coin right
 * now, and where to send it. Unsigned, because a quote moves nothing. The transfer that pays it is
 * what proves who bought (see confirm).
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { PaymentError } from '@/lib/onchainPayment'
import { PremiumError, premiumTablesMissing, quotePremium } from '@/lib/premiumShop'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    return NextResponse.json({ success: true, data: await quotePremium(pool, body) }, { headers })
  } catch (caught) {
    const error = premiumTablesMissing(caught) ?? caught
    const known = error instanceof PremiumError || error instanceof PaymentError
    if (!known) console.error('[PREMIUM_QUOTE_ERROR]:', error.message)
    return NextResponse.json(
      { success: false, error: known ? error.message : 'Could not price premium' },
      { status: known ? error.status : 500, headers },
    )
  }
}
