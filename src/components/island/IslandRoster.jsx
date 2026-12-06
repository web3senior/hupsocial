'use client'

/**
 * @file components/island/IslandRoster.jsx
 * @description Who is on Hup Island: the presence count as a button, and the list it opens in a
 * modal (the same shape as the Chat dock's "online now"). Islanders signed in under a wallet are
 * listed by profile, you first, each with Go to stand beside them; visitors walking without a name
 * are summed in one line; anyone away (by their say, or with their tab in the background) is
 * marked Away. On top, how the others see you: walking as a boy or a girl, and the I'm away switch.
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
 * @param {{ roster: Array<{ id: string, wallet: string|null, away: boolean }>, wallet: string|undefined, gender: 'girl'|'boy', onGender: (gender: 'girl'|'boy') => void, away: boolean, onAway: (on: boolean) => void, onGo?: (id: string) => void, className: string, children: React.ReactNode }} props
 * `gender` is the figure you walk as now: the one you chose, or the one your id picked. `away` is
 * whether you said you're away.
 */
export default function IslandRoster({ roster, wallet, gender, onGender, away, onAway, onGo, className, children }) {
  const dialogRef = useRef(null)
  const switchId = useId()
  const [isOpen, setIsOpen] = useState(false)
  const count = roster.length + 1
  const awayCount = roster.filter((person) => person.away).length + (away ? 1 : 0)

  // Wallets once each (one person's several tabs are one walker already), yours on top (no id:
  // there's nowhere to go)
  const { named, unnamed } = useMemo(() => {
    const list = wallet ? [{ wallet, id: null, away }] : []
    let guests = wallet ? 0 : 1
    for (const person of roster) {
      if (!person.wallet) guests += 1
      else if (!list.some((known) => sameAddress(known.wallet, person.wallet))) list.push({ wallet: person.wallet, id: person.id, away: person.away })
    }
    return { named: list, unnamed: guests }
  }, [roster, wallet, away])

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
          <span className={styles.roster__title}>
            {compactCount.format(count)} on the island
            {awayCount > 0 && <span className={styles['roster__title-away']}> · {compactCount.format(awayCount)} away</span>}
          </span>
          <button type="button" className={styles.roster__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
            <XIcon size={16} weight="bold" />
          </button>
        </header>
        <div className={styles.roster__look}>
          <span className={styles['roster__setting-title']}>Walk as</span>
          <SegmentedControl options={FIGURES} value={gender} onChange={onGender} label="Walk as" size="sm" />
        </div>
        <div className={clsx(styles.roster__status, away && styles['roster__status--away'])}>
          <label htmlFor={switchId} className={styles['roster__setting-label']}>
            <span className={styles['roster__setting-title']}>I&rsquo;m away</span>
            <span className={styles['roster__setting-hint']}>
              {away ? 'Everyone sees you as away, dozing where you stand.' : 'Let others know you’re not here. Shown by itself while this tab is in the background.'}
            </span>
          </label>
          <ToggleSwitch id={switchId} className={styles.roster__switch} checked={away} onChange={(event) => onAway(event.target.checked)} />
        </div>
        {isOpen && (
          <div className={styles.roster__list}>
            {named.map((person) => (
              <div key={person.wallet} className={styles.roster__row}>
                <Profile creator={person.wallet} variant="fullWithoutTime" size={32} hoverCard={false} fingerprint={false} />
                <span className={styles.roster__side}>
                  {person.away && <span className={styles.roster__away}>Away</span>}
                  {!person.id ? (
                    <span className={styles.roster__you}>You</span>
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
                </span>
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
