/**
 * @file lib/launchpad/delivery.js
 * @description Whether a CCIP transfer has landed. The message id comes from the send's own receipt;
 * its fate comes from Chainlink's CCIP explorer API, which watches every lane's OffRamp for us.
 */

import { launchChainById } from '@/config/launchpadChains'
import { publicClient } from '@/lib/launchpad/market'
import { updateTransfer } from '@/lib/launchpad/launches'

// The OnRamp's CCIPMessageSent(uint64 indexed destChainSelector, address indexed sender, bytes32 indexed messageId, ...)
const MESSAGE_SENT = '0x371bc2ff0a006f4ef863b1d27a065d4e9f938b6d883eb154572b4aea593b32cc'

// The explorer's execution states: 0 untouched, 1 in progress, 2 success, 3 failure
const ATLAS = 'https://ccip.chain.link/api/h/atlas/message'
const SETTLED = { 2: 'delivered', 3: 'failed' }

// A GET settles at most this many in-flight rows, so a long list never fans out
const MAX_CHECKS = 10

/** The CCIP message id a ccipSend receipt carries, or null. */
export function messageIdFrom(receipt) {
  return receipt.logs.find((log) => log.topics[0] === MESSAGE_SENT && log.topics.length === 4)?.topics[3] ?? null
}

/** 'delivered', 'failed', or null while the message is still on its way (or the explorer is down). */
async function deliveryOf(messageId) {
  try {
    const response = await fetch(`${ATLAS}/${messageId}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    if (!response.ok) return null
    const body = await response.json()
    return SETTLED[body?.state] ?? null
  } catch {
    return null
  }
}

/** Fills in message ids and final states for rows still marked sent, persisting what it learns. */
export async function settleTransfers(transfers) {
  const pending = transfers.filter((transfer) => transfer.status === 'sent').slice(0, MAX_CHECKS)
  await Promise.all(
    pending.map(async (transfer) => {
      let { messageId } = transfer
      if (!messageId) {
        const network = launchChainById(transfer.sourceChainId)
        const receipt = network ? await publicClient(network.key).getTransactionReceipt({ hash: transfer.txHash }).catch(() => null) : null
        messageId = receipt ? messageIdFrom(receipt) : null
        if (!messageId) return
      }
      const status = (await deliveryOf(messageId)) ?? 'sent'
      if (messageId === transfer.messageId && status === 'sent') return
      transfer.messageId = messageId
      transfer.status = status
      await updateTransfer(transfer)
    }),
  )
  return transfers
}
