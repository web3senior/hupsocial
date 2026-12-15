'use client'

/**
 * @file components/island/IslanderCard.jsx
 * @description Who an islander is, opened by tapping them on the island: their profile with Follow,
 * Message and Tip (LYX, IslandTipDialog) for someone walking under a wallet, and for anyone a wave
 * back and Go to (stand right beside them). Mute hides a talker's speech bubbles, for you only,
 * until you leave the page. When they're away, their answering machine picks up: their greeting, a
 * missed call left just by opening the card, and room to leave them a message (one an hour).
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { ChatCircleIcon, HandCoinsIcon, NavigationArrowIcon, SpeakerSimpleHighIcon, SpeakerSimpleSlashIcon, VoicemailIcon, XIcon } from '@phosphor-icons/react'
import { useFollowState } from '@/hooks/useFollowState'
import { useChatDockStore } from '@/stores/useChatDockStore'
import Profile from '@/components/Profile'
import IslandSheet from './IslandSheet'
import IslandTipDialog from './IslandTipDialog'
import styles from './IslanderCard.module.scss'

/** How long a message on an answering machine may be (the presence server's cap too). */
const MESSAGE_MAX = 140

/** An away islander's answering machine: their greeting, and a message to leave after the beep. */
function MachineForm({ greeting, onLeave }) {
  const [draft, setDraft] = useState('')
  const [left, setLeft] = useState(false)
  const leave = (event) => {
    event.preventDefault()
    const text = draft.trim()
    if (!text || left) return
    onLeave(text)
    setLeft(true)
  }
  return (
    <form className={styles.card__machine} onSubmit={leave}>
      <p className={styles.card__greeting}>
        <span aria-hidden="true">📼</span>
        <span>{greeting ? `“${greeting}”` : 'Away right now. Leave a message after the beep.'}</span>
      </p>
      {left ? (
        <p className={clsx(styles.card__note, styles['card__note--away'])}>Message on their machine. They’ll hear it when they’re back.</p>
      ) : (
        <>
          <label className={styles.card__label} htmlFor="islander-message">
            Leave a message <span>{draft.length}/{MESSAGE_MAX}</span>
          </label>
          <textarea
            id="islander-message"
            className={styles.card__input}
            value={draft}
            maxLength={MESSAGE_MAX}
            rows={2}
            placeholder="Beep! Say hi…"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className={clsx(styles.card__btn, styles['card__btn--primary'])} disabled={!draft.trim()}>
            <VoicemailIcon size={16} weight="bold" aria-hidden="true" />
            Leave message
          </button>
        </>
      )}
    </form>
  )
}

/** Follow, Message and Tip, for an islander walking under a wallet. */
function WalletActions({ wallet, onDone, onTip }) {
  const { isSelf, isFollowing, isLoading, isBusy, toggle } = useFollowState(wallet)
  const openDm = useChatDockStore((state) => state.openDm)
  if (isSelf) return null
  return (
    <>
      <button type="button" className={clsx(styles.card__btn, !isFollowing && styles['card__btn--primary'])} onClick={toggle} disabled={isBusy || isLoading}>
        {isBusy ? 'Saving…' : isFollowing ? 'Unfollow' : 'Follow'}
      </button>
      <button
        type="button"
        className={styles.card__btn}
        onClick={() => {
          openDm(wallet.toLowerCase())
          onDone()
        }}
      >
        <ChatCircleIcon size={16} weight="bold" aria-hidden="true" />
        Message
      </button>
      <button type="button" className={styles.card__btn} onClick={onTip}>
        <HandCoinsIcon size={16} weight="bold" aria-hidden="true" />
        Tip
      </button>
    </>
  )
}

/**
 * @param {{ person: { id: string, wallet: string|null }|null, here: boolean, away?: boolean, muted: boolean, onGo: (id: string) => void, onWave: () => void, onTipped?: () => void, onMute: (id: string) => void, onExited: () => void }} props
 * `person` opens the card; the parent keeps it until `onExited`, so the card fades out whole.
 * `here` is whether they're still on the island (Go to needs them); `away` whether they're away.
 * `onTipped` runs once a tip from this card is confirmed. `awayNote` is their away greeting;
 * `canCall` (you and they both have wallets) turns on their answering machine: `onKnock(id)` as the
 * card opens, `onLeave(id, text)` for a message.
 */
export default function IslanderCard({ person, here, away = false, awayNote = '', canCall = false, muted, onGo, onWave, onTipped, onMute, onKnock, onLeave, onExited }) {
  const dialogRef = useRef(null)
  // The wallet being tipped, while the tip dialog is open over the card
  const [tipping, setTipping] = useState(null)
  const shown = person
  const machine = Boolean(shown && here && away && canCall)

  useEffect(() => {
    if (person) dialogRef.current?.open()
  }, [person])

  // Opening an away islander's card rings their machine: a missed call they'll see
  useEffect(() => {
    if (person && machine) onKnock?.(person.id)
  }, [person, machine, onKnock])

  const close = () => dialogRef.current?.close()

  return (
    <>
      <IslandSheet
        ref={dialogRef}
        lightDismiss
        className={styles.card}
        aria-label="Islander"
        onExited={onExited}
      >
        {shown && (
          <>
            <header className={styles.card__head}>
              {shown.wallet ? (
                <Profile creator={shown.wallet} variant="fullWithoutTime" size={44} hoverCard={false} fingerprint={false} />
              ) : (
                <div className={styles.card__guest}>
                  <strong>Islander</strong>
                  <span>Walking without a name</span>
                </div>
              )}
              <button type="button" className={styles.card__close} onClick={close} aria-label="Close">
                <XIcon size={16} weight="bold" />
              </button>
            </header>
            {!here && <p className={styles.card__note}>They just left the island.</p>}
            {here && away && !machine && <p className={clsx(styles.card__note, styles['card__note--away'])}>Away right now, so they may not see you.</p>}
            {machine && <MachineForm key={shown.id} greeting={awayNote} onLeave={(text) => onLeave?.(shown.id, text)} />}
            <div className={styles.card__actions}>
              {shown.wallet && <WalletActions wallet={shown.wallet} onDone={close} onTip={() => setTipping(shown.wallet)} />}
              <button
                type="button"
                className={styles.card__btn}
                onClick={() => {
                  onWave()
                  close()
                }}
              >
                <span aria-hidden="true">👋</span>
                Wave
              </button>
              <button
                type="button"
                className={styles.card__btn}
                disabled={!here}
                onClick={() => {
                  onGo(shown.id)
                  close()
                }}
              >
                <NavigationArrowIcon size={16} weight="bold" aria-hidden="true" />
                Go to
              </button>
              {shown.wallet && (
                <button type="button" className={styles.card__btn} aria-pressed={muted} onClick={() => onMute(shown.id)} title={muted ? 'Show their speech bubbles again' : 'Hide their speech bubbles (only for you)'}>
                  {muted ? <SpeakerSimpleHighIcon size={16} weight="bold" aria-hidden="true" /> : <SpeakerSimpleSlashIcon size={16} weight="bold" aria-hidden="true" />}
                  {muted ? 'Unmute' : 'Mute'}
                </button>
              )}
            </div>
          </>
        )}
      </IslandSheet>
      {tipping && <IslandTipDialog recipient={tipping} onTipped={onTipped} onClose={() => setTipping(null)} />}
    </>
  )
}
