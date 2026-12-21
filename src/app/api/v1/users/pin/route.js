import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isSolanaAddress } from '@/lib/address'
import { verifySolanaBlockSignature } from '@/lib/blockSolanaSignature'
import { ProfilePinError, saveProfilePin } from '@/lib/profilePin'
import { verifyWalletSignature } from '@/lib/walletSignature'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    await saveProfilePin(pool, body, (address, message, signature, options) =>
      isSolanaAddress(address)
        ? verifySolanaBlockSignature(address, message, signature)
        : verifyWalletSignature(address, message, signature, options)
    )
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof ProfilePinError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status })
    }
    console.error('[PROFILE_PIN_ERROR]', error.message)
    return NextResponse.json({ success: false, error: 'Could not update your pinned post' }, { status: 500 })
  }
}
