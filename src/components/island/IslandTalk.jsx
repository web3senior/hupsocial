'use client'

/**
 * @file components/island/IslandTalk.jsx
 * @description Talking on Hup Island, at the bottom of the walk view: a line to say (emotes live in
 * the emote wheel, from a tap on your own figure), shown as a speech bubble over your walker for everyone near enough to read it. Enter on the
 * island starts typing and Enter sends, keeping the line open for the next one; Esc (or Enter on an
 * empty line, or a tap on the island) goes back to walking. Only a walker shown under a wallet
 * can talk, so the line offers to connect, or to show your name, first. On phones the line opens
 * from a button, over the touch pad (the keyboard is up while you type anyway), with the last few
 * lines said on the island just above it: the keyboard hides most of the view, and the speech
 * bubbles with it.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { ChatCircleIcon, PaperPlaneRightIcon } from '@phosphor-icons/react'
import { Rise } from 'cube-motion/react'
import { useProfile } from '@/hooks/useProfile'
import { SAY_MAX } from './islandSocial'
import { petIdOf } from '@/config/islandPets'
import { findLocal } from './localsWorld'
import styles from './IslandTalk.module.scss'

/**
 * One line in the feed: who said it (their profile name; a pet's or a regular's own), and what; it
 * rises in as it arrives.
 */
function FeedLine({ line }) {
  const { profile } = useProfile(line.wallet || undefined)
  const local = findLocal(line.id)
  const pet = petIdOf(line.id) !== null
  const name = line.id === 'me' ? 'You' : pet ? line.name || 'Dog' : local ? local.name : line.wallet ? profile?.username || profile?.name || `${line.wallet.slice(0, 6)}…${line.wallet.slice(-4)}` : 'Islander'
  return (
    <Rise as="li" className={clsx(styles.feed__line, pet && styles['feed__line--dog'], local && styles['feed__line--local'])}>
      <strong>{pet && <span aria-hidden="true">🐾 </span>}{name}</strong> {line.text}
    </Rise>
  )
}

/**
 * @param {{ canTalk: boolean, needs: 'connect'|'name'|null, onSay: (text: string) => boolean, onUnlock: () => void, lines?: Array<{ key: string, id: string, wallet: string|null, text: string }>, muted?: Set<string> }} props
 * `needs` says what stands between the visitor and talking: a wallet, or showing their name.
 * `lines` are the latest said on the island (useIslandPresence), shown over the line while typing
 * on a phone; anyone you muted is left out.
 */
export default function IslandTalk({ canTalk, needs, onSay, onUnlock, lines = [], muted = new Set() }) {
  const input = useRef(null)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)

  // Back to walking: the island's canvas takes the keys again
  const leave = () => {
    setOpen(false)
    input.current?.blur()
    document.querySelector('canvas')?.focus({ preventScroll: true })
  }

  // Enter while walking starts a line
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Enter' || event.isComposing || document.activeElement?.tagName !== 'CANVAS') return
      event.preventDefault()
      setOpen(true)
      input.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const submit = (event) => {
    event.preventDefault()
    if (!canTalk) {
      onUnlock()
      return
    }
    if (!text.trim()) {
      leave()
      return
    }
    // Sent: the line stays open and focused, ready for the next one
    if (onSay(text)) setText('')
    input.current?.focus()
  }

  const placeholder = {
    connect: 'Connect a wallet to talk',
    name: 'Show your name to talk',
  }[needs] ?? 'Say something…'

  return (
    <form className={clsx(styles.talk, open && styles['talk--open'])} onSubmit={submit} role="group" aria-label="Talk">
      {open && lines.some((line) => !muted.has(line.id)) && (
        <ul className={styles.feed} aria-label="Latest on the island" aria-live="polite">
          {lines
            .filter((line) => !muted.has(line.id))
            .map((line) => (
              <FeedLine key={line.key} line={line} />
            ))}
        </ul>
      )}
      {/* Phones: the line opens from here */}
      <button
        type="button"
        className={clsx(styles.talk__icon, styles.talk__toggle)}
        aria-label="Say something"
        title="Say something"
        onClick={() => {
          if (!canTalk) {
            onUnlock()
            return
          }
          setOpen(true)
          // Focus within the tap, so phones raise the keyboard
          input.current?.focus()
        }}
      >
        <ChatCircleIcon size={20} weight="bold" aria-hidden="true" />
      </button>
      <input
        ref={input}
        className={styles.talk__input}
        type="text"
        value={text}
        maxLength={SAY_MAX}
        enterKeyHint="send"
        autoComplete="off"
        placeholder={placeholder}
        aria-label={placeholder}
        readOnly={!canTalk}
        onChange={(event) => setText(event.target.value)}
        onPointerDown={() => {
          if (!canTalk) onUnlock()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            leave()
          }
        }}
        onBlur={() => {
          if (!text) setOpen(false)
        }}
      />
      <button
        type="submit"
        className={clsx(styles.talk__icon, styles.talk__send)}
        aria-label="Send"
        title="Send"
        disabled={canTalk && !text.trim()}
        // Sending by tap mustn't take focus from the line, or a phone drops its keyboard between lines
        onPointerDown={(event) => event.preventDefault()}
      >
        <PaperPlaneRightIcon size={18} weight="bold" aria-hidden="true" />
      </button>
    </form>
  )
}
