/**
 * @file api/v1/launchpad/transfers/route.js
 * @description CCIP transfers sent from the app. GET by `sender`, `account` (either end), `token` or `tx`; POST { chainId, txHash }
 * once the ccipSend confirms. Each GET settles the rows still in flight against the CCIP explorer.
 */

import { getAddress, isAddress, isHash } from 'viem'
import { settleTransfers } from '@/lib/launchpad/delivery'
import { getLaunch, listTransfers, saveTransfer } from '@/lib/launchpad/launches'
import { VerifyError, verifyTransfer } from '@/lib/launchpad/verify'
import { fail, limitFrom, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const sender = searchParams.get('sender')
    const account = searchParams.get('account')
    const token = searchParams.get('token')
    const tx = searchParams.get('tx')
    if ([sender, account, token].some((value) => value && !isAddress(value))) throw new VerifyError('sender, account and token must be addresses')
    if (tx && !isHash(tx)) throw new VerifyError('tx must be a transaction hash')
    const transfers = await listTransfers({
      sender: sender ? getAddress(sender) : undefined,
      account: account ? getAddress(account) : undefined,
      token: token ? getAddress(token) : undefined,
      txHash: tx ? tx.toLowerCase() : undefined,
      limit: limitFrom(searchParams, 20),
    })
    return ok(await settleTransfers(transfers))
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    if (!body) throw new VerifyError('Expected { chainId, txHash }')
    const transfer = await verifyTransfer(body)
    if (!(await getLaunch(transfer.token))) throw new VerifyError('Not a Hup coin', 404)
    await saveTransfer(transfer)
    return ok(transfer)
  } catch (error) {
    return fail(error)
  }
}
