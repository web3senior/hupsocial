/**
 * @file lib/onchainPayment.js
 * @description Coin payments to a Hup address, checked onchain without a contract. Server-only.
 * Shared by agent top-ups (lib/agentBilling.js) and the decoration shop (lib/decorationShop.js).
 */

import { ethers } from 'ethers'
import { sameAddress } from '@/lib/address'
import { fetchUsdPrices, priceKeyFor } from '@/lib/prices'
import { getServerProvider, withServerProvider } from '@/lib/serverRpc'
import { appChains } from '@/config/contracts'

const NATIVE_TOKEN = '0x0000000000000000000000000000000000000000'
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/

// ERC725X's Executed: a Universal Profile paying from execute() leaves this log, not a plain transfer.
const EXECUTED_TOPIC = ethers.id('Executed(uint256,address,uint256,bytes4)')
// What the log's first topic says was run
const CALL = 0n
const DELEGATE_CALL = 4n
// The log's last topic and its data hold the money sent and the four-byte selector of the function
// called, one each, and which is which changed between versions. Read as a number a selector is zero
// or at least this, and no coin has this much of itself, so the size tells them apart.
const SMALLEST_SELECTOR = 1n << 224n

// A Universal Profile and its Key Manager are small proxies to contracts of LUKSO's, which sit at the same
// addresses on every network. These are versions 0.12.1 and 0.14.0, every one there is so far
// (docs.lukso.tech/contracts/deployed-contracts). A newer one has to be added here before its profiles can pay.
const proxiesTo = (...contracts) => new Set(contracts.map((address) => `0x363d3d373d3d3d363d73${address.slice(2)}5af43d82803e903d91602b57fd5bf3`))
const PROFILE_CODES = proxiesTo('0x52c90985af970d4e0dc26cb5d052505278af32a9', '0x3024d38ea2434ba6635003dc1bdc0dab5882ed4f')
const KEY_MANAGER_CODES = proxiesTo('0xa75684d7d048704a2db851d05ba0c3cbe226264c', '0x2fe3aed98684e7351ad2d408a43ce09a738bf8a4')
const TARGET_CALL = ethers.id('target()').slice(0, 10)

export class PaymentError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export const isTxHash = (value) => TX_HASH_RE.test(String(value))

/** A Hup network whose coin Hup accepts: listed by the app and not a testnet. */
export const paymentChain = (chainId) => {
  const chain = appChains.find((item) => item.id === Number(chainId))
  if (!chain || chain.testnet) throw new PaymentError(400, 'Payments are not accepted on that network')
  return chain
}

/** The network coin's USD price right now. */
export const coinPrice = async (chain) => {
  const priceKey = priceKeyFor(chain.id, NATIVE_TOKEN)
  const usdPrice = priceKey ? (await fetchUsdPrices([priceKey])).get(priceKey) : null
  if (!usdPrice) throw new PaymentError(503, `The ${chain.nativeCurrency.symbol} price is unavailable right now, try again shortly`)
  return usdPrice
}

/** The money in one Executed log. A call that sent none is 0n, whatever function it called. */
const executedValue = (log) =>
  [log.topics[3], log.data && log.data !== '0x' ? ethers.dataSlice(log.data, 0, 32) : null]
    .map((slot) => (slot ? BigInt(slot) : 0n))
    .reduce((sum, slot) => (slot < SMALLEST_SELECTOR ? sum + slot : sum), 0n)

const executedLogs = (receipt) => receipt.logs.filter(({ topics }) => topics[0] === EXECUTED_TOPIC && topics.length >= 3)

/** The logs in which a contract says that it sent something to `payee`. A null `payer` takes anyone's. */
const claimsIn = (receipt, payer, payee) =>
  executedLogs(receipt).filter(
    ({ address, topics }) => (!payer || sameAddress(address, payer)) && BigInt(topics[1]) === CALL && sameAddress(ethers.dataSlice(topics[2], 12), payee),
  )

/**
 * Whether what a contract's Executed logs say in a transaction is true. Anyone can deploy a contract that
 * writes them without sending a coin, so they only count from a genuine Universal Profile, whose code
 * writes one for a call it really makes. And only when:
 *   - the transaction went to that profile, or to its own Key Manager. Then the profile was there before the
 *     transaction, and code that outlives its first transaction never changes: what stands at the address
 *     now is what wrote the log.
 *   - the profile ran no foreign code as its own (a delegate call), which could write any log in its name.
 * @param {object} provider Reads the chain as it is now.
 */
export const isProfilePayment = async (provider, tx, receipt, address) => {
  if (executedLogs(receipt).some((log) => sameAddress(log.address, address) && BigInt(log.topics[1]) === DELEGATE_CALL)) return false
  if (!PROFILE_CODES.has(await provider.getCode(address))) return false
  if (sameAddress(tx.to, address)) return true
  if (!tx.to || !KEY_MANAGER_CODES.has(await provider.getCode(tx.to))) return false
  return sameAddress(ethers.dataSlice(await provider.call({ to: tx.to, data: TARGET_CALL }), 12), address)
}

