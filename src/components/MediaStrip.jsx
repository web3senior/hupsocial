'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import clsx from 'clsx'
import styles from './MediaStrip.module.scss'

// A press only becomes a drag past this distance, so a click on a tile stays a click
const DRAG_THRESHOLD_PX = 4
const MAX_SCROLL_PX_PER_MS = 1.2
const MOVE_ANIMATION = { duration: 180, easing: 'ease-out' }
// Late enough that a screen reader's focus re-announcement doesn't swallow the message
const ANNOUNCE_DELAY_MS = 500

// What one wheel "line" is worth, for the browsers that report lines instead of pixels
const WHEEL_LINE_PX = 16

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const isRtl = (list) => getComputedStyle(list).direction === 'rtl'

/**
 * The composer's sideways strip of attachments, reorderable by its direct children.
 * A tile is dragged by its `data-drag-handle` (touch, pen, mouse) or, with a mouse, by any
 * `data-drag-surface`. Arrow keys on the handle move it one place, and a `data-move="-1|1"`
 * button inside the tile does the same.
 *
 * Tiles stay put while the pointer moves and a line marks the drop spot; the order changes once,
 * on release. Drag state lives in data attributes and inline `translate`, which React never writes,
 * so an upload's progress re-rendering the tiles can't disturb a drag.
 */
