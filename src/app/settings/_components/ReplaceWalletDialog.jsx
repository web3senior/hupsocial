'use client'

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { formatUnits } from 'viem'
import DialogSheet from '@/components/ui/DialogSheet'
import { readUnlockedBurner } from '@/lib/burnerStorage'
import { readLegacyBalances } from '@/lib/burnerUpgrade'
import styles from './ReplaceWalletDialog.module.scss'

const coinAmount = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 })
const networkNames = new Intl.ListFormat(undefined, { type: 'conjunction' })

/**
 * For whoever forgot the password of their in-app wallet. A new one can take its place, so this says what
 * becomes of the old one first, and what is still on it. `ref.open(address)` opens it.
 * @param {{ref: object, onConfirm: () => void}} props
 */
const ReplaceWalletDialog = forwardRef(function ReplaceWalletDialog({ onConfirm }, ref) {
  const sheetRef = useRef(null)
  const askedRef = useRef(null)
  const [address, setAddress] = useState(null)
  // Whether this tab has the wallet open, which is as good as knowing the password
  const [isOpenHere, setIsOpenHere] = useState(false)
  const [balances, setBalances] = useState(null)

  useImperativeHandle(ref, () => ({
    open: async (wallet) => {
      askedRef.current = wallet
      setAddress(wallet)
      setIsOpenHere(Boolean(readUnlockedBurner()))
      setBalances(null)
      sheetRef.current?.open()
      const found = await readLegacyBalances(wallet)
      // A slow network may answer once another wallet is being asked about
      if (askedRef.current === wallet) setBalances(found)
    },
  }))

  const close = () => sheetRef.current?.close()

  const confirm = () => {
    close()
    onConfirm()
  }

  const held = balances?.filter(({ balance }) => balance > 0n) ?? []
  const unread = balances?.filter(({ balance }) => balance === null) ?? []

  return (
    <DialogSheet ref={sheetRef} lightDismiss aria-label="Make a new in-app wallet">
      <DialogSheet.Header title="Make a new in-app wallet?" />
      <DialogSheet.Body>
        <p className={styles.replace__text}>
          {isOpenHere
            ? 'This tab still has your in-app wallet open, so its coins can come along. Choose a password you’ll remember, and Hup moves them to a new wallet on every network. The old key is kept as a backup.'
            : 'Only its password opens the in-app wallet you have now, and nobody can reset it, not even Hup. You can leave it behind and make a new one with a password you know.'}
        </p>

        <DialogSheet.Group className={styles.replace__wallet}>
          <code className={styles.replace__address}>{address}</code>
          <div className={styles.replace__status} role="status">
            {!balances && 'Checking what is on it…'}
            {balances && held.length === 0 && 'No coins on it. Tokens are not checked.'}
            {held.length > 0 && (
              <ul className={styles.replace__coins}>
                {held.map(({ chain, balance }) => (
                  <li key={chain.id} className={styles.replace__coin}>
                    <span>{chain.name}</span>
                    <strong>
                      {coinAmount.format(Number(formatUnits(balance, chain.nativeCurrency?.decimals ?? 18)))} {chain.nativeCurrency?.symbol}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
            {unread.length > 0 && ` Could not check ${networkNames.format(unread.map(({ chain }) => chain.name))}.`}
          </div>
        </DialogSheet.Group>

        {!isOpenHere && (
          <p className={styles.replace__text}>
            What is on it stays on it. Its locked key is kept in this browser, so you can still open it if the password comes back to you.
          </p>
        )}
        <p className={styles.replace__text}>Messages and agents keep the password they were made with.</p>

        <div className={styles.replace__actions}>
          <button type="button" className={styles.replace__keep} onClick={close}>
            Keep this one
          </button>
          <button type="button" className={styles.replace__confirm} onClick={confirm}>
            Make a new one
          </button>
        </div>
      </DialogSheet.Body>
    </DialogSheet>
  )
})

export default ReplaceWalletDialog
