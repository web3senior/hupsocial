'use client'

/**
 * @file components/island/IslandTalk.jsx
 * @description Talking on Hup Island, at the bottom of the walk view: an emote picker and a line to
 * say, shown as a speech bubble over your walker for everyone near enough to read it. Enter on the
 * island starts typing and Enter sends, keeping the line open for the next one; Esc (or Enter on an
 * empty line, or a tap on the island) goes back to walking. Only a walker shown under a wallet
 * can talk, so the line offers to connect, or to show your name, first. On phones the line opens
 * from a button, over the touch pad (the keyboard is up while you type anyway).
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { ChatCircleIcon, PaperPlaneRightIcon, SmileyIcon } from '@phosphor-icons/react'
import NativePopover from '@/components/ui/NativePopover'
import { EMOTES, SAY_MAX } from './islandSocial'
import styles from './IslandTalk.module.scss'

/**
 * @param {{ canTalk: boolean, needs: 'connect'|'name'|'online'|null, onEmote: (id: string) => void, onSay: (text: string) => boolean, onUnlock: () => void }} props
 * `needs` says what stands between the visitor and talking: a wallet, showing their name, or
 * coming back into view (nobody hears someone appearing offline).
 */
export default function IslandTalk({ canTalk, needs, onEmote, onSay, onUnlock }) {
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
    online: 'You appear offline',
  }[needs] ?? 'Say something…'

  return (
    <form className={clsx(styles.talk, open && styles['talk--open'])} onSubmit={submit} role="group" aria-label="Talk">
      <NativePopover
        placement="top-start"
        trigger={
          <button type="button" className={styles.talk__icon} aria-label="Emotes" title="Emotes">
            <SmileyIcon size={20} weight="bold" aria-hidden="true" />
          </button>
        }
      >
        {({ close }) => (
          <div className={styles.emotes} role="group" aria-label="Emotes">
            {EMOTES.map((emote) => (
              <button
                key={emote.id}
                type="button"
                className={styles.emotes__item}
                aria-label={emote.label}
                title={emote.label}
                onClick={() => {
                  onEmote(emote.id)
                  close()
                }}
              >
                <span aria-hidden="true">{emote.emoji}</span>
              </button>
            ))}
          </div>
        )}
      </NativePopover>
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
