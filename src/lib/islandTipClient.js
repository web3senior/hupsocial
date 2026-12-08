'use client'

/**
 * @file lib/islandTipClient.js
 * @description Owns an island tip once its transfer is sent. The tip dialog closes on the hash, so
 * the wait for the receipt, the toast that reports it and the report to Hup (which checks the
 * transfer onchain and tells the islander who tipped them) have to outlive it.
 */

import { waitForTransactionReceipt } from 'wagmi/actions'
import { lukso } from 'wagmi/chains'
import { config } from '@/config/wagmi'
import { shortTxError } from '@/lib/utils'
import { toast } from '@/components/NextToast'

const RECEIPT_TIMEOUT_MS = 120_000
// Hup's node can see the block a moment after the wallet's did: it says 404 until then
const RECORD_ATTEMPTS = 4
const RECORD_RETRY_MS = 3000

/** Tells Hup about a confirmed tip, retrying while its node catches up. Best effort: the LYX already moved. */
async function recordTip({ hash, from, to }) {
  for (let attempt = 1; attempt <= RECORD_ATTEMPTS; attempt++) {
    try {
      const response = await fetch('/api/v1/islands/tips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hash, from, to }),
      })
      if (response.ok || response.status !== 404) return
    } catch {
      // A dropped request is retried like a node that hasn't caught up
    }
    if (attempt < RECORD_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, RECORD_RETRY_MS))
  }
}

/**
 * @param {{ hash: string, from: string, to: string, amountLabel: string, onConfirmed?: () => void }} tip
 */
export async function trackIslandTip({ hash, from, to, amountLabel, onConfirmed }) {
  const handle = toast(`Sending ${amountLabel}…`, 'loading')
  const report = (message, type) => {
    if (!handle?.update(message, type)) toast(message, type)
  }

  try {
    const receipt = await waitForTransactionReceipt(config, { chainId: lukso.id, hash, timeout: RECEIPT_TIMEOUT_MS })
    if (receipt.status !== 'success') throw new Error('The tip was rejected onchain')
    report(`Tipped ${amountLabel}`, 'success')
    onConfirmed?.()
  } catch (error) {
    report(shortTxError(error, 'The tip could not be confirmed'), 'error')
    return
  }

  await recordTip({ hash, from, to })
}
