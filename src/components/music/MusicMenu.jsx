'use client'

/**
 * @file components/music/MusicMenu.jsx
 * @description The ⋯ menu of a song, an album or an artist. On a computer it is a small panel at the
 * button, or at the pointer after a right click, that the arrow keys move through. On a phone it is a
 * sheet from the bottom.
 */

import { createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { DotsThreeIcon, XIcon } from '@phosphor-icons/react'
import DialogSheet, { DOCKED_SHEET_QUERY } from '@/components/ui/DialogSheet'
import NativePopover from '@/components/ui/NativePopover'
import SongCover from './SongCover'
import styles from './MusicMenu.module.scss'

const Host = createContext({ isSheet: false, shut: () => {} })

const isPhone = () => window.matchMedia(DOCKED_SHEET_QUERY).matches
const stop = (event) => event.stopPropagation()
const rowsOf = (menu) => [...menu.querySelectorAll('[role="menuitem"]')]

// Where the keyboard begins in a menu that opens
const FIRST = (menu) => rowsOf(menu)[0]
const LAST = (menu) => rowsOf(menu).at(-1)
const ITSELF = (menu) => menu

/**
 * One line of the menu: a button, or a link when it has an `href`. A press closes the menu first.
 * @param {Object} props
 * @param {React.ElementType} props.Icon
 * @param {string} props.label
 * @param {string} [props.href]
 * @param {() => void} [props.onPress]
 * @param {boolean} [props.on] What it switches is on.
 * @param {boolean} [props.danger]
 */
export function MenuRow({ Icon, label, href, onPress, on = false, danger = false }) {
  const { isSheet, shut } = useContext(Host)
  const Row = href ? Link : 'button'
  return (
    <Row
      className={clsx(styles.menu__row, isSheet && styles['menu__row--large'], on && styles['menu__row--on'], danger && styles['menu__row--danger'])}
      onClick={() => {
        shut()
        onPress?.()
      }}
      {...(href ? { href } : { type: 'button' })}
      {...(!isSheet && {
        role: 'menuitem',
        tabIndex: -1,
        // The arrow keys go on from where the mouse is
        onPointerMove: ({ pointerType, currentTarget }) => pointerType === 'mouse' && currentTarget.focus({ preventScroll: true }),
      })}
    >
      <Icon size={isSheet ? 22 : 18} weight={on ? 'fill' : 'regular'} aria-hidden="true" />
      <span>{label}</span>
    </Row>
  )
}

/** Lines that belong together. */
export function MenuGroup({ children }) {
  const { isSheet } = useContext(Host)
  return isSheet ? <DialogSheet.Group>{children}</DialogSheet.Group> : <div className={styles.menu__group}>{children}</div>
}

/**
 * The button and its menu. `ref.openAt(event)` is for the onContextMenu of what the menu is about.
 * @param {Object} props
 * @param {string} props.title What it is about.
 * @param {string} props.line A few words more about it, for the phone's sheet.
 * @param {Object} props.cover Its picture there, as SongCover takes it.
 * @param {boolean} [props.round] An artist's picture.
 * @param {React.ReactNode} props.children MenuGroup each. They are first made when the menu opens.
 * @param {string} [props.placement]
 * @param {string} [props.className]
 */
const MusicMenu = forwardRef(function MusicMenu({ title, line, cover, round = false, children, placement = 'bottom-end', className }, ref) {
  const label = `More about ${title}`
  const popover = useRef(null)
  const panel = useRef(null)
  const sheet = useRef(null)
  const isOpen = useRef(false)
  // Set for a menu the keyboard goes into; after a press of the mouse it stays on the button
  const entrance = useRef(null)
  // A list has many menus, and most are never opened
  const [isNeeded, setNeeded] = useState(false)
  const [sheetOpenings, setSheetOpenings] = useState(0)

  const openSheet = () => setSheetOpenings((count) => count + 1)

  useEffect(() => {
    if (sheetOpenings) sheet.current.open()
  }, [sheetOpenings])

  const prepare = useCallback(() => setNeeded(true), [])

  const settle = useCallback(({ newState }) => {
    isOpen.current = newState === 'open'
    const find = entrance.current
    entrance.current = null
    // The panel is out of sight until it has its place, and what is out of sight takes no focus
    if (isOpen.current && find) requestAnimationFrame(() => find(panel.current)?.focus({ preventScroll: true }))
  }, [])

  const press = (event) => {
    if (isPhone()) {
      // Instead of the panel, which the button opens by itself
      event.preventDefault()
      openSheet()
    } else if (!event.detail) entrance.current = FIRST
  }

  const pressKey = (event) => {
    if (event.key === 'Tab') popover.current.close()
    const find = { ArrowDown: FIRST, ArrowUp: LAST }[event.key]
    if (!find) return
    event.preventDefault()
    if (isPhone()) openSheet()
    else if (isOpen.current) find(panel.current).focus()
    else {
      entrance.current = find
      popover.current.open()
    }
  }

  const moveKey = (event) => {
    // On to what comes after the button
    if (event.key === 'Tab') return popover.current.close()
    const rows = rowsOf(event.currentTarget)
    const at = rows.indexOf(document.activeElement)
    const next = { ArrowDown: at + 1, ArrowUp: at < 1 ? rows.length - 1 : at - 1, Home: 0, End: rows.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    rows[next % rows.length].focus()
  }

  useImperativeHandle(
    ref,
    () => ({
      openAt: (event) => {
        const inner = event.target.closest('[popover], dialog')
        const isPointer = event.button === 2 || event.ctrlKey || event.nativeEvent.pointerType === 'touch'
        // On the menu itself, and with Shift, the browser's own menu opens
        if ((inner && event.currentTarget.contains(inner)) || (isPointer && event.shiftKey)) return
        event.preventDefault()
        if (isPhone()) return openSheet()

        const point = { x: event.clientX, y: event.clientY }
        const open = () => {
          entrance.current = isPointer ? ITSELF : FIRST
          if (isPointer) popover.current?.openAt(point)
          else popover.current?.open()
        }
        if (!event.buttons) return open()
        // On a Mac this comes with the button still down, and letting go of it would close the menu
        const waiting = new AbortController()
        const letGo = () => {
          waiting.abort()
          setTimeout(open)
        }
        window.addEventListener('pointerup', letGo, { signal: waiting.signal })
        window.addEventListener('pointercancel', letGo, { signal: waiting.signal })
      },
    }),
    [],
  )

  return (
    <>
      <NativePopover
        ref={popover}
        placement={placement}
        className={styles.panel}
        onBeforeToggle={prepare}
        onToggle={settle}
        trigger={
          <button type="button" className={clsx(styles.trigger, className)} onClick={press} onKeyDown={pressKey} aria-haspopup="menu" aria-label={label} title="More">
            <DotsThreeIcon size={22} weight="bold" aria-hidden="true" />
          </button>
        }
      >
        <div ref={panel} role="menu" aria-label={label} tabIndex={-1} className={styles.menu} onKeyDown={moveKey}>
          {isNeeded && <Host value={{ isSheet: false, shut: () => popover.current.close() }}>{children}</Host>}
        </div>
      </NativePopover>

      {sheetOpenings > 0 && (
        // It may stand in another sheet, which must not go down or close with it
        <DialogSheet ref={sheet} lightDismiss aria-label={label} onClick={stop} onTouchStart={stop} onClose={stop} onCancel={stop}>
          <header className={styles.head}>
            <SongCover song={cover} className={clsx(styles.head__cover, round && styles['head__cover--round'])} />
            <div className={styles.head__words}>
              <strong>{title}</strong>
              <span>{line}</span>
            </div>
            <button type="button" className={styles.head__close} onClick={() => sheet.current.close()} aria-label="Close">
              <XIcon size={18} weight="bold" aria-hidden="true" />
            </button>
          </header>
          <DialogSheet.Body>
            <Host value={{ isSheet: true, shut: () => sheet.current.close() }}>{children}</Host>
          </DialogSheet.Body>
        </DialogSheet>
      )}
    </>
  )
})

export default MusicMenu
