/**
 * @file lib/music/tips.js
 * @description Tips for artists, the server's side. Server-only.
 *
 * A tip is a plain transfer from somebody's wallet or Universal Profile to the one who made the artist, or
 * to the wallet they entered for it. Hup never holds it and takes no cut. The browser reports it, and it is
 * checked onchain (lib/onchainPayment.js), kept once, and told to the maker. Only fresh transfers count, so
 * an old payment between two wallets cannot be passed off as a tip.
 */

import { ethers } from 'ethers'
import { appChains } from '@/config/contracts'
import { isEvmAddress, normalizeAddress, shortAddress } from '@/lib/address'
import { MusicError } from '@/lib/music/error'
import { ownArtistRow, readId } from '@/lib/music/server'
import { blockTime, coinPrice, isTxHash, paymentChain, readPayment } from '@/lib/onchainPayment'
import { readWalletKind } from '@/lib/walletKind'

const MAX_AGE_SECONDS = 60 * 60
const LATEST = 50

const coins = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 })
const now = () => Math.floor(Date.now() / 1000)

const isMissingTable = (error) => {
  if (error?.code !== 'ER_NO_SUCH_TABLE') return false
  console.warn('[MUSIC_TABLES_MISSING]: apply deploy/migrations/20261226-music.sql')
  return true
}

/**
 * Refuses the address of a coin, where every tip would be lost. While no network answers it is let through:
 * it is looked at again before each tip (readTipTarget).
 */
export const requireTipWallet = async (address) => {
  const known = await readWalletKind(address).catch(() => null)
  if (known?.kind === 'token') throw new MusicError('That is the address of a coin, not of a wallet', 422, { wallet: 'That is the address of a coin, not of a wallet.' })
}

const liveArtist = async (db, value) => {
  const id = readId(value)
  const [rows] = id ? await db.execute("SELECT id, name, owner, wallet FROM music_artists WHERE id = ? AND status = 'live'", [id]) : [[]]
  // Not a 404: the browser reads that as "this transfer is not confirmed yet" and asks again
  if (!rows[0]) throw new MusicError('That artist is not there any more', 410)
  return rows[0]
}

/**
 * Where a tip for an artist goes.
 * @returns {Promise<{ to: string, owner: string, kind: 'wallet'|'profile'|'contract', networks: number[] }>}
 */
export async function readTipTarget(db, artistId) {
  const { owner, wallet } = await liveArtist(db, artistId)
  const to = wallet ?? owner
  const { kind, networks } = isEvmAddress(to) ? await readWalletKind(to) : { networks: [] }
  if (!networks.length) throw new MusicError('This artist cannot be tipped yet', 409)
  return { to, owner, kind, networks }
}

const notifyTipped = async (db, artist, { from, chain, hash, paid, amount }) => {
  await db
    .execute(
      `INSERT INTO notifications (recipient_wallet_address, actor_wallet_address, action_type, entity_type, entity_id, network_id, tx_hash, title, message, action_url, data, push_status, email_status)
       VALUES (?, ?, 'artist_tip', 'artist', ?, ?, ?, ?, ?, ?, ?, 'pending', 'skipped')`,
      [
        artist.owner,
        from,
        String(artist.id),
        chain.id,
        hash,
        'A tip for your artist',
        `${shortAddress(from)} tipped your artist “${artist.name}” ${amount}.`,
        `/music/yours?tips=${artist.id}`,
        JSON.stringify({ from, amount: paid.toString(), symbol: chain.nativeCurrency.symbol, decimals: chain.nativeCurrency.decimals, offchain: true }),
      ],
    )
    .catch((error) => console.warn('[ARTIST_TIP_NOTIFY]:', error.message))
}

/**
 * Checks a reported tip onchain and keeps it. Safe to repeat: a transfer is kept, and its receiver told, once.
 * @param {{ networkId: number, hash: string, from: string, to: string, songId?: number }} body
 */
export async function recordTip(db, artistId, body) {
  const from = normalizeAddress(body?.from)
  const to = normalizeAddress(body?.to)
  const hash = String(body?.hash ?? '').toLowerCase()
  if (!isEvmAddress(from) || !isTxHash(hash)) throw new MusicError('A tip needs its transfer and the wallet it came from')
  const chain = paymentChain(body.networkId)

  const artist = await liveArtist(db, artistId)
  // Where tips go may have been changed since the window was opened
  const receivers = [artist.owner, artist.wallet].filter(Boolean)
  if (!receivers.includes(to)) throw new MusicError('That transfer did not go to this artist')
  if (receivers.includes(from)) throw new MusicError('A tip comes from somebody else')

  const { paid, blockNumber, provider } = await readPayment(chain, hash, from, to)
  if (paid <= 0n) throw new MusicError(`That transfer sent no ${chain.nativeCurrency.symbol} from this wallet to this artist`)
  const sentAt = await blockTime(provider, blockNumber)
  if (now() - sentAt > MAX_AGE_SECONDS) throw new MusicError('That transfer is too old to be a tip')

  const amount = Number(ethers.formatUnits(paid, chain.nativeCurrency.decimals))
  // What it was worth when it was given. Without a price the tip is kept all the same
  const usd = await coinPrice(chain)
    .then((price) => Math.round(amount * price * 100) / 100)
    .catch(() => null)

  const songId = readId(body.songId)
  const [songs] = songId ? await db.execute('SELECT id FROM music_songs WHERE id = ? AND artist_id = ?', [songId, artist.id]) : [[]]
  const [{ affectedRows }] = await db.execute(
    `INSERT IGNORE INTO music_tips (network_id, tx_hash, artist_id, song_id, owner, from_address, to_address, amount_wei, usd, sent_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [chain.id, hash, artist.id, songs[0]?.id ?? null, artist.owner, from, to, paid.toString(), usd, sentAt, now()],
  )
  if (affectedRows) await notifyTipped(db, artist, { from, chain, hash, paid, amount: `${coins.format(amount)} ${chain.nativeCurrency.symbol}` })
  return { usd }
}

const shapeTip = (row) => {
  const { nativeCurrency } = appChains.find(({ id }) => id === row.network_id) ?? {}
  return {
    networkId: row.network_id,
    hash: row.tx_hash,
    from: row.from_address,
    amount: ethers.formatUnits(row.amount_wei, nativeCurrency?.decimals ?? 18),
    symbol: nativeCurrency?.symbol ?? '',
    usd: row.usd === null ? null : Number(row.usd),
    sentAt: row.sent_at,
    song: row.song_title ? { id: row.song_id, title: row.song_title } : null,
  }
}

/** The tips one of the wallet's own artists got, the latest first, and what they were worth together. */
export async function readTips(db, owner, artistId) {
  const artist = await ownArtistRow(db, owner, artistId)
  const [[tips], [[sum]]] = await Promise.all([
    db.execute(
      `SELECT t.*, s.title AS song_title FROM music_tips t LEFT JOIN music_songs s ON s.id = t.song_id AND s.status <> 'removed'
       WHERE t.artist_id = ? ORDER BY t.sent_at DESC, t.tx_hash LIMIT ${LATEST}`,
      [artist.id],
    ),
    db.execute('SELECT COUNT(*) AS count, COALESCE(SUM(usd), 0) AS usd FROM music_tips WHERE artist_id = ?', [artist.id]),
  ]).catch((error) => {
    if (!isMissingTable(error)) throw error
    return [[[]], [[{ count: 0, usd: 0 }]]]
  })
  return { tips: tips.map(shapeTip), count: Number(sum.count), usd: Number(sum.usd) }
}
