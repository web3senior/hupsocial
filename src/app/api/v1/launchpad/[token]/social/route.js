/**
 * @file api/v1/launchpad/[token]/social/route.js
 * @description GET which of a coin's holders the viewer follows on Hup: a count and up to five of
 * them, for the coin header. Follows come from Hup's own onchain `follows` table, where every
 * address is stored lowercase; holders come from the coin's Transfer replay (lib/launchpad/holders.js).
 */

import { getAddress, isAddress } from 'viem'
import { launchpadDb } from '@/lib/launchpad/schema'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET(request, { params }) {
  try {
    const { token } = await params
    const viewer = new URL(request.url).searchParams.get('viewer')
    if (!isAddress(token)) throw new VerifyError('Not an address')
    if (!viewer || !isAddress(viewer)) return ok({ count: 0, sample: [] })
    // DISTINCT counts a person once even when they hold the coin on several chains
    const [rows] = await launchpadDb.query(
      `SELECT DISTINCT h.holder FROM launchpad_holder_balances h
        JOIN follows f ON f.followed_address = LOWER(h.holder) AND f.follower_address = ? AND f.is_following = 1
       WHERE h.token = ? AND h.balance > 0 ORDER BY h.holder`,
      [viewer.toLowerCase(), getAddress(token)],
    )
    return ok({ count: rows.length, sample: rows.slice(0, 5).map((row) => row.holder) })
  } catch (error) {
    return fail(error)
  }
}
