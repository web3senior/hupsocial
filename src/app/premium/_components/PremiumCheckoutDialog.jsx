'use client'

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { useConfig, useConnection } from 'wagmi'
import { sendTransaction, switchChain, waitForTransactionReceipt } from 'wagmi/actions'
import { GiftIcon, XIcon } from '@phosphor-icons/react'
import { resolveChain } from '@/lib/chains'
import { networkColorStyle } from '@/lib/networkColors'
import { normalizeAddress } from '@/lib/address'
import { coinEstimate, durationLabel, formatCoin, formatUsd, PLAN_LABELS } from '@/lib/premium'
import { toast } from '@/components/NextToast'
import NativeDialog from '@/components/ui/NativeDialog'
import styles from './PremiumCheckoutDialog.module.scss'

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/

/* Paid orders whose confirm has not landed yet, kept so the next visit can finish them. The money
   has already moved by the time one is written, so losing it would lose a purchase. */
const PENDING_KEY = 'hup:premium-orders'
// The server reads the transfer through its own RPC, which can trail the wallet's by a few blocks
const CONFIRM_ATTEMPTS = 6
const CONFIRM_RETRY_MS = 2500

const readPending = () => {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

const writePending = (list) => {
  try {
    if (list.length) localStorage.setItem(PENDING_KEY, JSON.stringify(list))
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    // Private mode: the purchase still confirms now, it just cannot be resumed later
  }
}

const postJson = async (url, body) => {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json().catch(() => ({}))
  return { status: response.status, ok: response.ok && result.success, data: result.data, error: result.error }
}

/**
 * Confirms a paid order, waiting out the server's RPC catching up to the transfer.
 * @returns {Promise<{ok: boolean, retry: boolean, data?: object, error?: string}>} `retry` when the
 *   transfer simply is not visible yet, so the order should be kept for later.
 */
const confirmOrder = async ({ orderId, txHash }) => {
  let last = null
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
    last = await postJson('/api/v1/premium/confirm', { orderId, txHash })
    if (last.ok) return { ok: true, retry: false, data: last.data }
    if (last.status !== 404 && last.status < 500) return { ok: false, retry: false, error: last.error }
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_RETRY_MS))
  }
  return { ok: false, retry: true, error: last?.error }
}

/**
 * Finishes purchases an earlier visit paid for but never saw confirmed.
 * @param {(result: object) => void} onConfirmed Called once per order that confirms now.
 */
export const resumePremiumOrders = async (onConfirmed) => {
  const pending = readPending()
  if (!pending.length) return

  const remaining = []
  for (const order of pending) {
    const result = await confirmOrder(order)
    if (result.ok) onConfirmed?.(result.data)
    else if (result.retry) remaining.push(order)
    else toast(result.error || 'An earlier premium payment could not be confirmed', 'error')
  }
  // Orders added while this ran are kept too
  const handled = new Set(pending.map((order) => order.orderId))
  writePending([...remaining, ...readPending().filter((order) => !handled.has(order.orderId))])
}

/**
 * Confirms and sends a premium purchase. Premium is sold offchain: the server quotes the plan in
 * the chosen network's own coin, the connected wallet sends that amount to the Hup treasury in one
 * ordinary transfer, and the server checks the transfer onchain before adding the time. It moves
 * value, so it is signed by the connected wallet, never a burner session or the relayer.
 *
 * @param {number|null} props.chainId Network the buyer pays on.
 * @param {object|null} props.plan The selected plan from the price list.
 * @param {object} props.prices Native coin USD price by network id, for the estimate.
 * @param {number[]} props.paymentChainIds Every network whose coin pays.
 * @param {string|null} props.giftTo '' opens the dialog in gift mode; null buys for yourself.
 * @param {Function} props.onChainChange Called when the dialog's own network picker moves.
 * @param {Function} props.onSubscribed Called once the purchase confirms, to refresh status.
 */
