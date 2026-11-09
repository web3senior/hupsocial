/**
 * @file api/v1/launchpad/tickers/route.js
 * @description GET ?symbol=&token= says whether a coin may list under that ticker on
 * Hup, before its creator signs anything: { available, reason }. The same check refuses the launch
 * record (lib/launchpad/tickers.js).
 */

import { isAddress } from 'viem'
import { tickerConflict } from '@/lib/launchpad/tickers'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const symbol = (searchParams.get('symbol') || '').slice(0, 16)
    const token = searchParams.get('token') || ''
    if (!symbol.trim()) throw new VerifyError('symbol is required')
    if (token && !isAddress(token)) throw new VerifyError('token must be an address')
    const reason = await tickerConflict({ symbol, token })
    return ok({ available: !reason, reason })
  } catch (error) {
    return fail(error)
  }
}
