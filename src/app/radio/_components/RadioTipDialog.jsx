'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { parseUnits } from 'viem'
import { useConnection, usePublicClient } from 'wagmi'
import { sendTransaction, switchChain, waitForTransactionReceipt } from 'wagmi/actions'
import { lukso } from 'wagmi/chains'
import { config } from '@/config/wagmi'
import { RADIO_TIP_MESSAGE_MAX, RADIO_TIP_PRESETS_USD } from '@/config/radio'
import { sameAddress } from '@/lib/address'
import { isUniversalProfile } from '@/lib/lsp3'
import { networkColorStyle } from '@/lib/networkColors'
import { freqLabel } from '@/lib/radio/shared'
import { recordRadioTip } from '@/lib/radio/client'
import { shortTxError } from '@/lib/utils'
import { useNativePrice } from '@/hooks/useNativePrice'
import { useRadioStore } from '@/stores/useRadioStore'
import { toast } from '@/components/NextToast'
import { Spinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import DialogHeader from '@/components/ui/DialogHeader'
import NativeDialog from '@/components/ui/NativeDialog'
import RadioChainPicker, { defaultRadioChain, radioPaymentChains } from './RadioChainPicker'
import styles from './RadioDialog.module.scss'

const amountNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })
const usdNumber = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

const LUKSO_CHAIN_ID = lukso.id
const luksoChains = radioPaymentChains.filter((chain) => chain.id === LUKSO_CHAIN_ID)

/**
 * Tips a station owner in any supported network's native coin, straight from the listener's
 * wallet to theirs. A Universal Profile owner exists only on LUKSO (the same address elsewhere is
 * nobody's), so their station takes LYX alone. Once the transfer confirms, the server checks it onchain and adds it to the
 * station's tips list with the listener's note. Mount = open / unmount = close.
 *
 * @param {number} props.freq
 * @param {{owner: string, name: string}} props.station
 * @param {() => void} props.onClose
 */