/**
 * How much of the network's coin `payer` sent to `payee` in a transaction that went through: a
 * plain transfer from a wallet, or a Universal Profile's execute(CALL, payee, value, "") — sent by
 * one of its controllers or by a relayer, so only the profile's own Executed log says who paid. A
 * null `payer` counts a payment to `payee` from anyone.
 * @param {string[]} profiles The contracts whose logs count (isProfilePayment).
 * @returns {bigint}
 */
export const paidIn = (tx, receipt, payer, payee, profiles) => {
  const isPlain = (!payer || sameAddress(tx.from, payer)) && sameAddress(tx.to, payee)
  const honest = claimsIn(receipt, payer, payee).filter((log) => profiles.some((profile) => sameAddress(profile, log.address)))
  return honest.reduce((sum, log) => sum + executedValue(log), isPlain ? tx.value : 0n)
}

/** The contracts that say they sent `payee` something in a transaction, and which of them can be believed. */
const readClaims = async (chain, tx, receipt, payer, payee) => {
  const said = [...new Set(claimsIn(receipt, payer, payee).map(({ address }) => address))]
  if (!said.length) return { said, profiles: [] }
  const isTrue = await withServerProvider(chain.id, (endpoint) => Promise.all(said.map((address) => isProfilePayment(endpoint, tx, receipt, address)))).catch((error) => {
    console.error('[PAYMENT_READ_ERROR]:', chain.id, error.shortMessage || error.message)
    throw new PaymentError(503, `${chain.name} cannot be reached right now, try again shortly`)
  })
  return { said, profiles: said.filter((_, index) => isTrue[index]) }
}

/**
 * Reads one confirmed transaction and what `payer` sent to `payee` in it (see paidIn).
 * @returns {Promise<{paid: bigint, blockNumber: number, provider: object}>} `paid` is 0n when the
 *   transaction paid nothing from payer to payee; the provider is handed back for a follow-up read.
 */
export const readPayment = async (chain, txHash, payer, payee) => {
  if (!isTxHash(txHash)) throw new PaymentError(400, 'Invalid transaction')
  // Asked of each endpoint in turn: a public one can serve balances and still refuse receipts, as
  // Arbitrum's first one does, and the money has already moved by the time this runs
  const [tx, receipt] = await withServerProvider(chain.id, (endpoint) => Promise.all([endpoint.getTransaction(txHash), endpoint.getTransactionReceipt(txHash)])).catch((error) => {
    console.error('[PAYMENT_READ_ERROR]:', chain.id, error.shortMessage || error.message)
    throw new PaymentError(503, `${chain.name} cannot be reached right now, try again shortly`)
  })
  // The endpoint that just answered, which is remembered for the next read
  const provider = await getServerProvider(chain.id)
  if (!tx || !receipt) throw new PaymentError(404, 'That transfer is not confirmed yet, try again in a moment')
  if (receipt.status !== 1) throw new PaymentError(400, 'That transfer failed onchain')

  const { said, profiles } = await readClaims(chain, tx, receipt, payer, payee)
  const paid = paidIn(tx, receipt, payer, payee, profiles)
  if (paid <= 0n && profiles.length < said.length) {
    console.warn('[PAYMENT_NOT_BELIEVED]:', chain.id, txHash, said.join(', '))
    throw new PaymentError(400, 'Hup can only check payments from an ordinary wallet or a Universal Profile, and this one came from another kind of contract')
  }
  return { paid, blockNumber: receipt.blockNumber, provider }
}

/** When a block was produced, in unix seconds. */
export const blockTime = async (provider, blockNumber) => {
  const block = await provider.getBlock(blockNumber)
  if (!block) throw new PaymentError(404, 'That transfer is not confirmed yet, try again in a moment')
  return Number(block.timestamp)
}

// Run inside the same transaction as the purchase. The primary key serializes
// competing confirmations. Each product still handles its own idempotent retry.
//
// Whatever the treasury: most shops share one, and none of them looks into the orders of another,
// so without this a transfer that paid for one thing would pay for one in every shop.
export async function claimTreasuryReceipt(connection, networkId, hash, recipient, purpose) {
  const key = [networkId, hash.toLowerCase()]
  try {
    await connection.execute(
      'INSERT INTO treasury_receipts (network_id, tx_hash, purpose) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE purpose = purpose',
      [...key, purpose],
    )
  } catch (error) {
    // Shops were there before the table was. Only the Patrons treasury was never used without it
    if (error?.code !== 'ER_NO_SUCH_TABLE' || sameAddress(recipient, process.env.PATRONS_TREASURY_ADDRESS)) throw error
    return
  }
  const [[receipt]] = await connection.execute(
    'SELECT purpose FROM treasury_receipts WHERE network_id = ? AND tx_hash = ? FOR UPDATE',
    key,
  )
  if (receipt.purpose !== purpose) throw new PaymentError(409, 'This transfer already paid for another Hup service.')
}
