'use client'

/**
 * @file components/island/LocalCard.jsx
 * @description One of the island's regulars (localsWorld), opened by tapping them on the island:
 * who they are and what they're up to, how well they know you (hearts out of five), what they call
 * you and how often you've chatted, what they remember about you, and how to talk to them. Wave
 * waves back at them; Hide bubbles mutes their lines for you. It says plainly that they're a
 * character the island runs, not a player.
 */

import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { HeartIcon, XIcon } from '@phosphor-icons/react'
import IslandSheet from './IslandSheet'
import { findLocal, localFondness } from './localsWorld'
import styles from './LocalCard.module.scss'

const DOING = {
  walk: 'Out for a stroll',
  stand: 'Looking about',
  talk: 'Chatting',
  sunbathe: 'Sunbathing',
  dance: 'Dancing',
}

const count = new Intl.NumberFormat(undefined)
const dayFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

/** "5 times", "once". */
const times = (n) => (n === 1 ? 'once' : `${count.format(n)} times`)

/**
 * @param {{ local: { id: string, act: string|null }|null, you: { name: string|null, affection: number, hearts: number, talks: number, notes: string[], met: number }|null, signedIn: boolean, muted: boolean, onWave: () => void, onMute: (id: string) => void, onExited: () => void }} props
 * `local` is the regular tapped and what they were doing then; `you` how you stand with them, as
 * the presence server last said (null before you've met).
 */
export default function LocalCard({ local, you, signedIn, muted, onWave, onMute, onExited }) {
  const dialogRef = useRef(null)
  const who = local ? findLocal(local.id) : null

  useEffect(() => {
    if (who) dialogRef.current?.open()
  }, [who])

  const close = () => dialogRef.current?.close()
  const hearts = you?.hearts ?? 0
  const known = [you?.talks && `You've chatted ${times(you.talks)}.`, you?.name && `${who?.name} calls you ${you.name}.`, you?.met && `Met ${dayFormat.format(you.met * 1000)}.`].filter(Boolean).join(' ')

  return (
    <IslandSheet ref={dialogRef} lightDismiss className={styles.local} aria-label={who?.name ?? 'Island local'} onExited={onExited}>
      {who && (
        <>
          <header className={styles.local__head}>
            <span className={styles.local__avatar} aria-hidden="true">
              {who.emoji}
            </span>
            <div className={styles.local__who}>
              <strong className={styles.local__name}>{who.name}</strong>
              <span className={styles.local__role}>
                {who.role} · {DOING[local.act] ?? 'Around the island'}
              </span>
            </div>
            <button type="button" className={styles.local__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>

          <p className={styles.local__about}>{who.about}</p>

          <div className={styles.local__bond}>
            <span className={styles.local__hearts} role="img" aria-label={`${hearts} of 5 hearts`}>
              {[0, 1, 2, 3, 4].map((i) => (
                <HeartIcon key={i} size={18} weight={i < hearts ? 'fill' : 'regular'} className={clsx(styles.local__heart, i < hearts && styles['local__heart--on'])} aria-hidden="true" />
              ))}
            </span>
            <span className={styles.local__fondness}>{localFondness(you?.affection ?? 0)}</span>
          </div>
          {known && <p className={styles.local__note}>{known}</p>}

          <div className={styles.local__actions}>
            <button
              type="button"
              className={clsx(styles.local__btn, styles['local__btn--primary'])}
              onClick={() => {
                onWave()
                close()
              }}
            >
              <span aria-hidden="true">👋</span>
              Wave
            </button>
            <button type="button" className={styles.local__btn} onClick={() => onMute(who.id)} aria-pressed={muted}>
              {muted ? 'Show bubbles' : 'Hide bubbles'}
            </button>
          </div>

          {you?.notes?.length > 0 && (
            <section className={styles.local__section}>
              <h3 className={styles.local__title}>What {who.name} remembers about you</h3>
              <p className={styles.local__hint}>Things you&apos;ve told {who.name} while chatting. They come up again next time.</p>
              <ul className={styles.local__notes}>
                {you.notes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            </section>
          )}

          <section className={styles.local__section}>
            <h3 className={styles.local__title}>Talk to {who.name}</h3>
            <p className={styles.local__hint}>
              {signedIn
                ? `Stand close and say something, or call “${who.name}” from further off.`
                : `Sign in on the island to talk to ${who.name} and be remembered.`}
            </p>
          </section>

          <p className={styles.local__fine}>An island local: a character the island runs with AI, not a player.</p>
        </>
      )}
    </IslandSheet>
  )
}
