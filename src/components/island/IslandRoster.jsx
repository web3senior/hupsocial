'use client'

/**
 * @file components/island/IslandRoster.jsx
 * @description Who is on Hup Island: the presence count as a button, and the list it opens in a
 * modal (the same shape as the Chat dock's "online now"). Islanders signed in under a wallet are
 * listed by profile, you first, each with Go to stand beside them; visitors walking without a name
 * are summed in one line. On top, how the others see you: walking as a boy or a girl, and the
 * Appear offline switch (hidden, you're left out of the count, yours and everyone's, and marked
 * hidden in your own list).
 */

import { useId, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { NavigationArrowIcon, XIcon } from '@phosphor-icons/react'
import { sameAddress } from '@/lib/address'
import Profile from '@/components/Profile'
import NativeDialog from '@/components/ui/NativeDialog'
import SegmentedControl from '@/components/ui/SegmentedControl'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import styles from './IslandRoster.module.scss'

const compactCount = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 0 })
const FIGURES = [
  { value: 'boy', label: 'Boy' },
  { value: 'girl', label: 'Girl' },
]

/**
 * @param {{ roster: Array<{ id: string, wallet: string|null }>, wallet: string|undefined, gender: 'girl'|'boy', onGender: (gender: 'girl'|'boy') => void, hidden: boolean, onHide: (on: boolean) => void, onGo?: (id: string) => void, className: string, children: React.ReactNode }} props
 * `gender` is the figure you walk as now: the one you chose, or the one your id picked.
 */
export default function IslandRoster({ roster, wallet, gender, onGender, hidden, onHide, onGo, className, children }) {
  const dialogRef = useRef(null)
  const switchId = useId()
  const [isOpen, setIsOpen] = useState(false)
  // Whom the others see: you aren't one of them while hidden
  const count = roster.length + (hidden ? 0 : 1)

  // Wallets once each (one person's several tabs are one walker already), yours on top (no id:
  // there's nowhere to go). A nameless you is only counted while in view
  const { named, unnamed } = useMemo(() => {
    const list = wallet ? [{ wallet, id: null }] : []
    let guests = wallet || hidden ? 0 : 1
    for (const person of roster) {
      if (!person.wallet) guests += 1
      else if (!list.some((known) => sameAddress(known.wallet, person.wallet))) list.push({ wallet: person.wallet, id: person.id })
    }
    return { named: list, unnamed: guests }
  }, [roster, wallet, hidden])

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
          <span className={styles.roster__title}>{count ? `${compactCount.format(count)} on the island` : 'Nobody else here'}</span>
          <button type="button" className={styles.roster__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
            <XIcon size={16} weight="bold" />
          </button>
        </header>
        <div className={styles.roster__look}>
          <span className={styles['roster__offline-title']}>Walk as</span>
          <SegmentedControl options={FIGURES} value={gender} onChange={onGender} label="Walk as" size="sm" />
        </div>
        <div className={clsx(styles.roster__offline, hidden && styles['roster__offline--on'])}>
          <label htmlFor={switchId} className={styles['roster__offline-label']}>
            <span className={styles['roster__offline-title']}>Appear offline</span>
            <span className={styles['roster__offline-hint']}>{hidden ? 'Nobody sees you or hears you. You still see everyone.' : 'Walk unseen. You still see everyone.'}</span>
          </label>
          <ToggleSwitch id={switchId} className={styles.roster__switch} checked={hidden} onChange={(event) => onHide(event.target.checked)} />
        </div>
        {isOpen && (
          <div className={styles.roster__list}>
            {named.map((person) => (
              <div key={person.wallet} className={styles.roster__row}>
                <Profile creator={person.wallet} variant="fullWithoutTime" size={32} hoverCard={false} fingerprint={false} />
                {!person.id ? (
                  <span className={clsx(styles.roster__you, hidden && styles['roster__you--hidden'])}>{hidden ? 'You · hidden' : 'You'}</span>
                ) : (
                  onGo && (
                    <button
                      type="button"
                      className={styles.roster__go}
                      title="Go to them"
                      onClick={() => {
                        onGo(person.id)
                        dialogRef.current?.close()
                      }}
                    >
                      <NavigationArrowIcon size={14} weight="bold" aria-hidden="true" />
                      Go
                    </button>
                  )
                )}
              </div>
            ))}
            {unnamed > 0 && (
              <span className={styles.roster__more}>
                {named.length ? `and ${compactCount.format(unnamed)} ` : `${compactCount.format(unnamed)} `}
                {unnamed === 1 ? 'islander' : 'islanders'} without a name
              </span>
            )}
          </div>
        )}
      </NativeDialog>
    </>
  )
}
