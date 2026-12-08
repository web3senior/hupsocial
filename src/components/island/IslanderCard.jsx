'use client'

/**
 * @file components/island/IslanderCard.jsx
 * @description Who an islander is, opened by tapping them on the island: their profile with Follow,
 * Message and Tip (LYX, IslandTipDialog) for someone walking under a wallet, and for anyone a wave
 * back and Go to (stand right beside them). Mute hides a talker's speech bubbles, for you only,
 * until you leave the page.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { ChatCircleIcon, HandCoinsIcon, NavigationArrowIcon, SpeakerSimpleHighIcon, SpeakerSimpleSlashIcon, XIcon } from '@phosphor-icons/react'
import { useFollowState } from '@/hooks/useFollowState'
import { useChatDockStore } from '@/stores/useChatDockStore'
import Profile from '@/components/Profile'
import NativeDialog from '@/components/ui/NativeDialog'
import IslandTipDialog from './IslandTipDialog'
import styles from './IslanderCard.module.scss'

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
 * `onTipped` runs once a tip from this card is confirmed.
 */
export default function IslanderCard({ person, here, away = false, muted, onGo, onWave, onTipped, onMute, onExited }) {
  const dialogRef = useRef(null)
  // The wallet being tipped, while the tip dialog is open over the card
  const [tipping, setTipping] = useState(null)
  const shown = person

  useEffect(() => {
    if (person) dialogRef.current?.open()
  }, [person])

  const close = () => dialogRef.current?.close()

  return (
    <>
      <NativeDialog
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
            {here && away && <p className={clsx(styles.card__note, styles['card__note--away'])}>Away right now, so they may not see you.</p>}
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
      </NativeDialog>
      {tipping && <IslandTipDialog recipient={tipping} onTipped={onTipped} onClose={() => setTipping(null)} />}
    </>
  )
}
