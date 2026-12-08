'use client'

/**
 * @file components/island/IslandTipDialog.jsx
 * @description Tips an islander in LYX, straight from your wallet to theirs on LUKSO: dollar
 * presets at the LYX price of the moment, or an amount of your own, and Hup takes no cut. LUKSO
 * only, because a Universal Profile exists only there: the same address on another chain may
 * belong to nobody. Once the transfer is sent, lib/islandTipClient waits for it and has the server
 * check it and tell them who it was from. Opened over the islander or owner card, so its close and
 * cancel stop there (a nested NativeDialog's would close the card too). Mount = open, unmount = close.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useConnection, useSendTransaction, useSwitchChain } from 'wagmi'
import { lukso } from 'wagmi/chains'
import { parseUnits } from 'viem'
import clsx from 'clsx'
import { sameAddress } from '@/lib/address'
import { openConnect } from '@/lib/connectDialog'
import { trackIslandTip } from '@/lib/islandTipClient'
import { shortTxError } from '@/lib/utils'
import { useNativePrice } from '@/hooks/useNativePrice'
import { toast } from '@/components/NextToast'
import Profile from '@/components/Profile'
import DialogHeader from '@/components/ui/DialogHeader'
import NativeDialog from '@/components/ui/NativeDialog'
import styles from './IslandTipDialog.module.scss'

const USD_PRESETS = [1, 2, 5, 10]
const SYMBOL = lukso.nativeCurrency.symbol

const amountNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const usdNumber = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

/**
 * @param {{ recipient: string, onTipped?: () => void, onClose: () => void }} props
 * `onTipped` runs once the tip is confirmed onchain.
 */
export default function IslandTipDialog({ recipient, onTipped, onClose }) {
  const dialogRef = useRef(null)
  const { address, chain: walletChain } = useConnection()
  const { switchChainAsync } = useSwitchChain()
  const { sendTransactionAsync } = useSendTransaction()
  const [amount, setAmount] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const price = useNativePrice(lukso.id)

  const amountUnits = useMemo(() => {
    if (!amount.trim()) return null
    try {
      return parseUnits(amount.trim(), lukso.nativeCurrency.decimals)
    } catch {
      return null
    }
  }, [amount])

  const wrongChain = Boolean(walletChain) && walletChain.id !== lukso.id
  const isSelf = sameAddress(address, recipient)
  const canSubmit = Boolean(address && !isSelf && amountUnits !== null && amountUnits > 0n && !isSubmitting)
  const usdValue = price && Number(amount) > 0 ? usdNumber.format(Number(amount) * price) : null

  useEffect(() => {
    dialogRef.current?.open()
  }, [])

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!address) {
      openConnect()
      return
    }
    if (!canSubmit) return

    setIsSubmitting(true)
    try {
      if (wrongChain) await switchChainAsync({ chainId: lukso.id })
      const hash = await sendTransactionAsync({ to: recipient, value: amountUnits, chainId: lukso.id })
      trackIslandTip({ hash, from: address, to: recipient, amountLabel: `${amountNumber.format(Number(amount))} ${SYMBOL}`, onConfirmed: onTipped })
      dialogRef.current?.close()
    } catch (error) {
      toast(shortTxError(error, 'The tip was not sent'), 'error')
      setIsSubmitting(false)
    }
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.tip}
      aria-label="Tip this islander"
      lightDismiss
      onCancel={(event) => event.stopPropagation()}
      onClose={(event) => {
        event.stopPropagation()
        onClose()
      }}
    >
      <DialogHeader title={`Tip in ${SYMBOL}`} onCancel={() => dialogRef.current?.close()} compact />

      <form className={styles.tip__body} onSubmit={handleSubmit}>
        <Profile creator={recipient} variant="fullWithoutTime" hoverCard={false} fingerprint={false} />

        {price && (
          <div className={styles.tip__presets} role="group" aria-label="Amount in dollars">
            {USD_PRESETS.map((usd) => {
              const value = String(Number((usd / price).toPrecision(4)))
              return (
                <button
                  key={usd}
                  type="button"
                  className={clsx(styles.tip__preset, amount === value && styles['tip__preset--active'])}
                  onClick={() => setAmount(value)}
                  disabled={isSubmitting}
                >
                  {usdNumber.format(usd)}
                </button>
              )
            })}
          </div>
        )}

        <div className={styles.tip__field}>
          <label htmlFor="islandTipAmount">Amount in {SYMBOL}</label>
          <input
            id="islandTipAmount"
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.0"
            autoComplete="off"
            spellCheck={false}
            disabled={isSubmitting}
          />
          {usdValue && <span className={styles.tip__hint}>About {usdValue}</span>}
        </div>

        <p className={styles.tip__hint}>
          Sent on LUKSO, straight to their wallet. Hup takes nothing.
          {wrongChain && ' Your wallet will be asked to switch to LUKSO first.'}
        </p>
        {isSelf && <p className={styles.tip__hint}>This is you.</p>}

        <button type="submit" className={styles.tip__submit} disabled={address ? !canSubmit : false}>
          {!address ? 'Connect wallet' : isSubmitting ? 'Confirm in wallet…' : `Send ${amountUnits ? `${amountNumber.format(Number(amount))} ${SYMBOL}` : 'tip'}`}
        </button>
      </form>
    </NativeDialog>
  )
}
