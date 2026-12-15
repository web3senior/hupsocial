'use client'

/**
 * @file components/island/AnsweringMachine.jsx
 * @description Your island answering machine: while you're away, whoever taps you hears your
 * greeting and can leave a message (or just a missed call). Here you set the greeting, go away
 * yourself, and play back the tape: the latest 100 calls, newest first, each with who called, what
 * they said and when, and Reply (a DM), Delete or Block. Messages live on the presence server
 * (server/islandMachine.mjs); this panel only shows them, through useIslandPresence.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { ChatCircleIcon, ProhibitIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { useChatDockStore } from '@/stores/useChatDockStore'
import Profile from '@/components/Profile'
import { ContentSpinner } from '@/components/Loading'
import IslandSheet from './IslandSheet'
import styles from './AnsweringMachine.module.scss'

/** How long your away greeting may be (the presence server's cap too). */
const GREETING_MAX = 80

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const STEPS = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
]

/** "5 minutes ago", "yesterday": how long ago a call (unix seconds) came in. */
function ago(at) {
  const seconds = at - Date.now() / 1000
  for (const [unit, size] of STEPS) if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  return relative.format(0, 'second')
}

/** One call on the tape. */
function Call({ call, onReply, onDelete, onBlock }) {
  const [blocking, setBlocking] = useState(false)
  return (
    <li className={clsx(styles.machine__call, !call.read && styles['machine__call--new'])}>
      <div className={styles.machine__caller}>
        <Profile creator={call.from} variant="fullWithoutTime" size={32} hoverCard={false} fingerprint={false} />
        <time className={styles.machine__when} dateTime={new Date(call.at * 1000).toISOString()}>
          {ago(call.at)}
        </time>
      </div>
      {call.text ? <p className={styles.machine__text}>{call.text}</p> : <p className={clsx(styles.machine__text, styles['machine__text--missed'])}>Missed call. They stopped by while you were away.</p>}
      {blocking ? (
        <div className={styles.machine__confirm}>
          <span>Block them? Their calls go, and they can’t leave you more.</span>
          <button type="button" className={clsx(styles.machine__btn, styles['machine__btn--danger'])} onClick={() => onBlock(call.from)}>
            Block
          </button>
          <button type="button" className={styles.machine__btn} onClick={() => setBlocking(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div className={styles.machine__actions}>
          <button type="button" className={styles.machine__btn} onClick={() => onReply(call.from)}>
            <ChatCircleIcon size={15} weight="bold" aria-hidden="true" />
            Reply
          </button>
          <button type="button" className={styles.machine__btn} onClick={() => onDelete(call.id)}>
            <TrashIcon size={15} weight="bold" aria-hidden="true" />
            Delete
          </button>
          <button type="button" className={styles.machine__btn} onClick={() => setBlocking(true)}>
            <ProhibitIcon size={15} weight="bold" aria-hidden="true" />
            Block
          </button>
        </div>
      )}
    </li>
  )
}

/**
 * @param {{ open: boolean, onClose: () => void, signedIn: boolean, away: boolean, onAway: ((on: boolean) => void)|null, greeting: string, onGreeting: (text: string) => void, tape: Array<{ id: number, from: string, text: string|null, at: number, read: boolean }>|null, onPlay: () => void, onDelete: (id: number) => void, onBlock: (wallet: string) => void }} props
 * `signedIn` is whether you walk under your wallet (the machine is the wallet's); `tape` is null
 * until played back.
 */
export default function AnsweringMachine({ open, onClose, signedIn, away, onAway, greeting, onGreeting, tape, onPlay, onDelete, onBlock }) {
  const dialogRef = useRef(null)
  const openDm = useChatDockStore((state) => state.openDm)
  // The greeting as you're editing it; null while untouched (then it's the saved one)
  const [editing, setEditing] = useState(null)
  const draft = editing ?? greeting

  useEffect(() => {
    if (!open) return dialogRef.current?.close()
    dialogRef.current?.open()
    if (signedIn) onPlay()
    // Only on opening: one playback
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, signedIn])

  const close = () => dialogRef.current?.close()
  const saved = draft.trim() === greeting
  const saveGreeting = (event) => {
    event.preventDefault()
    onGreeting(draft.trim())
    setEditing(null)
  }

  return (
    <IslandSheet
      ref={dialogRef}
      lightDismiss
      className={styles.machine}
      aria-label="Answering machine"
      onClose={() => {
        setEditing(null)
        onClose()
      }}
    >
      <header className={styles.machine__head}>
        <span className={styles.machine__badge} aria-hidden="true">
          📼
        </span>
        <div className={styles.machine__who}>
          <strong className={styles.machine__title}>Answering machine</strong>
          <span className={styles.machine__sub}>While you’re away, islanders can leave you a message</span>
        </div>
        <button type="button" className={styles.machine__close} onClick={close} aria-label="Close">
          <XIcon size={16} weight="bold" />
        </button>
      </header>

      {!signedIn ? (
        <p className={styles.machine__empty}>Show your name on the island to get an answering machine.</p>
      ) : (
        <>
          <form className={styles.machine__greeting} onSubmit={saveGreeting}>
            <label className={styles.machine__label} htmlFor="machine-greeting">
              Your greeting <span>{draft.length}/{GREETING_MAX}</span>
            </label>
            <input
              id="machine-greeting"
              className={styles.machine__input}
              value={draft}
              maxLength={GREETING_MAX}
              placeholder="Away right now. Leave a message after the beep."
              onChange={(event) => setEditing(event.target.value)}
            />
            <div className={styles.machine__row}>
              {onAway && (
                <button type="button" className={clsx(styles.machine__btn, away && styles['machine__btn--on'])} aria-pressed={away} onClick={() => onAway(!away)}>
                  {away ? 'You’re away' : 'Go away'}
                </button>
              )}
              <button type="submit" className={clsx(styles.machine__btn, styles['machine__btn--primary'])} disabled={saved}>
                {saved ? 'Saved' : 'Save greeting'}
              </button>
            </div>
          </form>

          <section className={styles.machine__tape} aria-label="Messages">
            {tape === null ? (
              <ContentSpinner />
            ) : tape.length === 0 ? (
              <p className={styles.machine__empty}>No messages yet. Go away, and calls land here.</p>
            ) : (
              <ul className={styles.machine__list}>
                {tape.map((call) => (
                  <Call
                    key={call.id}
                    call={call}
                    onReply={(wallet) => {
                      openDm(wallet.toLowerCase())
                      close()
                    }}
                    onDelete={onDelete}
                    onBlock={onBlock}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </IslandSheet>
  )
}
