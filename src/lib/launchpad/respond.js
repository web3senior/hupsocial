/**
 * @file api/v1/_respond.js
 * @description One response shape for every route: { success, data } or { success: false, error }.
 */

import { NextResponse } from 'next/server'
import { VerifyError } from '@/lib/launchpad/verify'

export const ok = (data, init) => NextResponse.json({ success: true, data }, init)

export function fail(error) {
  const status = error instanceof VerifyError ? error.status : 500
  if (status === 500) console.error('[api]', error)
  return NextResponse.json({ success: false, error: status === 500 ? 'Something went wrong' : error.message }, { status })
}

export const limitFrom = (searchParams, fallback, max = 100) => Math.min(Math.max(Number.parseInt(searchParams.get('limit') || fallback, 10) || fallback, 1), max)
