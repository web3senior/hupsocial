/**
 * @file api/v1/music/orders/confirm/route.js
 * @description Starts a song once the transfer that pays for it checks out: { orderId, txHash }. Unsigned: the
 * transfer proves who paid, and the order knows the song. Safe to repeat.
 */

import { after } from 'next/server'
import { failFrom, make, ok, readBody } from '@/lib/music/http'
import { confirmSong } from '@/lib/music/songShop'

export const runtime = 'nodejs'
// The song is made after the answer, in the same request as far as the server is concerned
export const maxDuration = 660

export async function POST(request) {
  try {
    const { isNew, ...paid } = await confirmSong(await readBody(request))
    if (isNew) after(() => make(paid.songId))
    return ok(paid)
  } catch (error) {
    return failFrom(error, 'ORDER_PAYMENT')
  }
}
