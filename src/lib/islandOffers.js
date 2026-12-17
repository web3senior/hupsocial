/**
 * @file lib/islandOffers.js
 * @description Escrowed offers on Hup Islands, through the HupIslandOffers contract on LUKSO.
 * Server-only.
 *
 * A buyer's offer holds its full price in the contract until the island's owner accepts it (paid
 * at once, less Hup's fee), the owner declines it, the buyer withdraws it, or it expires, so every
 * offer can be paid. Island ownership lives here, offchain, so the contract can't see who owns an
 * island: to accept or decline, the owner signs a market message (lib/islandMarket.js), and this
 * file hands back a ticket, an EIP-712 note from Hup's signer key (ISLAND_OFFERS_SIGNER_KEY) that
 * lets that wallet, and no other, act on that one offer for a few minutes.
 *
 * Accepting holds the island for as long as its ticket lasts (an island_trades row, the way a
 * listing purchase holds it), so nothing else can sell it meanwhile; and the contract moves each
 * island's epoch on at every accept, so two tickets for one island can never both be paid.
 *
 * The contract is the source of truth; island_offers is a cache of it, keyed by the contract's own
 * offer ids. `syncOffers` reads offers back from the chain, and when one was accepted, moves the
 * island to its buyer (lib/islandMarket.js's transferPlot), at most once. It runs after each of a
 * wallet's transactions and whenever a buyer or an owner opens the market, so an accept whose page
 * closed early still lands.
 *
 * The contract's address is the admin's setting (island_settings 'offers_address').
 */

import { randomBytes } from 'node:crypto'
import { ethers } from 'ethers'
import { isEvmAddress, normalizeAddress, sameAddress } from '@/lib/address'
import { findPlot } from '@/config/islandPlots'
import { LayoutError } from '@/lib/islandLayout'
import { MARKET_CHAIN_ID, lyxUsd, now, openTrade, ownerOf, plotView, transferPlot } from '@/lib/islandMarket'
import { getServerProvider } from '@/lib/serverRpc'

// How long a ticket lets its owner act (the contract allows an hour at most)
const TICKET_SECONDS = 10 * 60
// The island stays held this long past a ticket's deadline, for clocks that disagree
const HOLD_MARGIN_SECONDS = 3 * 60
// How long a wallet's offers read from the chain stay fresh enough for the market's GET
const SYNC_MS = 20_000
const CONTRACT_CACHE_MS = 5 * 60_000
// Most offer ids read from the contract in one call
const CHUNK = 100

