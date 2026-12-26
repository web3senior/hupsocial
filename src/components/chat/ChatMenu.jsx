'use client'

/**
 * @file components/chat/ChatMenu.jsx
 * @description A button and the menu it opens, for a message and for a conversation. Opened with a
 * key the focus goes in, and the arrow keys, Home, End, Tab and Escape do what they do in any menu.
 */

import { Fragment, useCallback, useRef, useState } from 'react'
import clsx from 'clsx'
import { DotsThreeIcon } from '@phosphor-icons/react'
import IntentLink from '@/components/ui/IntentLink'
import NativePopover from '@/components/ui/NativePopover'
import styles from './ChatMenu.module.scss'

const ITEM = '[role^="menuitem"]'
const ROW = '[data-menu-row]'

/* Up and Down walk the menu, Home and End go to its ends. A row of choices side by side
   (`data-menu-row`) is one stop on the way down, and Left and Right walk it. */
const walk = (event) => {
  const items = [...event.currentTarget.querySelectorAll(ITEM)]
  const current = document.activeElement
  const stopOf = (item) => item?.closest(ROW) ?? item
  let next = null
  if (event.key === 'Home') next = items[0]
  else if (event.key === 'End') next = items.at(-1)
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const stops = [...new Set(items.map(stopOf))]
    const step = event.key === 'ArrowDown' ? 1 : -1
    const stop = stops.at((stops.indexOf(stopOf(current)) + step) % stops.length)
    next = stop?.matches(ITEM) ? stop : stop?.querySelector(ITEM)
  } else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && current?.closest(ROW)) {
    const row = [...current.closest(ROW).querySelectorAll(ITEM)]
    const isForward = (event.key === 'ArrowRight') === (getComputedStyle(current).direction !== 'rtl')
    next = row.at((row.indexOf(current) + (isForward ? 1 : -1)) % row.length)
  }
  if (!next) return
  event.preventDefault()
  next.focus({ preventScroll: true })
}

/**
 * @param {object} props
 * @param {string} props.label What the button opens, for a screen reader.
 * @param {string} [props.title] The button's tooltip.
 * @param {string} [props.className] The button's class, from the consumer's module.
 * @param {(menu: {close: Function, reposition: Function}) => React.ReactNode} props.children What the
 *   panel holds. Nothing is rendered until it is first opened, since a conversation holds dozens of
 *   these, and every opening starts it afresh.
 */
export default function ChatMenu({ label, title = label, className, children }) {
  const popoverRef = useRef(null)
  const bodyRef = useRef(null)
  const byKeyRef = useRef(false)
  const [opening, setOpening] = useState(0)

  const enter = useCallback(() => bodyRef.current?.querySelector(ITEM)?.focus({ preventScroll: true }), [])
  const reposition = useCallback(() => popoverRef.current?.reposition(), [])

  const onBeforeToggle = useCallback((event) => {
    if (event.newState === 'open') setOpening((count) => count + 1)
  }, [])

  // Opened with a key, the focus goes in; opened with a pointer, it stays on the button
  const onToggle = useCallback(
    (event) => {
      if (event.newState === 'open' && byKeyRef.current) enter()
      byKeyRef.current = false
    },
    [enter]
  )

  return (
    <NativePopover
      ref={popoverRef}
      placement="bottom-end"
      className={styles.menu}
      onBeforeToggle={onBeforeToggle}
      onToggle={onToggle}
      trigger={
        <button
          type="button"
          className={className}
          aria-label={label}
          aria-haspopup="menu"
          title={title}
          onClick={(event) => {
            byKeyRef.current = event.detail === 0
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown') return
            event.preventDefault()
            if (bodyRef.current?.closest('[popover]')?.matches(':popover-open')) {
              enter()
              return
            }
            byKeyRef.current = true
            popoverRef.current?.open()
          }}
        >
          <DotsThreeIcon size={18} weight="bold" aria-hidden="true" />
        </button>
      }
    >
      {({ close }) => <div ref={bodyRef}>{opening > 0 && <Fragment key={opening}>{children({ close, reposition })}</Fragment>}</div>}
    </NativePopover>
  )
}

/** The list inside a ChatMenu. `onClose` puts the panel away. */
export function MenuList({ ref, label, onClose, children }) {
  return (
    <div
      ref={ref}
      className={styles.menu__list}
      role="menu"
      aria-label={label}
      onKeyDown={(event) => {
        // Tab leaves the menu: the focus goes back to the button first, then on from there
        if (event.key === 'Tab') onClose()
        else walk(event)
      }}
    >
      {children}
    </div>
  )
}

/** One thing to do. With an `href` it is a link, everywhere else a button. */
export function MenuItem({ icon: Icon, label, danger = false, href = null, ...rest }) {
  const Tag = href ? IntentLink : 'button'
  return (
    <Tag
      {...(href ? { href } : { type: 'button' })}
      role="menuitem"
      tabIndex={-1}
      className={clsx(styles.menu__item, danger && styles['menu__item--danger'])}
      {...rest}
    >
      <Icon size={18} aria-hidden="true" />
      {label}
    </Tag>
  )
}
