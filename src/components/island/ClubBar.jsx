'use client'

/**
 * @file components/island/ClubBar.jsx
 * @description The Hup Club's bar: a button that shows up when you stand at the counter, and its
 * menu (config/islandClubBar): cocktails and the club's own made-up party treats, each paid like a
 * Closet item and giving you a special dance and a glow round your feet for a while, seen by
 * everyone. The bar is 18+: until you say you are (the island's own 18+ setting), the menu asks
 * first. The purchase itself is IslandWorld's (lib/islandClient's buyIsland, kind 'drink').
 */

import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { useFrame } from '@react-three/fiber'
import { XIcon } from '@phosphor-icons/react'
import { BAR_SECTIONS, CLUB_DRINKS, DRINK_MINUTES, findDrink } from '@/config/islandClubBar'
import { Spinner } from '@/components/Loading'
import IslandSheet from './IslandSheet'
import { BAR_REACH, BAR_SPOT } from './terrain'
import { LOCALS } from './localsWorld'
import styles from './ClubBar.module.scss'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

// --- Reach ---

/** Says (through `onBar`) whether the visitor stands at the bar's counter, a few times a second. */
export function ClubBarWatch({ onBar }) {
  const last = useRef({ at: 0, here: undefined })
  useFrame(({ scene, clock: frameClock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = frameClock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = frameClock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const here = Math.hypot(BAR_SPOT.x - visitor.position.x, BAR_SPOT.z - visitor.position.z) <= BAR_REACH
    if (here !== last.current.here) {
      last.current.here = here
      onBar(here)
    }
  })
  return null
}

// Who may be kissed (the club's own), and how close you stand to
const KISSABLE = LOCALS.filter((local) => local.kiss)
const KISS_NEAR = 2

/**
 * Says (through `onNear`) which of the club's own you stand right by, if any (their local entry),
 * a few times a second. `localsRef` is useIslandPresence's, where they stand as the server has it.
 */
export function ClubKissWatch({ localsRef, onNear }) {
  const last = useRef({ at: 0, id: undefined })
  useFrame(({ scene, clock: frameClock }) => {
    const since = frameClock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = frameClock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    let near = null
    for (const local of KISSABLE) {
      const at = localsRef.current.get(local.id)?.target
      if (at && Math.hypot(at.x - visitor.position.x, at.z - visitor.position.z) <= KISS_NEAR) near = local
    }
    const id = near?.id ?? null
    if (id !== last.current.id) {
      last.current.id = id
      onNear(near)
    }
  })
  return null
}

/** Kiss whoever of the club's own you stand by. */
export function ClubKissButton({ local, onKiss }) {
  return (
    <button type="button" className={clsx(styles.button, styles['button--kiss'])} onClick={() => onKiss(local.id)}>
      <span aria-hidden="true">💋</span>
      Kiss {local.name}
    </button>
  )
}

/** The button at the counter (opens the menu), or elsewhere in the club with drinks running (`mine`: switch between them). */
export function ClubBarButton({ onOpen, mine = false }) {
  return (
    <button type="button" className={clsx(styles.button, mine && styles['button--mine'])} onClick={onOpen}>
      <span aria-hidden="true">🍸</span>
      {mine ? 'Switch drink' : 'Order at the bar'}
    </button>
  )
}

// --- The menu ---

/**
 * @param {{ open: boolean, onClose: () => void, adult: boolean, onAdult: (on: boolean) => void, signedIn: boolean, busy: { id: string, step: string }|null, drink: { d: string, until: number }|null, mine: Array<{ d: string, until: number }>, onBuy: (id: string) => void, onUse: (id: string) => void }} props
 * `drink` is the one you have on now, if any; `mine` all you have running, to switch between.
 */
export default function ClubBar({ open, onClose, adult, onAdult, signedIn, busy, drink, mine = [], onBuy, onUse }) {
  const dialogRef = useRef(null)
  useEffect(() => {
    if (open) dialogRef.current?.open()
    else dialogRef.current?.close()
  }, [open])
  const running = drink ? findDrink(drink.d) : null

  return (
    <IslandSheet ref={dialogRef} lightDismiss className={styles.bar} aria-label="The Hup Club bar" onClose={onClose}>
      <header className={styles.bar__head}>
        <span className={styles.bar__badge} aria-hidden="true">
          🍸
        </span>
        <div className={styles.bar__who}>
          <strong className={styles.bar__title}>The Hup Club bar</strong>
          <span className={styles.bar__sub}>Each one gives you a special dance for {DRINK_MINUTES} minutes</span>
        </div>
        <button type="button" className={styles.bar__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
          <XIcon size={16} weight="bold" />
        </button>
      </header>

      {!adult ? (
        <div className={styles.bar__gate}>
          <p>The bar is for grown-ups. Are you 18 or older?</p>
          <button type="button" className={styles.bar__yes} onClick={() => onAdult(true)}>
            I’m 18 or older
          </button>
        </div>
      ) : (
        <>
          {mine.length > 0 && (
            <section className={styles.bar__section}>
              <h3 className={styles.bar__heading}>Your drinks</h3>
              <p className={styles.bar__note}>Pick the dance you want on. Stand still on the floor to dance it, or dance anywhere.</p>
              <ul className={styles.bar__list}>
                {mine.map(({ d, until }) => {
                  const item = findDrink(d)
                  const on = running?.id === d
                  return (
                    <li key={d} className={clsx(styles.bar__item, on && styles['bar__item--on'])}>
                      <span className={styles.bar__emoji} style={{ '--glow': item.glow }} aria-hidden="true">
                        {item.emoji}
                      </span>
                      <span className={styles.bar__text}>
                        <strong>{item.name}</strong>
                        <span className={styles.bar__dance}>Until {clock.format(until)}</span>
                      </span>
                      <button type="button" className={clsx(styles.bar__use, on && styles['bar__use--on'])} disabled={on} onClick={() => onUse(d)} aria-pressed={on}>
                        {on ? 'Dancing' : 'Use'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          {BAR_SECTIONS.map((section) => (
            <section key={section.id} className={styles.bar__section}>
              <h3 className={styles.bar__heading}>{section.name}</h3>
              {section.note && <p className={styles.bar__note}>{section.note}</p>}
              <ul className={styles.bar__list}>
                {CLUB_DRINKS.filter((item) => item.section === section.id).map((item) => {
                  const buying = busy?.id === item.id
                  return (
                    <li key={item.id} className={styles.bar__item}>
                      <span className={styles.bar__emoji} style={{ '--glow': item.glow }} aria-hidden="true">
                        {item.emoji}
                      </span>
                      <span className={styles.bar__text}>
                        <strong>{item.name}</strong>
                        <span className={styles.bar__dance}>{item.note}</span>
                      </span>
                      <button type="button" className={clsx(styles.bar__buy, buying && styles['bar__buy--busy'])} disabled={Boolean(busy)} onClick={() => onBuy(item.id)} aria-label={`Buy ${item.name} for ${usd.format(item.priceUsd)}`}>
                        {buying ? (
                          <>
                            <Spinner size={14} />
                            {busy.step}
                          </>
                        ) : (
                          usd.format(item.priceUsd)
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          <p className={styles.bar__fine}>{signedIn ? 'Paid in your network’s coin at the dollar price, like the Closet.' : 'Connect a wallet to order.'} Party treats are the club’s own inventions, not real drugs.</p>
        </>
      )}
    </IslandSheet>
  )
}
