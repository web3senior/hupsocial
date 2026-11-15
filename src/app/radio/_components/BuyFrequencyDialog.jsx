'use client'

import { useEffect, useRef, useState } from 'react'
import { useConnection } from 'wagmi'
import { sendTransaction, switchChain, waitForTransactionReceipt } from 'wagmi/actions'
import { config } from '@/config/wagmi'
import { RADIO_TERM_SECONDS } from '@/config/radio'
import { normalizeAddress } from '@/lib/address'
import { networkColorStyle } from '@/lib/networkColors'
import { freqLabel } from '@/lib/radio/shared'
import { confirmRadioOrder, forgetPendingOrder, quoteRadioFrequency, readPendingOrders, rememberPendingOrder } from '@/lib/radio/client'
import { shortTxError } from '@/lib/utils'
import { useNativePrice } from '@/hooks/useNativePrice'
import { useRadioStore } from '@/stores/useRadioStore'
import { toast } from '@/components/NextToast'
import { Spinner } from '@/components/Loading'
import DialogHeader from '@/components/ui/DialogHeader'
import NativeDialog from '@/components/ui/NativeDialog'
import RadioChainPicker, { defaultRadioChain } from './RadioChainPicker'
import styles from './RadioDialog.module.scss'

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const coin = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })
const termDays = Math.round(RADIO_TERM_SECONDS / 86_400)

/**
 * Buys a year of a frequency, or renews one the wallet already holds. The price is fixed in
 * dollars and paid in the chosen network's native coin: quote, one transfer to the treasury, then
 * the server checks the transfer onchain. Mount = open / unmount = close.
 *
 * @param {number} props.freq
 * @param {number} props.priceUsd
 * @param {boolean} [props.renewal]
 * @param {() => void} props.onClose
 */
export default function BuyFrequencyDialog({ freq, priceUsd, renewal = false, onClose }) {
  const dialogRef = useRef(null)
  const { address, chain: walletChain } = useConnection()
  const bumpRevision = useRadioStore((state) => state.bumpRevision)
  const [chain, setChain] = useState(() => defaultRadioChain(walletChain?.id))
  const [busy, setBusy] = useState(null)

  const coinUsd = useNativePrice(chain?.id)
  const estimate = coinUsd ? priceUsd / coinUsd : null

  useEffect(() => {
    dialogRef.current?.open()
  }, [])

  const close = () => dialogRef.current?.close()

  const buy = async () => {
    if (busy || !address || !chain) return
    let order = null
    try {
      if (readPendingOrders().some((item) => item.freq === freq)) {
        toast('Finish your saved payment on the radio page first.', 'info')
        close()
        return
      }
      setBusy('Pricing…')
      const quote = await quoteRadioFrequency({ buyer: normalizeAddress(address), freq, chainId: chain.id })

      if (walletChain?.id !== quote.chainId) await switchChain(config, { chainId: quote.chainId })
      const pending = { orderId: quote.orderId, freq, chainName: chain.name }
      if (!rememberPendingOrder(pending)) throw new Error('Enable browser storage to save your payment before continuing.')
      order = pending
      setBusy('Confirm in wallet…')
      const txHash = await sendTransaction(config, { account: address, to: quote.to, value: BigInt(quote.amountWei), chainId: quote.chainId })

      // Paid from here on: remember the order before anything else can fail
      order = { ...pending, txHash }
      rememberPendingOrder(order)

      setBusy('Waiting for the network…')
      await waitForTransactionReceipt(config, { hash: txHash, chainId: quote.chainId, timeout: 120_000 }).catch(() => null)

      setBusy('Confirming…')
      const result = await confirmRadioOrder(order)
      if (result.retry) {
        toast('Payment sent. It will be confirmed the next time you open Hup Radio.', 'info')
      } else if (!result.ok) {
        throw new Error(result.error || 'Could not confirm the purchase')
      } else {
        toast(renewal ? `${freqLabel(freq)} FM renewed for another year` : `${freqLabel(freq)} FM is yours`, 'success')
      }
      bumpRevision()
      close()
    } catch (error) {
      const rejected = error?.code === 4001 || error?.name === 'UserRejectedRequestError' || error?.walk?.((cause) => cause?.code === 4001)
      if (order && !order.txHash && rejected) forgetPendingOrder(order.orderId)
      toast(shortTxError(error, 'Could not complete the payment'), 'error')
      if (order) close()
      setBusy(null)
    }
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.dialog}
      style={networkColorStyle(chain)}
      aria-label={renewal ? `Renew ${freqLabel(freq)} FM` : `Buy ${freqLabel(freq)} FM`}
      lightDismiss={!busy}
      onCancel={(event) => {
        event.stopPropagation()
        if (busy) event.preventDefault()
      }}
      onClose={(event) => {
        event.stopPropagation()
        onClose?.()
      }}
    >
      <DialogHeader title={renewal ? 'Renew frequency' : 'Own a frequency'} onCancel={busy ? undefined : close} compact />

      <div className={styles.dialog__body}>
        <div className={styles.dialog__hero}>
          <span className={styles.dialog__freq}>{freqLabel(freq)}</span>
          <span className={styles.dialog__band}>FM</span>
        </div>

        <p className={styles.dialog__lead}>
          {renewal
            ? `Another ${termDays} days on top of what is left.`
            : `Yours for ${termDays} days. Upload your own audio and everyone who tunes in hears it live; listeners can tip you.`}
        </p>

        <div className={styles.dialog__price}>
          <span>{usd.format(priceUsd)} / year</span>
          {estimate !== null && (
            <span className={styles.dialog__hint}>
              ≈ {coin.format(estimate)} {chain.nativeCurrency.symbol}
            </span>
          )}
        </div>

        <div className={styles.dialog__field}>
          <span className={styles.dialog__label}>Pay with</span>
          <RadioChainPicker chainId={chain?.id} onChange={setChain} disabled={Boolean(busy)} />
          <span className={styles.dialog__hint}>The exact amount is fixed when you press Pay and holds for 15 minutes.</span>
        </div>

        {!address && <p className={styles.dialog__hint}>Connect a wallet to buy.</p>}

        <button type="button" className={styles.dialog__submit} onClick={buy} disabled={!address || Boolean(busy)}>
          {busy ? (
            <>
              <Spinner size={16} label={busy} /> {busy}
            </>
          ) : (
            `Pay ${usd.format(priceUsd)} in ${chain.nativeCurrency.symbol} on ${chain.name}`
          )}
        </button>
      </div>
    </NativeDialog>
  )
}