export default function MediaStrip({ className, disabled = false, onMove, children }) {
  const listRef = useRef(null)
  const dragRef = useRef(null)
  const announceTimerRef = useRef(null)
  const [announcement, setAnnouncement] = useState('')

  const endDrag = useCallback(() => {
    const drag = dragRef.current
    const list = listRef.current
    if (!drag) return
    dragRef.current = null
    cancelAnimationFrame(drag.frameId)
    window.removeEventListener('keydown', drag.handleKeyDown, true)
    drag.tile.style.translate = ''
    delete drag.tile.dataset.dragging
    document.documentElement.style.cursor = ''
    if (!list) return
    delete list.dataset.dragging
    delete list.dataset.drop
    list.style.removeProperty('--drop-x')
    if (list.hasPointerCapture(drag.pointerId)) list.releasePointerCapture(drag.pointerId)
  }, [])

  useEffect(
    () => () => {
      endDrag()
      clearTimeout(announceTimerRef.current)
    },
    [endDrag]
  )

  const announce = (message) => {
    clearTimeout(announceTimerRef.current)
    setAnnouncement('')
    announceTimerRef.current = setTimeout(() => setAnnouncement(message), ANNOUNCE_DELAY_MS)
  }

  // Runs a layout change and lets every tile travel from where it was painted before it
  const animateChange = (tile, change) => {
    const tiles = [...listRef.current.children]
    const before = new Map(tiles.map((el) => [el, el.getBoundingClientRect().left]))
    change()
    tiles.forEach((el) => el.getAnimations().forEach((animation) => animation.finish()))
    tile.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    tiles.forEach((el) => {
      const offset = before.get(el) - el.getBoundingClientRect().left
      if (Math.abs(offset) > 1) el.animate({ translate: [`${offset}px 0`, '0 0'] }, MOVE_ANIMATION)
    })
  }

  const moveTile = (tile, to) => {
    const total = listRef.current.children.length
    const from = [...listRef.current.children].indexOf(tile)
    if (from < 0 || to < 0 || to >= total || to === from) return
    const focused = tile.contains(document.activeElement) ? document.activeElement : null
    animateChange(tile, () => {
      endDrag()
      flushSync(() => onMove(from, to))
    })
    // Moving the node blurs whatever it held
    focused?.focus({ preventScroll: true })
    announce(`Moved to position ${to + 1} of ${total}`)
  }

  // Content coordinates: offsetLeft ignores the lifted tile's translate and running animations
  const updateDrag = () => {
    const drag = dragRef.current
    const list = listRef.current
    const { tile, clientX, startX, startScroll, contentWidth } = drag
    const rtl = isRtl(list)
    const bounds = list.getBoundingClientRect()

    // Held inside the strip's own content, or the tile would stretch what there is to scroll
    const minLeft = rtl ? list.clientWidth - contentWidth : 0
    const maxLeft = minLeft + contentWidth - tile.offsetWidth
    const left = clamp(tile.offsetLeft + clientX - startX + list.scrollLeft - startScroll, minLeft, maxLeft)
    tile.style.translate = `${left - tile.offsetLeft}px 0`

    const pointer = clamp(clientX, bounds.left, bounds.right) - bounds.left - list.clientLeft + list.scrollLeft
    const tiles = [...list.children]
    const from = tiles.indexOf(tile)
    const isPast = (el) => {
      const middle = el.offsetLeft + el.offsetWidth / 2
      return rtl ? middle < pointer : middle > pointer
    }
    const found = tiles.findIndex(isPast)
    const slot = found < 0 ? tiles.length : found
    drag.to = slot > from ? slot - 1 : slot

    if (drag.to === from) {
      delete list.dataset.drop
      return
    }
    const startEdge = (el) => (rtl ? el.offsetLeft + el.offsetWidth : el.offsetLeft)
    const endEdge = (el) => (rtl ? el.offsetLeft : el.offsetLeft + el.offsetWidth)
    const previous = tiles[slot - 1]
    const next = tiles[slot]
    const x = previous && next ? (endEdge(previous) + startEdge(next)) / 2 : next ? startEdge(next) : endEdge(previous)
    list.style.setProperty('--drop-x', `${clamp(x, minLeft + 2, minLeft + contentWidth - 2)}px`)
    list.dataset.drop = ''
  }

  // Near or past either edge the strip scrolls, faster the further out the pointer is
  const autoScroll = (time) => {
    const drag = dragRef.current
    const list = listRef.current
    if (!drag || !list) return
    const elapsed = Math.min(time - (drag.lastTime ?? time), 50)
    drag.lastTime = time
    const bounds = list.getBoundingClientRect()
    const zone = Math.min(drag.tile.offsetWidth, bounds.width / 3)
    const depth = Math.min(drag.clientX - bounds.left - zone, 0) || Math.max(drag.clientX - bounds.right + zone, 0)
    if (depth) {
      const previous = list.scrollLeft
      list.scrollLeft += clamp(depth / zone, -1.5, 1.5) * (MAX_SCROLL_PX_PER_MS / 1.5) * elapsed
      if (list.scrollLeft !== previous) updateDrag()
    }
    drag.frameId = requestAnimationFrame(autoScroll)
  }

  // A plain mouse wheel only turns vertically, so over the strip it scrolls sideways. At either end
  // the wheel goes back to the composer, and sideways input (trackpad, Shift) is already native.
  // Attached by hand because React's wheel listener is passive and can't hold the page still.
  const handleWheelRef = useRef(null)
  useEffect(() => {
    handleWheelRef.current = (event) => {
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const list = listRef.current
      const previous = list.scrollLeft
      const distance = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * WHEEL_LINE_PX : event.deltaY
      list.scrollLeft += isRtl(list) ? -distance : distance
      if (list.scrollLeft === previous) return
      event.preventDefault()
      if (dragRef.current?.active) updateDrag()
    }
  })

  useEffect(() => {
    const list = listRef.current
    const handleWheel = (event) => handleWheelRef.current(event)
    list.addEventListener('wheel', handleWheel, { passive: false })
    return () => list.removeEventListener('wheel', handleWheel)
  }, [])

  const cancelDrag = () => {
    const drag = dragRef.current
    if (!drag) return
    if (!drag.active) {
      endDrag()
      return
    }
    animateChange(drag.tile, endDrag)
    announce('Move cancelled')
  }

  const handlePointerDown = (event) => {
    if (disabled || dragRef.current || event.button !== 0 || !event.isPrimary) return
    const list = listRef.current
    const isGrab =
      event.target.closest('[data-drag-handle]') ||
      (event.pointerType === 'mouse' && event.target.closest('[data-drag-surface]'))
    const tile = isGrab && [...list.children].find((el) => el.contains(event.target))
    if (!tile || list.children.length < 2) return

    // Hidden from the composer underneath, which would take Esc as its own close
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      cancelDrag()
    }
    dragRef.current = {
      tile,
      pointerId: event.pointerId,
      startX: event.clientX,
      clientX: event.clientX,
      startScroll: list.scrollLeft,
      contentWidth: list.scrollWidth,
      active: false,
      to: null,
      frameId: 0,
      handleKeyDown,
    }
    window.addEventListener('keydown', handleKeyDown, true)
    // Held by the strip, not the tile: the tile's node moves on release, which drops capture
    list.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    drag.clientX = event.clientX
    if (!drag.active) {
      if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD_PX) return
      drag.active = true
      drag.tile.dataset.dragging = ''
      listRef.current.dataset.dragging = ''
      document.documentElement.style.cursor = 'grabbing'
      drag.frameId = requestAnimationFrame(autoScroll)
    }
    updateDrag()
  }

  const handlePointerUp = (event) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (!drag.active) {
      endDrag()
      return
    }
    const from = [...listRef.current.children].indexOf(drag.tile)
    if (disabled || drag.to === null || drag.to === from) animateChange(drag.tile, endDrag)
    else moveTile(drag.tile, drag.to)
  }

  const handlePointerLost = (event) => {
    if (dragRef.current?.pointerId === event.pointerId) cancelDrag()
  }

  // Keeps the caret in the editor, and stops a mouse drag from selecting text on its way
  const handleMouseDown = (event) => {
    if (event.target.closest('[data-drag-handle], [data-drag-surface]')) event.preventDefault()
  }

  const stepTile = (target, step) => {
    const tiles = [...listRef.current.children]
    const index = tiles.findIndex((el) => el.contains(target))
    if (index >= 0) moveTile(tiles[index], index + step)
  }

  const handleKeyDown = (event) => {
    if (disabled || dragRef.current || !event.target.closest('[data-drag-handle]')) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.key === 'ArrowRight' ? 1 : -1
    stepTile(event.target, isRtl(listRef.current) ? -step : step)
  }

  const handleClick = (event) => {
    const button = event.target.closest('[data-move]')
    if (button && !disabled) stepTile(button, Number(button.dataset.move))
  }

  return (
    <>
      <div
        ref={listRef}
        className={clsx(styles.mediaStrip, className)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerLost}
        onLostPointerCapture={handlePointerLost}
        onMouseDown={handleMouseDown}
        onKeyDown={handleKeyDown}
        onClick={handleClick}
      >
        {children}
      </div>
      <span className={styles.mediaStrip__status} role="status">
        {announcement}
      </span>
    </>
  )
}
