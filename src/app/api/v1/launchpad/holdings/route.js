/**
 * @file api/v1/launchpad/holdings/route.js
 * @description The Hup launchpad coins a wallet holds or has traded, per chain, so the Assets tab
 * knows which coins to read onchain. It says where to look, never how much: the tab shows the
 * balance the chain reports. Public, like the balances themselves.
 */

import { getAddress, isAddress } from 'viem'
import { walletCoins } from '@/lib/launchpad/launches'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const address = new URL(request.url).searchParams.get('address') ?? ''
    if (!isAddress(address)) return ok([])
    return ok(await walletCoins(getAddress(address)))
  } catch (error) {
    return fail(error)
  }
}
