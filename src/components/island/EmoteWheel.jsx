'use client'

/**
 * @file components/island/EmoteWheel.jsx
 * @description The emote wheel: tap your own islander and a ring of emotes opens over the island,
 * one wedge each round a close button in the middle, then Away and Customize (how you look).
 * Picking one plays it at once (the same as the talk bar's emote picker) and closes the wheel; a
 * tap outside or Esc closes it too.
 */

import { useEffect, useRef, useState } from 'react'
import { XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import { EMOTES } from './islandSocial'
import styles from './EmoteWheel.module.scss'

// The middle of each wedge sits this far out from the centre, as a share of the wheel's radius
const RING = 0.66
// Last round the ring, after the emotes: going away (or coming back), and how you look
const AWAY = { id: 'away', emoji: '💤', label: 'Away' }
const BACK = { id: 'away', emoji: '👋', label: 'I’m back' }
const CUSTOMIZE = { id: 'customize', emoji: '🎨', label: 'Customize' }

/**
 * @param {{ open: boolean, onEmote: (id: string) => void, away?: boolean, onAway?: (on: boolean) => void, onCustomize?: () => void, onExited: () => void }} props
 * `open` opens the wheel; the parent keeps it true until `onExited`, so it fades out whole.
 * `onAway` adds an Away wedge (I'm back while `away`); `onCustomize` a Customize one, which opens
 * your look.
 */
export default function EmoteWheel({ open, onEmote, away = false, onAway = null, onCustomize = null, onExited }) {
  const dialogRef = useRef(null)
  // The wedge under the pointer or focus, lit up behind its emote; null for none
  const [lit, setLit] = useState(null)

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  const close = () => dialogRef.current?.close()
  const items = [...EMOTES, ...(onAway ? [away ? BACK : AWAY] : []), ...(onCustomize ? [CUSTOMIZE] : [])]
  const slice = 360 / items.length

  return (
    <NativeDialog ref={dialogRef} lightDismiss appear="zoom" className={styles.wheel} aria-label="Emotes" onExited={onExited}>
      {/* The wedge you're on, lit, then the lines between the wedges, the first one straight up */}
      {lit !== null && <div className={styles.wheel__lit} style={{ '--from': `${lit * slice}deg`, '--slice': `${slice}deg` }} aria-hidden="true" />}
      <div className={styles.wheel__face} style={{ '--slice': `${slice}deg` }} aria-hidden="true" />
      {items.map((emote, i) => {
        // Each wedge's middle, clockwise from the top
        const angle = ((i + 0.5) * slice * Math.PI) / 180
        return (
          <button
            key={emote.id}
            type="button"
            className={styles.wheel__item}
            style={{ '--x': `${50 + Math.sin(angle) * RING * 50}%`, '--y': `${50 - Math.cos(angle) * RING * 50}%` }}
            aria-label={emote.label}
            title={emote.label}
            onPointerEnter={() => setLit(i)}
            onPointerLeave={() => setLit((current) => (current === i ? null : current))}
            onFocus={() => setLit(i)}
            onBlur={() => setLit((current) => (current === i ? null : current))}
            onClick={() => {
              if (emote === CUSTOMIZE) onCustomize()
              else if (emote.id === 'away') onAway(!away)
              else onEmote(emote.id)
              close()
            }}
          >
            <span className={styles.wheel__emoji} aria-hidden="true">
              {emote.emoji}
            </span>
            <span className={styles.wheel__label}>{emote.label}</span>
          </button>
        )
      })}
      {/* Focus starts on the close button, so no wedge looks picked before you choose */}
      <button type="button" className={styles.wheel__close} onClick={close} aria-label="Close" autoFocus>
        <XIcon size={26} weight="light" aria-hidden="true" />
      </button>
    </NativeDialog>
  )
}
