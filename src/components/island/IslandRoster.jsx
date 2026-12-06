'use client'

/**
 * @file components/island/IslandRoster.jsx
 * @description Who is on Hup Island: the presence count as a button, and the list it opens in a
 * modal (the same shape as the Chat dock's "online now"). Islanders signed in under a wallet are
 * listed by profile, you first; visitors walking without a name are summed in one line.
 */

import { useMemo, useRef, useState } from 'react'
import { XIcon } from '@phosphor-icons/react'
import { sameAddress } from '@/lib/address'
import Profile from '@/components/Profile'
import NativeDialog from '@/components/ui/NativeDialog'
import styles from './IslandRoster.module.scss'

const compactCount = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 0 })

/**
 * @param {{ roster: Array<{ id: string, wallet: string|null }>, wallet: string|undefined, className: string, children: React.ReactNode }} props
 */
export default function IslandRoster({ roster, wallet, className, children }) {
  const dialogRef = useRef(null)
  const [isOpen, setIsOpen] = useState(false)
  const count = roster.length + 1

  // Wallets once each (one person's several tabs are one walker already), yours on top
  const { wallets, unnamed } = useMemo(() => {
    const list = wallet ? [wallet] : []
    let guests = wallet ? 0 : 1
    for (const person of roster) {
      if (!person.wallet) guests += 1
      else if (!list.some((known) => sameAddress(known, person.wallet))) list.push(person.wallet)
    }
    return { wallets: list, unnamed: guests }
  }, [roster, wallet])

  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={`${count} on the island, show who`}
        aria-haspopup="dialog"
        title="Who is on the island"
        onClick={() => {
          setIsOpen(true)
          dialogRef.current?.open()
        }}
      >
        {children}
      </button>
      <NativeDialog ref={dialogRef} lightDismiss className={styles.roster} aria-label="On the island" onExited={() => setIsOpen(false)}>
        <header className={styles.roster__head}>
          <span className={styles.roster__dot} aria-hidden="true" />
          <span className={styles.roster__title}>{compactCount.format(count)} on the island</span>
          <button type="button" className={styles.roster__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
            <XIcon size={16} weight="bold" />
          </button>
        </header>
        {isOpen && (
          <div className={styles.roster__list}>
            {wallets.map((address) => (
              <div key={address} className={styles.roster__row}>
                <Profile creator={address} variant="fullWithoutTime" size={32} hoverCard={false} fingerprint={false} />
                {sameAddress(address, wallet) && <span className={styles.roster__you}>You</span>}
              </div>
            ))}
            {unnamed > 0 && (
              <span className={styles.roster__more}>
                {wallets.length ? `and ${compactCount.format(unnamed)} ` : `${compactCount.format(unnamed)} `}
                {unnamed === 1 ? 'islander' : 'islanders'} without a name
              </span>
            )}
          </div>
        )}
      </NativeDialog>
    </>
  )
}
