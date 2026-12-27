/**
 * @file lib/music/spots.js
 * @description Selling spots in the Featured row of Music (lib/spotShop.js). `music_songs.featured_until`
 * is what was bought. Server-only.
 */

import { sameAddress } from '@/lib/address'
import pool from '@/lib/db'
import { musicTreasury, readId, readSong } from '@/lib/music/server'
import { PaymentError } from '@/lib/onchainPayment'
import { createSpotShop } from '@/lib/spotShop'

const shop = createSpotShop({
  purpose: 'music',
  treasury: musicTreasury,
  things: 'music_songs',
  orders: 'music_feature_orders',
  idColumn: 'song_id',
  find: async ({ songId, buyer }) => {
    const song = readId(songId) && (await readSong(pool, songId))
    if (!song) throw new PaymentError(404, 'Only a song that is published can be featured.')
    if (!sameAddress(song.owner, buyer)) throw new PaymentError(403, 'Only the one who made this song can feature it.')
    return song
  },
})

export const readSpotOffer = shop.readOffer

/** @param {{songId: number, buyer: string, chainId: number}} body */
export const quoteSpot = shop.quote

/** @param {{orderId: string, txHash: string}} body */
export const confirmSpot = async (body) => {
  const { id, featuredUntil } = await shop.confirm(body)
  return { songId: id, featuredUntil }
}
