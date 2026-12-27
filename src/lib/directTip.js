/**
 * @file lib/directTip.js
 * @description Owns a tip that goes straight from one wallet to another, once its transfer is sent. The
 * window it was given in closes on the hash, so the wait for the receipt, the toast that says how it went
 * and the report to Hup have to outlive it. Tips for posts go through a contract (lib/tipTracking.js).
 */

import { waitForTransactionReceipt } from 'wagmi/actions'
import { toast } from '@/components/NextToast'
import { config } from '@/config/wagmi'
import { shortTxError } from '@/lib/utils'

const RECEIPT_TIMEOUT_MS = 120_000
// Hup's node can see the block a moment after the wallet's did: it says 404 until then
const RECORD_ATTEMPTS = 4
const RECORD_RETRY_MS = 3000

/** Tells Hup about a confirmed tip, retrying while its node catches up. Best effort: the money already moved. */
const recordTip = async ({ url, body }, hash) => {
  for (let attempt = 1; attempt <= RECORD_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, hash }) })
      if (response.ok || response.status !== 404) return
    } catch {
      // A dropped request is retried like a node that hasn't caught up
    }
    if (attempt < RECORD_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, RECORD_RETRY_MS))
  }
}

/**
 * @param {Object} tip
 * @param {string} tip.hash
 * @param {number} tip.chainId
 * @param {string} tip.amountLabel "5 LYX"
 * @param {() => void} [tip.onConfirmed]
 * @param {{ url: string, body: object }} [tip.record] Where Hup keeps it, and what it needs besides the hash.
 */
export async function trackDirectTip({ hash, chainId, amountLabel, onConfirmed, record }) {
  const handle = toast(`Sending ${amountLabel}…`, 'loading')
  const report = (message, type) => {
    if (!handle?.update(message, type)) toast(message, type)
  }

  let receipt
  try {
    receipt = await waitForTransactionReceipt(config, { chainId, hash, timeout: RECEIPT_TIMEOUT_MS })
    if (receipt.status !== 'success') throw new Error('The tip was rejected onchain')
    report(`Tipped ${amountLabel}`, 'success')
    onConfirmed?.()
  } catch (error) {
    report(shortTxError(error, 'The tip could not be confirmed'), 'error')
    return
  }

  // One that was sped up in the wallet landed under another hash
  if (record) await recordTip(record, receipt.transactionHash ?? hash)
}
