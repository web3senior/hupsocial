'use client'

import { cloneElement, Fragment, useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { CheckIcon } from '@phosphor-icons/react'
import { MENU_ITEM, walkMenu } from '@/lib/menuKeys'
import NativePopover from './NativePopover'
import styles from './Menu.module.scss'

/**
 * A button and the small menu it opens. Opened with a key the focus goes in, to the chosen row if
 * there is one; opened with a pointer it stays on the button. Nothing inside is rendered until it
 * is first opened, since a feed holds dozens of these, and every opening starts it afresh.
 *
 * <MenuPopover trigger={<button …/>}>
 *   {({ close }) => (
 *     <Menu label="Manage folder" onClose={close}>
 *       <MenuItem icon={PencilSimpleIcon} onClick={…}>Rename</MenuItem>
 *     </Menu>
 *   )}
 * </MenuPopover>
 *
 * @param {React.ReactElement} props.trigger The button, or a Tooltip around one. Its click and key
 *   handlers are the menu's.
 * @param {string} [props.placement]
 * @param {(event: ToggleEvent) => void} [props.onBeforeToggle] `preventDefault()` keeps it shut.
 * @param {string} [props.className] For the panel. `--menu-width` sets its width.
 * @param {(menu: {close: Function}) => React.ReactNode} props.children
 */
export function MenuPopover({ trigger, placement, onBeforeToggle, className, children }) {
  const popoverRef = useRef(null)
  const bodyRef = useRef(null)
  const byKeyRef = useRef(false)
  const [opening, setOpening] = useState(0)

  // Rows that arrive or a view that changes make the panel taller or shorter, and it hangs above
  // its button as often as below. An observer answers before the frame is painted.
  useEffect(() => {
    if (!opening) return undefined
    const observer = new ResizeObserver(() => popoverRef.current?.reposition())
    observer.observe(bodyRef.current)
    return () => observer.disconnect()
  }, [opening])

  const enter = useCallback(() => {
    const row = bodyRef.current?.querySelector('[aria-checked="true"]') ?? bodyRef.current?.querySelector(MENU_ITEM)
    row?.focus({ preventScroll: true })
  }, [])

  const handleBeforeToggle = useCallback(
    (event) => {
      onBeforeToggle?.(event)
      if (event.newState === 'open' && !event.defaultPrevented) setOpening((count) => count + 1)
    },
    [onBeforeToggle]
  )

  const handleToggle = useCallback(
    (event) => {
      if (event.newState === 'open') {
        showChosen(bodyRef.current)
        if (byKeyRef.current) enter()
      }
      byKeyRef.current = false
    },
    [enter]
  )

  return (
    <NativePopover
      ref={popoverRef}
      placement={placement}
      className={clsx(styles.panel, className)}
      onBeforeToggle={handleBeforeToggle}
      onToggle={handleToggle}
      trigger={
        <MenuTrigger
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
          {trigger}
        </MenuTrigger>
      }
    >
      {({ close }) => (
        // data-menu-panel: a post's action row styles every button in it, and this is where that stops
        <div ref={bodyRef} data-menu-panel>
          {opening > 0 && <Fragment key={opening}>{children({ close })}</Fragment>}
        </div>
      )}
    </NativePopover>
  )
}

/* Stands between the popover and the button, as a Tooltip can: what the popover adds passes through */
function MenuTrigger({ children, ...rest }) {
  return cloneElement(children, { ...rest, style: children.props.style, 'aria-haspopup': 'menu' })
}

/* A long list opens with the chosen row in sight. It scrolls on its own: scrollIntoView would take
   the page along, since the panel is not in its place yet. */
function showChosen(body) {
  const row = body?.querySelector('[aria-checked="true"]')
  const rows = row?.parentElement
  if (rows) rows.scrollTop = row.offsetTop - (rows.clientHeight - row.offsetHeight) / 2
}

/** The rows. `onClose` puts the panel away. */
export function Menu({ label, onClose, children }) {
  return (
    <div
      className={styles.menu}
      role="menu"
      aria-label={label}
      onKeyDown={(event) => {
        // Tab leaves the menu: the focus goes back to the button first, then on from there
        if (event.key === 'Tab') onClose()
        else walkMenu(event)
      }}
    >
      {children}
    </div>
  )
}

/** Rows that belong together, with a line above them unless they come first. A `label` heads them. */
export function MenuGroup({ label, children }) {
  return (
    <div className={styles.menu__group} role="group" aria-label={label}>
      {label && (
        <p className={styles.menu__heading} aria-hidden="true">
          {label}
        </p>
      )}
      <div className={styles.menu__rows}>{children}</div>
    </div>
  )
}

/**
 * One row. With `checked` given it is one of a set of choices, and the chosen one wears a check.
 * @param {Function} props.icon A Phosphor icon.
 * @param {boolean} [props.checked]
 * @param {boolean} [props.danger] For what takes something away.
 * @param {React.ReactNode} [props.meta] A quiet figure at the end of the row.
 */
export function MenuItem({ icon: Icon, checked, danger = false, meta, children, ...rest }) {
  const isChoice = checked !== undefined

  return (
    <button
      type="button"
      role={isChoice ? 'menuitemradio' : 'menuitem'}
      aria-checked={checked}
      tabIndex={-1}
      className={clsx(styles.item, danger && styles['item--danger'])}
      {...rest}
    >
      <Icon className={styles.item__icon} size={20} weight={checked ? 'fill' : 'regular'} aria-hidden="true" />
      <span className={styles.item__label}>{children}</span>
      {checked ? <CheckIcon size={16} weight="bold" aria-hidden="true" /> : meta !== undefined && <span className={styles.item__meta}>{meta}</span>}
    </button>
  )
}
