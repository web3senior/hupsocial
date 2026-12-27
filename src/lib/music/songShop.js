/**
 * @file lib/music/songShop.js
 * @description Selling songs made with AI, one payment for one song (lib/coinShop.js). Server-only.
 *
 * An order keeps the song it is for, so whoever closes the page after paying still gets it. A paid order
 * pays for one song that is made: when making it fails, startSong() can use the order again.
 */

import { createCoinShop } from '@/lib/coinShop'
import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { musicTreasury, readMusicSettings, requireStart, startSong } from '@/lib/music/server'
import { PaymentError } from '@/lib/onchainPayment'

// What was written for a song that nobody paid for is forgotten after this long
const KEPT_DAYS = 30

const shop = createCoinShop({
  purpose: 'music-song',
  treasury: musicTreasury,
  orders: 'music_song_orders',
  closed: 'Songs can’t be made on this Hup yet.',
})

export const readSongOffer = shop.readOffer

/**
 * Opens the order for a song whose words have been checked.
 * @param {string} wallet Who pays, signed in.
 * @param {number} artistId One of theirs.
 * @param {object} values What checkSong() accepted.
 * @param {{ chainId: number, priceUsd: number }} wish `priceUsd` is the price they were shown.
 */
export const quoteSong = async (wallet, artistId, values, { chainId, priceUsd }) => {
  const price = (await readMusicSettings(pool)).prices[values.model]
  if (price !== priceUsd) throw new PaymentError(409, 'The price of a song has changed. Look at it again, then make your song.')
  await requireStart(pool, wallet, artistId)
  if (Math.random() < 0.02) await pool.execute('UPDATE music_song_orders SET song = NULL WHERE paid_at IS NULL AND created_at < UNIX_TIMESTAMP() - ? AND song IS NOT NULL LIMIT 500', [KEPT_DAYS * 86_400])
  return shop.open({ buyer: wallet, chainId, priceUsd: price, columns: { model: values.model, song: JSON.stringify({ artistId, ...values }) } })
}

/**
 * Checks the payment and starts the song. Safe to repeat.
 * @param {{ orderId: string, txHash: string }} body
 * @returns {Promise<{ songId: number|null, title: string|null, isNew: boolean, problem?: string }>} Without a
 *   `songId` the song is paid, and its maker can start it as soon as `problem` is out of the way.
 */
export const confirmSong = async (body) => {
  const { id, buyer, song_id: songId, song } = await shop.settle(body)
  if (songId || !song) return { songId, title: null, isNew: false }
  const { artistId, ...values } = JSON.parse(song)
  try {
    const started = await startSong(pool, buyer, artistId, values, { orderId: id })
    return { songId: started.id, title: started.title, isNew: true }
  } catch (error) {
    // Another tab may have asked at the same moment, and started it
    const [[{ song_id: startedId }]] = await pool.execute('SELECT song_id FROM music_song_orders WHERE id = ?', [id])
    if (startedId) return { songId: startedId, title: values.title, isNew: false }
    // It is paid whatever happens now, so this is no refusal
    if (!(error instanceof MusicError)) console.error('[MUSIC_PAID_START]:', error?.message ?? error)
    return { songId: null, title: values.title, isNew: false, problem: error instanceof MusicError ? error.message : 'Something went wrong while starting it' }
  }
}
