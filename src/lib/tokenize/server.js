/**
 * @file lib/tokenize/server.js
 * @description The server's half of Tokenize: reading a drop from the engine, checking a ticket
 * code at the door, and booking a redemption from its burn receipt. Server-only.
 *
 * Every fact comes from the chain, never from the browser: which collection and standard a drop
 * is (the engine's own record), who owns the collection, what a wallet holds, what a transaction
 * burned. The database only adds what the chain can't know — that a ticket was used, and whether
 * a redemption has been fulfilled.
 */

import { decodeEventLog, getAddress, isAddress, keccak256, parseAbi, toHex, zeroAddress } from 'viem'
import { CONTRACTS } from '@/config/contracts'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { DROP_RECORD_ABI, DROP_STANDARDS, baseStandardOf } from '@/lib/drops'
import { TICKET_MAX_AGE_MS, collectionAbi, decodeTicketCode, isNumberedBase, ticketMessage, tokenIdArg } from '@/lib/tokenize/collection'
import { tokenizeDb } from '@/lib/tokenize/schema'

const fail = (message, status = 400) => Object.assign(new Error(message), { status })

/** The engine's record of a drop, with a client for its chain. */
export const readDrop = async (chainId, dropId) => {
  const engine = CONTRACTS[`chain${Number(chainId)}`]?.drops
  const client = getServerPublicClient(chainId)
  if (!engine || !client) throw fail('Drops are not available on that network', 404)
  let id
  try {
    id = BigInt(dropId)
  } catch {
    throw fail('Unknown drop', 404)
  }
  const drop = await client.readContract({ address: engine, abi: DROP_RECORD_ABI, functionName: 'getDrop', args: [id] })
  if (!drop?.collection || drop.collection === zeroAddress) throw fail('Unknown drop', 404)
  return { client, id, collection: getAddress(drop.collection), creator: getAddress(drop.creator), standardId: Number(drop.standardId) }
}

/** The collection's current owner (the creator can hand it on), falling back to the drop creator. */
const collectionOwner = async ({ client, collection, standardId, creator }) => {
  try {
    return getAddress(await client.readContract({ address: collection, abi: collectionAbi(standardId), functionName: 'owner' }))
  } catch {
    return creator
  }
}

/** How many of the drop's tokens a wallet holds, or whether it holds one numbered token. */
const holding = async ({ client, collection, standardId }, holder, tokenId) => {
  const abi = collectionAbi(standardId)
  const base = baseStandardOf(standardId)
  if (base === DROP_STANDARDS.ERC721 || base === DROP_STANDARDS.LSP8) {
    const fn = base === DROP_STANDARDS.ERC721 ? 'ownerOf' : 'tokenOwnerOf'
    try {
      const owner = await client.readContract({ address: collection, abi, functionName: fn, args: [tokenIdArg(standardId, tokenId)] })
      return getAddress(owner) === holder ? 1 : 0
    } catch {
      return 0
    }
  }
  const args = base === DROP_STANDARDS.ERC1155 ? [holder, 0n] : [holder]
  return Number(await client.readContract({ address: collection, abi, functionName: 'balanceOf', args }))
}

/**
 * Checks a ticket code scanned at the door and records the check-in.
 * @returns {Promise<{holder: string, tokenId: string, used: number, held: number}>}
 */
export const checkInTicket = async ({ code, organizer }) => {
  const ticket = decodeTicketCode(code)
  if (!ticket || !isAddress(ticket.holder)) throw fail('That is not a Hup ticket code')
  if (!Number.isFinite(ticket.issuedAt) || Date.now() - ticket.issuedAt > TICKET_MAX_AGE_MS || ticket.issuedAt > Date.now() + 60_000) {
    throw fail('This code has expired. Ask the guest to show a fresh one.')
  }

  const drop = await readDrop(ticket.chainId, ticket.dropId)
  const owner = await collectionOwner(drop)
  if (getAddress(organizer) !== owner && getAddress(organizer) !== drop.creator) throw fail('Only the organizer can check tickets in', 403)

  const holder = getAddress(ticket.holder)
  const numbered = isNumberedBase(drop.standardId)
  if (numbered && !/^\d+$/.test(ticket.tokenId)) throw fail('This ticket code names no token')

  // ERC-1271 aware, so a Universal Profile's ticket verifies through its own contract
  const valid = await drop.client.verifyMessage({
    address: holder,
    message: ticketMessage({ chainId: ticket.chainId, dropId: ticket.dropId, holder, tokenId: numbered ? ticket.tokenId : '', issuedAt: ticket.issuedAt }),
    signature: ticket.signature,
  })
  if (!valid) throw fail('The signature on this code does not match the wallet')

  const held = await holding(drop, holder, ticket.tokenId)
  if (held === 0) throw fail('This wallet no longer holds the ticket')

  const tokenKey = numbered ? ticket.tokenId : ''
  const [[{ used }]] = await tokenizeDb.query(
    numbered
      ? 'SELECT COUNT(*) AS used FROM tokenize_checkins WHERE chain_id = ? AND drop_id = ? AND token_key = ?'
      : "SELECT COUNT(*) AS used FROM tokenize_checkins WHERE chain_id = ? AND drop_id = ? AND holder = ? AND token_key = ''",
    numbered ? [ticket.chainId, ticket.dropId, tokenKey] : [ticket.chainId, ticket.dropId, holder],
  )
  // A numbered ticket gets in once; an edition holder gets in once per ticket they hold
  if (Number(used) >= held) throw fail(numbered ? `Ticket #${tokenKey} was already checked in` : `All ${held} of this wallet's tickets were already checked in`, 409)

  await tokenizeDb.query('INSERT INTO tokenize_checkins (chain_id, drop_id, collection, holder, token_key, checked_by) VALUES (?, ?, ?, ?, ?, ?)', [
    ticket.chainId,
    ticket.dropId,
    drop.collection,
    holder,
    tokenKey,
    getAddress(organizer),
  ])
  return { holder, tokenId: tokenKey, used: Number(used) + 1, held }
}

