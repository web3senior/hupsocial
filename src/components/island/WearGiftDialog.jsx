'use client'

/**
 * @file components/island/WearGiftDialog.jsx
 * @description Buys a Closet item for someone else: pick who (a name, a Universal Profile, ENS or
 * an address, through the app's one RecipientField), add a line if you like, and pay. The item is
 * theirs, never the buyer's, and they're told who it's from (lib/islandWardrobe's notifyGift).
 * Opened over the look panel, so its close and cancel stop there (a nested NativeDialog's would
 * close the panel too). Mount = open, unmount = close.
 */

import { useEffect, useRef, useState } from 'react'
import { useConfig, useConnection } from 'wagmi'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import DialogHeader from '@/components/ui/DialogHeader'
import RecipientField from '@/components/ui/RecipientField'
import { openConnect } from '@/lib/connectDialog'
import { buyIsland, declined, islandError, shortStep } from '@/lib/islandClient'
import { EMPTY_RECIPIENT, rememberRecipient } from '@/lib/recipientSearch'
import { sameAddress } from '@/lib/address'
import { WARDROBE_SLOTS } from '@/config/islandWardrobe'
import IslandSheet from './IslandSheet'
import useCoinPrice from './useCoinPrice'
import usePayChain from './usePayChain'
import { useWearThumb } from './wearThumbs'
import styles from './WearGiftDialog.module.scss'

// The note's length, as the server keeps it (lib/islandWardrobe's GIFT_NOTE_MAX)
const NOTE_MAX = 140

/**
 * @param {{ item: Object, gender: 'girl'|'boy', onClose: () => void }} props
 * `item` is the config/islandWardrobe.js item being given.
 */
export default function WearGiftDialog({ item, gender, onClose }) {
  const dialogRef = useRef(null)
  const config = useConfig()
  const { address, chain } = useConnection()
  const { chain: payChain } = usePayChain()
  const { format: price } = useCoinPrice()
  const picture = useWearThumb(item, WARDROBE_SLOTS[item.slot], gender)
  const [recipient, setRecipient] = useState(EMPTY_RECIPIENT)
  const [note, setNote] = useState('')
  // The purchase's step while it runs, or null
  const [step, setStep] = useState(null)

  useEffect(() => {
    dialogRef.current?.open()
  }, [])

  const isSelf = Boolean(recipient.address) && sameAddress(address, recipient.address)
  const canSend = Boolean(recipient.address) && !isSelf && !step

  const send = async (event) => {
    event.preventDefault()
    if (!address) return openConnect()
    if (!canSend) return
    setStep('Pricing…')
    try {
      const result = await buyIsland({
        config,
        address,
        walletChainId: chain?.id,
        chainId: payChain.id,
        kind: 'wear',
        items: [item.id],
        gift: { to: recipient.address, note: note.trim() },
        onStep: setStep,
      })
      rememberRecipient(address, recipient)
      toast(result ? `${item.name} sent to ${recipient.input}. Nice one!` : 'Payment sent. Your gift will arrive shortly.', result ? 'success' : 'info')
      dialogRef.current?.close()
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
      setStep(null)
    }
  }

  return (
    <IslandSheet
      ref={dialogRef}
      className={styles.gift}
      aria-label={`Give the ${item.name}`}
      lightDismiss={!step}
      onCancel={(event) => {
        event.stopPropagation()
        if (step) event.preventDefault()
      }}
      onClose={(event) => {
        event.stopPropagation()
        onClose()
      }}
    >
      <DialogHeader title="Send as a gift" onCancel={() => !step && dialogRef.current?.close()} compact />

      <form className={styles.gift__body} onSubmit={send}>
        <div className={styles.gift__item}>
          {picture ? <img className={styles.gift__picture} src={picture} alt="" width={240} height={180} draggable={false} /> : <span className={styles.gift__picture} aria-hidden="true" />}
          <span className={styles.gift__itemText}>
            <strong>{item.name}</strong>
            <span>{price(item.priceUsd)}</span>
          </span>
        </div>

        <RecipientField id="wearGiftRecipient" label="Who it's for" value={recipient} onChange={setRecipient} viewer={address} exclude={address ? [address] : undefined} disabled={Boolean(step)} required />

        <div className={styles.gift__field}>
          <label htmlFor="wearGiftNote">A note (optional)</label>
          <textarea id="wearGiftNote" rows={2} maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Happy island days!" disabled={Boolean(step)} />
        </div>

        <p className={styles.gift__hint}>{isSelf ? 'This is you. Buy it from its card instead.' : "It's theirs to wear from the moment it's paid, and they'll hear it's from you."}</p>

        <button type="submit" className={styles.gift__submit} disabled={address ? !canSend : false}>
          {!address ? (
            'Connect wallet'
          ) : step ? (
            <>
              <Spinner size={14} label={step} />
              <span>{shortStep(step)}</span>
            </>
          ) : (
            `Send gift · ${price(item.priceUsd)}`
          )}
        </button>
      </form>
    </IslandSheet>
  )
}
