/**
 * @file api/v1/launchpad/vaults/route.js
 * @description GET lists the launchpad coins with a Hup vault: `kind` is buyback (default) or
 * staking, and `chain` (a LAUNCH_CHAINS key) narrows to vaults on one chain. Read from the chains
 * and cached for a minute (lib/launchpad/vaultDirectory.js).
 */

import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { listVaultCoins, VAULT_KINDS } from '@/lib/launchpad/vaultDirectory'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const kind = searchParams.get('kind') || 'buyback'
    const chain = searchParams.get('chain')
    if (!VAULT_KINDS.includes(kind)) throw new VerifyError(`kind must be one of ${VAULT_KINDS.join(', ')}`)
    if (chain && !LAUNCH_CHAINS[chain]) throw new VerifyError('chain must be a launch chain')
    return ok(await listVaultCoins({ kind, chain: chain || undefined }), { headers: { 'Cache-Control': 'public, max-age=30' } })
  } catch (error) {
    return fail(error)
  }
}
