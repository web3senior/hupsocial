/**
 * @file api/v1/launchpad/trades/route.js
 * @description GET lists recent trades (optionally for one `token`). POST takes { chainId, txHash,
 * token } after a swap confirms and stores the swaps its receipt actually logged.
 */

import { getAddress, isAddress } from 'viem'
import { after } from 'next/server'
import { runRetentionWorker } from '@/lib/launchpad/retentionDelivery'
import { getLaunch, listTrades, saveTrades } from '@/lib/launchpad/launches'
import { VerifyError, verifyTrades } from '@/lib/launchpad/verify'
import { fail, limitFrom, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const token = searchParams.get('token')
    if (token && !isAddress(token)) throw new VerifyError('token must be an address')
    return ok(await listTrades({ token: token ? getAddress(token) : undefined, limit: limitFrom(searchParams, 30) }))
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    if (!body || !isAddress(body.token || '')) throw new VerifyError('Expected { chainId, txHash, token }')
    const launch = await getLaunch(getAddress(body.token))
    if (!launch) throw new VerifyError('Not a Hup coin', 404)
    const trades = await verifyTrades(body, launch)
    await saveTrades(trades)
    if (trades.length) {
      after(async () => {
        await runRetentionWorker({ token: launch.token }).catch((error) => console.error('[launchpad milestone delivery]', error.message))
      })
    }
    return ok({ recorded: trades.length })
  } catch (error) {
    return fail(error)
  }
}
