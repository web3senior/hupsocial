/**
 * @file api/v1/islands/_respond.js
 * @description One way for the Hup Island routes to answer: known problems (bad input, a taken plot,
 * an unpaid order, tables not migrated yet) as their own message and status, anything else logged
 * and reported plainly.
 */

import { NextResponse } from 'next/server'
import { IslandError, islandTablesMissing } from '@/lib/islandShop'
import { PaymentError } from '@/lib/onchainPayment'

export const headers = { 'Cache-Control': 'private, no-store' }

export const ok = (data, extraHeaders = headers) => NextResponse.json({ success: true, data }, { headers: extraHeaders })

export function fail(caught, label, fallback) {
  const error = islandTablesMissing(caught) ?? caught
  const known = error instanceof IslandError || error instanceof PaymentError
  if (!known) console.error(`[${label}]:`, error?.message)
  return NextResponse.json({ success: false, error: known ? error.message : fallback }, { status: known ? error.status : 500, headers })
}
