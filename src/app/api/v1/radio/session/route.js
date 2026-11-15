/**
 * @file api/v1/radio/session/route.js
 * @description Turns one wallet signature into a station-management bearer token. Nonce from
 * /api/v1/auth/nonce, message from lib/radio/shared.js, verified for EOAs and Universal Profiles.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { verifyWalletSignature } from '@/lib/walletSignature'
import { radioSessionMessage, RADIO_SIGNATURE_MAX_AGE_MS } from '@/lib/radio/shared'
import { mintRadioToken } from '@/lib/radio/session'

export const runtime = 'nodejs'

const fail = (error, status) => NextResponse.json({ success: false, error }, { status })

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}))
    const address = normalizeAddress(body?.address)
    const { signature, nonce } = body ?? {}
    const issuedAt = Number(body?.issuedAt)

    if (!isEvmAddress(address) || typeof signature !== 'string' || typeof nonce !== 'string' || !Number.isFinite(issuedAt)) {
      return fail('address, nonce, issuedAt and signature are required', 400)
    }
    if (Math.abs(Date.now() - issuedAt) > RADIO_SIGNATURE_MAX_AGE_MS) return fail('This sign-in has expired, try again', 400)

    // Burned before verification so a replay never gets a second look
    const [burn] = await pool.execute('DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [nonce, address])
    if (burn.affectedRows === 0) return fail('Nonce is missing or expired', 400)

    const message = radioSessionMessage({ address, nonce, issuedAt })
    if (!(await verifyWalletSignature(address, message, signature, { chainId: body?.chainId }))) {
      return fail('Signature does not match this wallet', 401)
    }

    return NextResponse.json({ success: true, token: mintRadioToken(address), address })
  } catch (error) {
    console.error('[RADIO_SESSION_ERROR]:', error)
    return fail('Could not sign in to Hup Radio', 500)
  }
}