export default function RadioTipDialog({ freq, station, onClose }) {
  const dialogRef = useRef(null)
  const { address, chain: walletChain } = useConnection()
  const bumpRevision = useRadioStore((state) => state.bumpRevision)
  const [chain, setChain] = useState(() => defaultRadioChain(walletChain?.id))
  const [amount, setAmount] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(null)
  // null while the chain is asked, so nothing can be sent before the network list is settled
  const [ownerIsUP, setOwnerIsUP] = useState(null)
  const luksoClient = usePublicClient({ chainId: LUKSO_CHAIN_ID })

  useEffect(() => {
    let cancelled = false
    isUniversalProfile(luksoClient, station.owner).then((isUP) => {
      if (cancelled) return
      setOwnerIsUP(isUP)
      if (isUP && luksoChains[0]) {
        setChain((current) => (current?.id === LUKSO_CHAIN_ID ? current : luksoChains[0]))
        setAmount((current) => (chain?.id === LUKSO_CHAIN_ID ? current : ''))
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [luksoClient, station.owner])

  const symbol = chain?.nativeCurrency?.symbol || ''
  const decimals = chain?.nativeCurrency?.decimals ?? 18
  const price = useNativePrice(chain?.id)

  const amountUnits = useMemo(() => {
    if (!amount.trim()) return null
    try {
      return parseUnits(amount.trim(), decimals)
    } catch {
      return null
    }
  }, [amount, decimals])

  const isSelf = sameAddress(address, station.owner)
  const chainAllowed = ownerIsUP === false || (ownerIsUP === true && chain?.id === LUKSO_CHAIN_ID)
  const canSubmit = Boolean(chain && chainAllowed && address && !isSelf && amountUnits !== null && amountUnits > 0n && !busy)
  const usdValue = price && Number(amount) > 0 ? usdNumber.format(Number(amount) * price) : null

  useEffect(() => {
    dialogRef.current?.open()
  }, [])

  // A preset is dollars, so it means a different coin amount on each network
  const pickChain = (next) => {
    setChain(next)
    setAmount('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!canSubmit) return

    let hash = null
    try {
      setBusy('Confirm in wallet…')
      if (walletChain?.id !== chain.id) await switchChain(config, { chainId: chain.id })
      hash = await sendTransaction(config, { account: address, to: station.owner, value: amountUnits, chainId: chain.id })

      setBusy('Sending…')
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: chain.id, timeout: 120_000 })
      if (receipt.status !== 'success') throw new Error('The tip was rejected onchain')

      setBusy('Adding to the tips list…')
      await recordRadioTip(freq, { tipper: address, chainId: chain.id, txHash: hash, message })
      toast(`Tipped ${amountNumber.format(Number(amount))} ${symbol}`, 'success')
      bumpRevision()
      dialogRef.current?.close()
    } catch (error) {
      // Once the coin has moved, the tip went through even if the list could not record it
      toast(hash ? `Your tip was sent, but the list could not show it yet: ${error.message}` : shortTxError(error, 'The tip was not sent'), hash ? 'info' : 'error')
      if (hash) dialogRef.current?.close()
      else setBusy(null)
    }
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.dialog}
      style={networkColorStyle(chain)}
      aria-label={`Tip ${freqLabel(freq)} FM`}
      lightDismiss={!busy}
      onClose={(event) => {
        event.stopPropagation()
        onClose?.()
      }}
    >
      <DialogHeader title={`Tip ${freqLabel(freq)} FM`} onCancel={() => dialogRef.current?.close()} compact />

      <form className={styles.dialog__body} onSubmit={handleSubmit}>
        <Profile creator={station.owner} variant="fullWithoutTime" hoverCard={false} />

        <div className={styles.dialog__field}>
          <span className={styles.dialog__label}>Network</span>
          <RadioChainPicker
            chainId={chain?.id}
            onChange={pickChain}
            chains={ownerIsUP ? luksoChains : radioPaymentChains}
            disabled={Boolean(busy) || ownerIsUP === null}
          />
          {ownerIsUP && <span className={styles.dialog__hint}>This station belongs to a Universal Profile, which lives on LUKSO only.</span>}
        </div>

        {price && (
          <div className={styles.dialog__presets} role="group" aria-label="Amount in dollars">
            {RADIO_TIP_PRESETS_USD.map((usd) => {
              const value = String(Number((usd / price).toPrecision(4)))
              return (
                <button
                  key={usd}
                  type="button"
                  className={clsx(styles.dialog__preset, amount === value && styles['dialog__preset--active'])}
                  onClick={() => setAmount(value)}
                  disabled={Boolean(busy)}
                >
                  ${usd}
                </button>
              )
            })}
          </div>
        )}

        <div className={styles.dialog__field}>
          <label className={styles.dialog__label} htmlFor="radioTipAmount">
            Amount in {symbol}
          </label>
          <input
            id="radioTipAmount"
            className={styles.dialog__input}
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.0"
            autoComplete="off"
            spellCheck={false}
            disabled={Boolean(busy)}
          />
          {usdValue && <span className={styles.dialog__hint}>About {usdValue}</span>}
        </div>

        <div className={styles.dialog__field}>
          <label className={styles.dialog__label} htmlFor="radioTipMessage">
            Note (optional, shown in the tips list)
          </label>
          <input
            id="radioTipMessage"
            className={styles.dialog__input}
            type="text"
            value={message}
            maxLength={RADIO_TIP_MESSAGE_MAX}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Love this set!"
            disabled={Boolean(busy)}
          />
        </div>

        {isSelf && <p className={styles.dialog__hint}>This is your own station.</p>}
        {!address && <p className={styles.dialog__hint}>Connect a wallet to tip.</p>}

        <button type="submit" className={styles.dialog__submit} disabled={!canSubmit}>
          {busy ? (
            <>
              <Spinner size={16} label={busy} /> {busy}
            </>
          ) : (
            'Send tip'
          )}
        </button>
      </form>
    </NativeDialog>
  )
}
