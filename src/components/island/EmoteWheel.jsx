'use client'

/**
 * @file components/island/EmoteWheel.jsx
 * @description The emote wheel: tap your own islander and a ring of emotes opens over the island,
 * one wedge each round a close button in the middle, then Away and Customize (how you look).
 * Picking one plays it at once (the same as the talk bar's emote picker) and closes the wheel; a
 * tap outside or Esc closes it too. Each wedge also has a letter key, shown on it where there's a
 * keyboard: its first letter (H for a heart), or the next one in its name that's free and not one
 * walking or digging uses (Wave is V, Dance N), so every key picks its wedge with the wheel open
 * and straight from walking alike.
 */

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import { EMOTES } from './islandSocial'
import styles from './EmoteWheel.module.scss'

// The middle of each wedge sits this far out from the centre, as a share of the wheel's radius
const RING = 0.66
// Last round the ring, after the emotes: going away (or coming back), and how you look
const AWAY = { id: 'away', emoji: '💤', label: 'Away', key: 'Y' }
const BACK = { id: 'away', emoji: '👋', label: 'I’m back', key: 'I' }
// C is Cheer's, U Hug's and T Thumbs up's (S walks)
const CUSTOMIZE = { id: 'customize', emoji: '🎨', label: 'Customize', key: 'O' }
// Where a letter means typing or belongs to another dialog or menu over the island, not an emote
const OWN_KEYS = 'input, textarea, select, [contenteditable], dialog, [popover]'
// Letters walking and digging already use (Walker's MOVEMENT, DigHud's E). No wedge has one, but
// should one ever, it answers only with the wheel open rather than stealing a step
const WALK_KEYS = new Set(['W', 'A', 'S', 'D', 'E'])

// A wedge's label with its key letter underlined, like a menu's access key
const marked = (label, key) => {
  const at = label.toUpperCase().indexOf(key)
  if (at < 0) return label
  return (
    <>
      {label.slice(0, at)}
      <span className={styles.wheel__key}>{label[at]}</span>
      {label.slice(at + 1)}
    </>
  )
}

/**
 * @param {{ open: boolean, onEmote: (id: string) => void, away?: boolean, onAway?: (on: boolean) => void, onCustomize?: () => void, hotkeys?: boolean, onExited: () => void }} props
 * `open` opens the wheel; the parent keeps it true until `onExited`, so it fades out whole.
 * `onAway` adds an Away wedge (I'm back while `away`); `onCustomize` a Customize one, which opens
 * your look. `hotkeys` lets the wedges' keys work with the wheel closed (while you walk).
 */
export default function EmoteWheel({ open, onEmote, away = false, onAway = null, onCustomize = null, hotkeys = false, onExited }) {
  const dialogRef = useRef(null)
  // The wedge under the pointer or focus, lit up behind its emote; null for none
  const [lit, setLit] = useState(null)

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  const close = () => dialogRef.current?.close()
  const items = [...EMOTES.filter((emote) => !emote.hidden), ...(onAway ? [away ? BACK : AWAY] : []), ...(onCustomize ? [CUSTOMIZE] : [])]
  const slice = 360 / items.length

  // A tap or a key: play it (or go away, or open your look), and close the wheel if it's open
  const pick = (item) => {
    if (item === CUSTOMIZE) onCustomize()
    else if (item.id === 'away') onAway(!away)
    else onEmote(item.id)
    close()
  }
  // The wedge a key press means, if any (by physical key, so it works on any keyboard layout)
  const keyed = (event) => {
    if (event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return null
    return items.find((item) => `Key${item.key}` === event.code) ?? null
  }

  // Straight from walking. With the wheel open its keys arrive inside it, so onKeyDown has them
  const walkKey = useEffectEvent((event) => {
    if (event.target.closest?.(OWN_KEYS)) return
    const item = keyed(event)
    if (!item || WALK_KEYS.has(item.key)) return
    event.preventDefault()
    pick(item)
  })
  // Subscribed once, not on every render: a key that re-renders the island on its way (the first
  // one starts its sound) would otherwise swap this listener out mid-press and lose itself
  useEffect(() => {
    if (!hotkeys) return undefined
    const down = (event) => walkKey(event)
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [hotkeys])

  return (
    <NativeDialog
      ref={dialogRef}
      lightDismiss
      appear="zoom"
      className={styles.wheel}
      aria-label="Emotes"
      onExited={onExited}
      onKeyDown={(event) => {
        const item = keyed(event)
        if (!item) return
        event.preventDefault()
        pick(item)
      }}
    >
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
            aria-keyshortcuts={emote.key}
            title={`${emote.label} (${emote.key})`}
            onPointerEnter={() => setLit(i)}
            onPointerLeave={() => setLit((current) => (current === i ? null : current))}
            onFocus={() => setLit(i)}
            onBlur={() => setLit((current) => (current === i ? null : current))}
            onClick={() => pick(emote)}
          >
            <span className={styles.wheel__emoji} aria-hidden="true">
              {emote.emoji}
            </span>
            <span className={styles.wheel__label}>{marked(emote.label, emote.key)}</span>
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