const PremiumCheckoutDialog = forwardRef(function PremiumCheckoutDialog(
  { chainId, plan, prices, paymentChainIds, giftTo, onChainChange, onSubscribed },
  ref,
) {
  const dialogRef = useRef(null)
  const config = useConfig()
  const { address, chain: walletChain } = useConnection()

  const [recipient, setRecipient] = useState('')
  // null, or the purchase step on screen
  const [step, setStep] = useState(null)
  const isGift = giftTo !== null && giftTo !== undefined

  const chainInfo = resolveChain(chainId)
  const symbol = chainInfo?.nativeCurrency?.symbol ?? ''
  const estimate = plan ? coinEstimate(plan.priceUsd, prices?.[chainId], symbol) : null

  useImperativeHandle(ref, () => ({
    open: () => {
      setRecipient(isGift ? (giftTo ?? '') : '')
      setStep(null)
      dialogRef.current?.open()
    },
    close: () => dialogRef.current?.close(),
  }))

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (step) return

    if (!address) {
      toast('Connect your wallet first', 'error')
      return
    }
    if (!plan || !chainId) {
      toast('Premium isn’t on sale right now', 'error')
      return
    }

    const trimmed = recipient.trim()
    if (isGift && !ADDRESS_PATTERN.test(trimmed)) {
      toast('Enter the wallet address to gift premium to', 'error')
      return
    }

    try {
      setStep('Pricing…')
      const quote = await postJson('/api/v1/premium/quote', {
        buyer: normalizeAddress(address),
        recipient: isGift ? normalizeAddress(trimmed) : undefined,
        planId: plan.planId,
        chainId,
      })
      if (!quote.ok) throw new Error(quote.error || 'Could not price premium')
      const { orderId, to, amountWei, chainId: payChainId } = quote.data

      setStep(`Send ${formatCoin(amountWei, quote.data.symbol, quote.data.decimals)} in your wallet…`)
      if (walletChain?.id !== payChainId) await switchChain(config, { chainId: payChainId })
      const txHash = await sendTransaction(config, { account: address, to, value: BigInt(amountWei), chainId: payChainId })

      // Paid from here on: remember the order before anything else can fail
      const order = { orderId, txHash }
      writePending([...readPending(), order])

      setStep('Confirming the payment…')
      await waitForTransactionReceipt(config, { chainId: payChainId, hash: txHash })
      const result = await confirmOrder(order)
      if (result.retry) {
        dialogRef.current?.close()
        toast('Payment sent. Premium starts as soon as Hup sees it, at the latest on your next visit here.', 'info')
        return
      }
      writePending(readPending().filter((entry) => entry.orderId !== orderId))
      if (!result.ok) throw new Error(result.error || 'Could not confirm that payment')

      dialogRef.current?.close()
      toast(result.data.gifted ? 'Gifted. Their premium is live' : 'Premium is live', 'success')
      onSubscribed?.()
    } catch (error) {
      const declined = /reject|denied|cancel/i.test(`${error?.shortMessage || ''} ${error?.message || ''}`)
      toast(declined ? 'You declined in the wallet' : error.shortMessage || error.message || 'Payment failed', 'error')
    } finally {
      setStep(null)
    }
  }

  const isBusy = Boolean(step)

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.checkout}
      aria-label={isGift ? 'Gift premium' : 'Get premium'}
      style={networkColorStyle(chainInfo)}
      onCancel={(event) => {
        // Esc must not close the dialog out from under a wallet prompt or a payment in flight
        if (isBusy) event.preventDefault()
      }}
    >
      <form className={styles.checkout__body} onSubmit={handleSubmit}>
        <header className={styles.checkout__header}>
          <h3>{isGift ? 'Gift Premium' : 'Get Premium'}</h3>
          <button type="button" onClick={() => dialogRef.current?.close()} aria-label="Close" className={styles.checkout__close} disabled={isBusy}>
            <XIcon size={18} />
          </button>
        </header>

        <dl className={styles.checkout__summary}>
          <div>
            <dt>Plan</dt>
            <dd>
              {plan ? PLAN_LABELS[plan.planId]?.name : '—'}
              {plan && <span className={styles.checkout__muted}> · {durationLabel(plan.duration)}</span>}
            </dd>
          </div>
          <div>
            <dt>Price</dt>
            <dd>
              <strong>{plan ? formatUsd(plan.priceUsd) : '—'}</strong>
              {estimate && <span className={styles.checkout__muted}> · {estimate}</span>}
            </dd>
          </div>
        </dl>

        {paymentChainIds.length > 1 && (
          <label className={styles.checkout__field}>
            <span>Pay on</span>
            <select value={chainId ?? ''} onChange={(event) => onChainChange?.(Number(event.target.value))} disabled={isBusy}>
              {paymentChainIds.map((id) => {
                const chain = resolveChain(id)
                return (
                  <option key={id} value={id}>
                    {chain?.name ?? id} ({chain?.nativeCurrency?.symbol})
                  </option>
                )
              })}
            </select>
          </label>
        )}

        {isGift && (
          <label className={styles.checkout__field}>
            <span>
              <GiftIcon size={13} aria-hidden="true" /> Recipient
            </span>
            <input
              type="text"
              value={recipient}
              onChange={(event) => setRecipient(event.target.value)}
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
              disabled={isBusy}
            />
          </label>
        )}

        <button type="submit" className={styles.checkout__submit} disabled={isBusy || !plan || !chainId}>
          {step ?? (isGift ? `Pay in ${symbol} and gift` : `Pay in ${symbol} and activate`)}
        </button>

        <p className={styles.checkout__note}>
          One transfer of {symbol || 'the network’s coin'} from your connected wallet to Hup, priced in dollars at today’s rate. Hup
          checks it onchain and adds the time as soon as it confirms.
          {walletChain && chainId && walletChain.id !== chainId ? ` Your wallet will be asked to switch to ${chainInfo?.name}.` : ''}
        </p>
      </form>
    </NativeDialog>
  )
})

export default PremiumCheckoutDialog