/** Check-ins for a drop, newest first. Organizer only. */
export const listCheckins = async ({ chainId, dropId, organizer }) => {
  const drop = await readDrop(chainId, dropId)
  const owner = await collectionOwner(drop)
  if (getAddress(organizer) !== owner && getAddress(organizer) !== drop.creator) throw fail('Only the organizer can see check-ins', 403)
  const [rows] = await tokenizeDb.query('SELECT holder, token_key, created_at FROM tokenize_checkins WHERE chain_id = ? AND drop_id = ? ORDER BY id DESC LIMIT 500', [chainId, dropId])
  return rows.map((row) => ({ holder: row.holder, tokenId: row.token_key, at: row.created_at }))
}

// Every burn shape the four standards emit
const BURN_EVENTS = parseAbi([
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
  'event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)',
  'event Transfer(address indexed operator, address indexed from, address indexed to, uint256 amount, bool force, bytes data)',
  'event Transfer(address operator, address indexed from, address indexed to, bytes32 indexed tokenId, bool force, bytes data)',
])

// A V2 revocation, matched on the topic alone: ERC721's Revoked(address,uint256 indexed) and the
// edition collections' Revoked(address,uint256) share one signature, so decoding by ABI would pick
// one shape and silently skip the other
const REVOKED_TOPICS = new Set([keccak256(toHex('Revoked(address,uint256)')), keccak256(toHex('Revoked(address,bytes32)'))])

/**
 * Books a redemption: the holder burned tokens of this drop in `txHash`. The burn must come from
 * the holder's own wallet and must not be a revocation by the creator.
 */
export const recordRedemption = async ({ chainId, dropId, txHash, holder }) => {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash))) throw fail('Bad transaction')
  const drop = await readDrop(chainId, dropId)
  const wallet = getAddress(holder)
  const receipt = await drop.client.getTransactionReceipt({ hash: txHash }).catch(() => null)
  if (!receipt) throw fail('Transaction not found yet. Try again in a moment.', 404)
  if (receipt.status !== 'success') throw fail('That transaction failed')

  const burned = []
  for (const log of receipt.logs) {
    if (getAddress(log.address) !== drop.collection) continue
    if (REVOKED_TOPICS.has(log.topics[0])) throw fail('That was a revocation by the creator, not a redemption')
    let event
    try {
      event = decodeEventLog({ abi: BURN_EVENTS, data: log.data, topics: log.topics })
    } catch {
      continue
    }
    const { from, to, operator } = event.args
    if (!from || getAddress(to) !== zeroAddress || getAddress(from) !== wallet) continue
    // Where the standard records who burned (ERC1155, LSP7, LSP8), it must be the holder themself
    if (operator && getAddress(operator) !== wallet) continue
    if ('tokenId' in event.args) burned.push(BigInt(event.args.tokenId).toString())
    else burned.push(`${event.args.value ?? event.args.amount}x`)
  }
  if (!burned.length) throw fail('No token of this drop was burned from your wallet in that transaction')

  const redeemed = burned.join(',').slice(0, 255)
  await tokenizeDb.query(
    'INSERT IGNORE INTO tokenize_redemptions (chain_id, drop_id, collection, holder, tx_hash, redeemed) VALUES (?, ?, ?, ?, ?, ?)',
    [Number(chainId), String(drop.id), drop.collection, wallet, txHash.toLowerCase(), redeemed],
  )
  return { redeemed, creator: await collectionOwner(drop) }
}

/** Redemptions for a drop: all of them for its owner, a holder's own otherwise. */
export const listRedemptions = async ({ chainId, dropId, wallet }) => {
  const drop = await readDrop(chainId, dropId)
  const owner = await collectionOwner(drop)
  const me = getAddress(wallet)
  const isOwner = me === owner || me === drop.creator
  const [rows] = await tokenizeDb.query(
    `SELECT id, holder, tx_hash, redeemed, status, created_at, fulfilled_at FROM tokenize_redemptions
     WHERE chain_id = ? AND drop_id = ?${isOwner ? '' : ' AND holder = ?'} ORDER BY id DESC LIMIT 500`,
    isOwner ? [chainId, String(drop.id)] : [chainId, String(drop.id), me],
  )
  return { isOwner, redemptions: rows.map((row) => ({ id: Number(row.id), holder: row.holder, txHash: row.tx_hash, redeemed: row.redeemed, status: row.status, at: row.created_at, fulfilledAt: row.fulfilled_at })) }
}

/** Marks a redemption fulfilled. Owner only. */
export const fulfillRedemption = async ({ chainId, dropId, id, wallet }) => {
  const drop = await readDrop(chainId, dropId)
  const owner = await collectionOwner(drop)
  const me = getAddress(wallet)
  if (me !== owner && me !== drop.creator) throw fail('Only the creator can mark redemptions done', 403)
  await tokenizeDb.query("UPDATE tokenize_redemptions SET status = 'fulfilled', fulfilled_at = NOW() WHERE id = ? AND chain_id = ? AND drop_id = ?", [Number(id), chainId, String(drop.id)])
}