const STATUS = ['none', 'open', 'done', 'withdrawn', 'declined', 'closed']
const ACTIONS = { accept: 0, decline: 1 }
const OFFER_TUPLE = '(address buyer, uint16 plot, uint64 expiresAt, uint16 feeBps, uint8 status, uint128 price, address seller, uint64 settledBlock)'
const OFFERS_ABI = [
  `function getOffers(uint256[] offerIds) view returns (${OFFER_TUPLE}[])`,
  'function offersByBuyer(address buyer) view returns (uint256[])',
  'function offersOnPlot(uint256 plot) view returns (uint256[])',
  'function plotEpoch(uint256 plot) view returns (uint256)',
  'function feeBps() view returns (uint16)',
  'function treasury() view returns (address)',
  'function owner() view returns (address)',
  'function signer() view returns (address)',
  'function paused() view returns (bool)',
  'function version() view returns (string)',
]
const ACCEPTED_TOPIC = ethers.id('OfferAccepted(uint256,address,address,uint256,uint256,uint256)')
const TICKET_TYPES = {
  Ticket: [
    { name: 'action', type: 'uint8' },
    { name: 'offerId', type: 'uint256' },
    { name: 'plot', type: 'uint256' },
    { name: 'seller', type: 'address' },
    { name: 'epoch', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
}

// --- Settings ---

/** The key that signs tickets, from ISLAND_OFFERS_SIGNER_KEY; null when it isn't set. */
function ticketSigner() {
  const key = process.env.ISLAND_OFFERS_SIGNER_KEY
  if (!key) return null
  try {
    return new ethers.Wallet(key)
  } catch {
    console.error('[ISLAND_OFFERS]: ISLAND_OFFERS_SIGNER_KEY is not a valid private key')
    return null
  }
}

/** The address the contract must be deployed with as its signer (null without a key). */
export const ticketSignerAddress = () => {
  const signer = ticketSigner()
  return signer ? normalizeAddress(signer.address) : null
}

/** The offers contract the admin set, or null before one is. */
export async function readOffersAddress(db) {
  const [[row]] = await db.execute("SELECT value FROM island_settings WHERE name = 'offers_address'")
  const address = normalizeAddress(row?.value || '')
  return isEvmAddress(address) ? address : null
}

/** Sets the offers contract (an empty address turns offers off). Its signer must be this server's key. */
export async function setOffersAddress(db, address) {
  const raw = String(address ?? '').trim()
  if (!raw) {
    await db.execute("DELETE FROM island_settings WHERE name = 'offers_address'")
    return null
  }
  const contract = normalizeAddress(raw)
  if (!isEvmAddress(contract)) throw new LayoutError('Enter a valid contract address (0x…)')
  const read = await readOffersContract(contract, { fresh: true })
  if (!read) throw new LayoutError('That is not a HupIslandOffers contract on LUKSO (or LUKSO cannot be reached)')
  const signer = ticketSignerAddress()
  if (!signer) throw new LayoutError('Set ISLAND_OFFERS_SIGNER_KEY on the server first', 503)
  if (!sameAddress(read.signer, signer)) throw new LayoutError(`That contract's signer is ${read.signer}, but this server signs as ${signer}`)
  await db.execute("INSERT INTO island_settings (name, value, updated_at) VALUES ('offers_address', ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)", [contract, now()])
  return contract
}

const contractAt = async (address) => {
  const provider = await getServerProvider(MARKET_CHAIN_ID)
  if (!provider) throw new LayoutError('LUKSO cannot be reached right now, try again shortly', 503)
  return { provider, contract: new ethers.Contract(address, OFFERS_ABI, provider) }
}

let contractCache = null

/** The contract's fee, treasury, owner, signer, pause and version (kept a few minutes); null when unreadable. */
export async function readOffersContract(address, { fresh = false } = {}) {
  if (!address) return null
  if (!fresh && contractCache?.address === address && Date.now() - contractCache.at < CONTRACT_CACHE_MS) return contractCache.value
  try {
    const { contract } = await contractAt(address)
    const [feeBps, treasury, owner, signer, paused, version] = await Promise.all([contract.feeBps(), contract.treasury(), contract.owner(), contract.signer(), contract.paused(), contract.version()])
    const value = { feeBps: Number(feeBps), treasury: normalizeAddress(treasury), owner: normalizeAddress(owner), signer: normalizeAddress(signer), paused, version }
    contractCache = { address, at: Date.now(), value }
    return value
  } catch (error) {
    console.warn('[ISLAND_OFFERS]: could not read the offers contract', error?.shortMessage || error?.message)
    return null
  }
}

// --- Keeping the cache ---

/**
 * Reads offers back from the contract into island_offers, and moves the island of any accepted
 * one to its buyer. Returns the rows as they now stand, by offer id.
 */
export async function syncOffers(db, address, offerIds) {
  const ids = [...new Set(offerIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))]
  const rows = new Map()
  if (!ids.length) return rows
  const { contract } = await contractAt(address)
  for (let start = 0; start < ids.length; start += CHUNK) {
    const chunk = ids.slice(start, start + CHUNK)
    const offers = await contract.getOffers(chunk)
    for (const [i, offer] of offers.entries()) {
      const status = STATUS[Number(offer.status)]
      if (status === 'none') continue
      rows.set(chunk[i], await keepOffer(db, address, chunk[i], offer, status))
    }
  }
  return rows
}

/** Upserts one offer read from the chain, and settles it if it was accepted. */
async function keepOffer(db, address, offerId, offer, status) {
  const plotId = Number(offer.plot)
  const buyer = normalizeAddress(offer.buyer)
  const at = now()
  const [[row]] = await db.execute('SELECT * FROM island_offers WHERE contract_address = ? AND chain_offer_id = ?', [address, offerId])
  if (!row) {
    // Who owned it when the offer was first seen, or who took it
    const seller = status === 'done' ? normalizeAddress(offer.seller) : ((await ownerOf(db, plotId)) ?? ethers.ZeroAddress)
    await db.execute(
      `INSERT IGNORE INTO island_offers (chain_offer_id, contract_address, plot_id, buyer_address, seller_address, price_wei, expires_at, fee_bps, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [offerId, address, plotId, buyer, seller, offer.price.toString(), Number(offer.expiresAt), Number(offer.feeBps), status, at, at],
    )
  } else if (row.status !== status) {
    await db.execute('UPDATE island_offers SET status = ?, seller_address = ?, updated_at = ? WHERE id = ?', [status, status === 'done' ? normalizeAddress(offer.seller) : row.seller_address, at, row.id])
  }
  const [[kept]] = await db.execute('SELECT * FROM island_offers WHERE contract_address = ? AND chain_offer_id = ?', [address, offerId])
  if (status === 'done') await settle(db, address, kept, offer)
  return kept
}

/**
 * An accepted offer: the seller has been paid, so the island goes to the buyer, once. The hold its
 * ticket made is marked paid; a sale that already went through (the island is the buyer's and
 * its hold paid) is left alone.
 */
async function settle(db, address, row, offer) {
  const seller = normalizeAddress(offer.seller)
  const [[paid]] = await db.execute('SELECT id FROM island_trades WHERE offer_id = ? AND tx_hash IS NOT NULL LIMIT 1', [row.id])
  if (paid) return

  // The accept's transaction, from its log in the block the contract kept
  const { provider } = await contractAt(address)
  const block = Number(offer.settledBlock)
  const logs = await provider.getLogs({ address, topics: [ACCEPTED_TOPIC, ethers.toBeHex(row.chain_offer_id, 32)], fromBlock: block, toBlock: block })
  const txHash = logs[0]?.transactionHash?.toLowerCase()
  if (!txHash) throw new LayoutError('That offer’s acceptance can’t be read from LUKSO yet, try again shortly', 503)
  const rate = await lyxUsd()
  const priceUsd = rate === null ? null : Math.round(Number(ethers.formatEther(row.price_wei)) * rate * 100) / 100

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [[trade]] = await connection.execute('SELECT * FROM island_trades WHERE offer_id = ? ORDER BY created_at DESC LIMIT 1 FOR UPDATE', [row.id])
    if (trade?.tx_hash) {
      await connection.rollback()
      return
    }
    const owner = await ownerOf(connection, row.plot_id, { lock: true })
    if (owner !== seller) {
      // The hold should make this impossible: the seller was paid, the island isn't theirs to give
      await connection.rollback()
      console.error(`[ISLAND_OFFERS]: offer ${row.chain_offer_id} was accepted by ${seller}, but island #${row.plot_id} is owned by ${owner}; tx ${txHash}`)
      return
    }
    const at = now()
    if (trade) await connection.execute('UPDATE island_trades SET tx_hash = ?, paid_at = ? WHERE id = ?', [txHash, at, trade.id])
    else {
      await connection.execute(
        'INSERT INTO island_trades (id, plot_id, seller_address, buyer_address, price_wei, offer_id, market_address, network_id, created_at, expires_at, tx_hash, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [randomBytes(32).toString('hex'), row.plot_id, seller, row.buyer_address, row.price_wei, row.id, address, MARKET_CHAIN_ID, at, at, txHash, at],
      )
    }
    await transferPlot(connection, { plotId: row.plot_id, from: seller, to: row.buyer_address, kind: 'sale', priceWei: row.price_wei, priceUsd, txHash, offerId: row.id })
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    if (error?.code === 'ER_DUP_ENTRY') return
    throw error
  } finally {
    connection.release()
  }
}

const syncedAt = new Map()

/** Reads back every offer a wallet made and every offer on the islands it owns (at most every SYNC_MS). */
async function syncWallet(db, address, wallet, { fresh = false } = {}) {
  const key = `${address}:${wallet}`
  if (!fresh && Date.now() - (syncedAt.get(key) ?? 0) < SYNC_MS) return
  syncedAt.set(key, Date.now())
  const { contract } = await contractAt(address)
  const [owned] = await db.execute('SELECT plot_id FROM island_plots WHERE owner_address = ?', [wallet])
  const lists = await Promise.all([contract.offersByBuyer(wallet), ...owned.map((row) => contract.offersOnPlot(row.plot_id))])
  const ids = lists.flat().map(Number)
  if (!ids.length) return
  // Offers already over can't change again: only the open ones and the new ones need reading
  const [known] = await db.query("SELECT chain_offer_id FROM island_offers WHERE contract_address = ? AND chain_offer_id IN (?) AND status <> 'open'", [address, ids])
  const over = new Set(known.map((row) => Number(row.chain_offer_id)))
  const [unsettled] = await db.query(
    "SELECT o.chain_offer_id FROM island_offers o WHERE o.contract_address = ? AND o.chain_offer_id IN (?) AND o.status = 'done' AND NOT EXISTS (SELECT 1 FROM island_trades t WHERE t.offer_id = o.id AND t.tx_hash IS NOT NULL)",
    [address, ids],
  )
  for (const row of unsettled) over.delete(Number(row.chain_offer_id))
  await syncOffers(db, address, ids.filter((id) => !over.has(id)))
}

// --- Reads ---

const offerView = (row, at) => ({
  id: Number(row.chain_offer_id),
  ...plotView(row.plot_id),
  buyer: row.buyer_address,
  priceWei: row.price_wei,
  feeBps: row.fee_bps === null ? null : Number(row.fee_bps),
  expiresAt: Number(row.expires_at),
  status: row.status === 'open' && Number(row.expires_at) <= at ? 'expired' : row.status,
  createdAt: Number(row.created_at),
})

/**
 * The offers contract and its fee, and for `wallet`: the offers it has open (expired ones too, to
 * take back) and the open offers on islands it owns, freshly read from the chain.
 */
export async function readOffers(db, wallet) {
  const address = await readOffersAddress(db)
  const contract = await readOffersContract(address)
  const result = {
    offers: address ? { address, chainId: MARKET_CHAIN_ID, feeBps: contract?.feeBps ?? null, paused: contract?.paused ?? false } : null,
  }
  const me = normalizeAddress(wallet || '')
  if (!address || !isEvmAddress(me)) return result
  try {
    await syncWallet(db, address, me)
  } catch (error) {
    // The cache still answers; the next visit tries the chain again
    console.warn('[ISLAND_OFFERS]: could not read offers from LUKSO', error?.shortMessage || error?.message)
  }
  const at = now()
  const [[made], [received]] = await Promise.all([
    db.execute("SELECT * FROM island_offers WHERE contract_address = ? AND buyer_address = ? AND status = 'open' ORDER BY updated_at DESC", [address, me]),
    db.execute(
      `SELECT o.* FROM island_offers o JOIN island_plots p ON p.plot_id = o.plot_id AND p.owner_address = ?
       WHERE o.contract_address = ? AND o.status = 'open' AND o.expires_at > ? AND o.buyer_address <> ? ORDER BY o.price_wei + 0 DESC`,
      [me, address, at, me],
    ),
  ])
  result.mine = { made: made.map((row) => offerView(row, at)), received: received.map((row) => offerView(row, at)) }
  return result
}

// --- Tickets ---

/**
 * The ticket an island's owner sends with acceptOffer or declineOffer (called once their signed
 * market message checks out). Accepting holds the island until the ticket runs out.
 * @param {{ action: 'accept'|'decline', owner: string, offerId: number }} params
 */
export async function offerTicket(db, { action, owner, offerId }) {
  const address = await readOffersAddress(db)
  if (!address) throw new LayoutError('Island offers are not set up yet', 503)
  const signer = ticketSigner()
  if (!signer) throw new LayoutError('Island offers are not set up yet', 503)
  const row = (await syncOffers(db, address, [offerId])).get(Number(offerId))
  if (!row) throw new LayoutError('That offer does not exist', 404)
  if (row.status !== 'open') throw new LayoutError('That offer is already over')
  const at = now()
  if (action === 'accept' && Number(row.expires_at) <= at + 60) throw new LayoutError('That offer has expired')
  if (!findPlot(row.plot_id)) throw new LayoutError('That island does not exist')
  if (sameAddress(row.buyer_address, owner)) throw new LayoutError('That’s your own offer')

  let deadline = at + TICKET_SECONDS
  if (action === 'accept') {
    const connection = await db.getConnection()
    try {
      await connection.beginTransaction()
      if ((await ownerOf(connection, row.plot_id, { lock: true })) !== owner) throw new LayoutError('Only the island’s owner can do that', 403)
      const held = await openTrade(connection, row.plot_id, { lock: true })
      // The owner's own hold for this offer (they backed out in the wallet, say): a new ticket that
      // ends with it, so the hold still outlasts every ticket for it
      const own = held && Number(held.offer_id) === Number(row.id) && held.seller_address === owner
      if (held && !(own && Number(held.expires_at) - HOLD_MARGIN_SECONDS > at + 60)) {
        throw new LayoutError('Someone is buying this island right now; try again once that’s done or lapsed', 409)
      }
      if (own) {
        deadline = Number(held.expires_at) - HOLD_MARGIN_SECONDS
        await connection.commit()
        return signTicket({ signer, address, row, owner, action, deadline })
      }
      await connection.execute(
        'INSERT INTO island_trades (id, plot_id, seller_address, buyer_address, price_wei, offer_id, market_address, network_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [randomBytes(32).toString('hex'), row.plot_id, owner, row.buyer_address, row.price_wei, row.id, address, MARKET_CHAIN_ID, at, deadline + HOLD_MARGIN_SECONDS],
      )
      await connection.commit()
    } catch (error) {
      await connection.rollback().catch(() => {})
      throw error
    } finally {
      connection.release()
    }
  } else if ((await ownerOf(db, row.plot_id)) !== owner) {
    throw new LayoutError('Only the island’s owner can do that', 403)
  }
  return signTicket({ signer, address, row, owner, action, deadline })
}

/** Signs a ticket for the island's epoch as the contract has it now. */
async function signTicket({ signer, address, row, owner, action, deadline }) {
  const { contract } = await contractAt(address)
  const epoch = await contract.plotEpoch(row.plot_id)
  const domain = { name: 'HupIslandOffers', version: '1', chainId: MARKET_CHAIN_ID, verifyingContract: address }
  const ticket = { action: ACTIONS[action], offerId: Number(row.chain_offer_id), plot: row.plot_id, seller: owner, epoch, deadline }
  const signature = await signer.signTypedData(domain, TICKET_TYPES, ticket)
  return { ticket: { action, contract: address, chainId: MARKET_CHAIN_ID, offerId: Number(row.chain_offer_id), plot: row.plot_id, deadline, signature } }
}

/**
 * After a wallet's transaction (an offer made, withdrawn, accepted or declined): reads the offer
 * (`offer`) or every offer of the wallet (`wallet`) back from the chain, and settles any accepted.
 */
export async function refreshOffers(db, body) {
  const address = await readOffersAddress(db)
  if (!address) throw new LayoutError('Island offers are not set up yet', 503)
  const offerId = Number(body?.offer)
  if (Number.isInteger(offerId) && offerId > 0) {
    const row = (await syncOffers(db, address, [offerId])).get(offerId)
    if (!row) throw new LayoutError('That offer does not exist', 404)
    return { offer: offerView(row, now()) }
  }
  const wallet = normalizeAddress(body?.wallet || '')
  if (!isEvmAddress(wallet)) throw new LayoutError('An offer or a wallet is required')
  await syncWallet(db, address, wallet, { fresh: true })
  return { refreshed: true }
}
