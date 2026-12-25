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
// The log's last topic and its data hold the money sent and the four-byte selector of the function
// called, one each, and which is which changed between versions. Read as a number a selector is zero
// or at least this, and no coin has this much of itself, so the size tells them apart.
const SMALLEST_SELECTOR = 1n << 224n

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

/**
 * How much of the network's coin `payer` sent to `payee` in a transaction that went through: a
 * plain transfer from a wallet, or a Universal Profile's execute(CALL, payee, value, "") — sent by
 * one of its controllers or by a relayer, so only the profile's own Executed log says who paid. A
 * null `payer` counts a payment to `payee` from anyone.
 * @returns {bigint}
 */
export const paidIn = (tx, receipt, payer, payee) => {
  const fromPayer = (address) => !payer || sameAddress(address, payer)
  const executed = receipt.logs.filter(
    ({ address, topics }) =>
      fromPayer(address) && topics[0] === EXECUTED_TOPIC && topics.length >= 3 && BigInt(topics[1]) === 0n && sameAddress(ethers.dataSlice(topics[2], 12), payee),
  )
  return executed.reduce((sum, log) => sum + executedValue(log), fromPayer(tx.from) && sameAddress(tx.to, payee) ? tx.value : 0n)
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

  return { paid: paidIn(tx, receipt, payer, payee), blockNumber: receipt.blockNumber, provider }
}

/** When a block was produced, in unix seconds. */
export const blockTime = async (provider, blockNumber) => {
  const block = await provider.getBlock(blockNumber)
  if (!block) throw new PaymentError(404, 'That transfer is not confirmed yet, try again in a moment')
  return Number(block.timestamp)
}

// Run inside the same transaction as the purchase. The primary key serializes
// competing confirmations. Each product still handles its own idempotent retry.
export async function claimTreasuryReceipt(connection, networkId, hash, recipient, purpose) {
  if (!sameAddress(recipient, process.env.PATRONS_TREASURY_ADDRESS)) return
  const key = [networkId, hash.toLowerCase()]
  await connection.execute(
    'INSERT INTO treasury_receipts (network_id, tx_hash, purpose) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE purpose = purpose',
    [...key, purpose],
  )
  const [[receipt]] = await connection.execute(
    'SELECT purpose FROM treasury_receipts WHERE network_id = ? AND tx_hash = ? FOR UPDATE',
    key,
  )
  if (receipt.purpose !== purpose) throw new PaymentError(409, 'This transfer already paid for another Hup service.')
}
