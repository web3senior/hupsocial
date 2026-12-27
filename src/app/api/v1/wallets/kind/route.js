/**
 * @file api/v1/wallets/kind/route.js
 * @description GET ?address= says whether an address is an ordinary wallet, a Universal Profile, another
 * smart account or a coin, and on which networks its owner can use what is sent to it (lib/walletKind.js).
 */

import { NextResponse } from 'next/server'
import { isEvmAddress } from '@/lib/address'
import { PaymentError } from '@/lib/onchainPayment'
import { secondsToWait } from '@/lib/requestLimits'
import { readWalletKind } from '@/lib/walletKind'

export const runtime = 'nodejs'

// Each address that is new to Hup is looked up on every network
const CAPS = { perMinute: 30, perDay: 600 }

export async function GET(request) {
  try {
    const address = new URL(request.url).searchParams.get('address')
    if (!isEvmAddress(address)) throw new PaymentError(400, 'Enter a valid address')
    if (secondsToWait(request, 'wallet-kind', CAPS) > 0) throw new PaymentError(429, 'That is a lot of addresses. Wait a little and try again')
    return NextResponse.json({ success: true, data: await readWalletKind(address) }, { headers: { 'Cache-Control': 'private, max-age=300' } })
  } catch (error) {
    const isKnown = error instanceof PaymentError
    if (!isKnown) console.error('[WALLET_KIND]:', error.message)
    return NextResponse.json({ success: false, error: isKnown ? error.message : 'Something went wrong. Try again in a moment' }, { status: isKnown ? error.status : 500, headers: { 'Cache-Control': 'no-store' } })
  }
}
