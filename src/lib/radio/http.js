/**
 * @file lib/radio/http.js
 * @description One JSON envelope for every Hup Radio route, so a known refusal reaches the
 * listener as its own sentence and anything else is logged and kept vague. Server-only.
 */

import { NextResponse } from 'next/server'
import { PaymentError } from '@/lib/onchainPayment'
import { RadioError } from '@/lib/radio/server'

const PRIVATE = { 'Cache-Control': 'private, no-store' }

export const radioOk = (data, headers = PRIVATE) => NextResponse.json({ success: true, data }, { headers })

/**
 * @param {unknown} error
 * @param {string} tag Log tag for an unexpected failure.
 * @param {string} fallback What the client reads for an unexpected failure.
 */
export const radioFail = (error, tag, fallback) => {
  const known = error instanceof RadioError || error instanceof PaymentError
  if (!known) console.error(`[${tag}]:`, error?.message ?? error)
  return NextResponse.json(
    { success: false, error: known ? error.message : fallback },
    { status: known ? error.status : 500, headers: PRIVATE },
  )
}

export const readBody = (request) => request.json().catch(() => null)
