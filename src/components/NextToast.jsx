'use client'

/**
 * @file components/NextToast.jsx
 * @description The app's toasts. `toast(message, type, options)` works from anywhere, in React or not,
 * and gives back a handle that can change the same card later (`update`) or take it away (`dismiss`).
 *
 * It is our own because of dialogs: the stack is a popover that is raised above whatever is open, and
 * the fixed layer of a packaged library would stay behind a dialog's backdrop.
 */

import clsx from 'clsx'
import { leave, morph, rise } from 'cube-motion'
import { isValidElement } from 'react'
import { createRoot } from 'react-dom/client'
import { CheckIcon, ExclamationMarkIcon, InfoIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import styles from './NextToast.module.scss'

const DEFAULT_DURATION = 5000
const DEFAULT_POSITION = 'top-right'
const POSITIONS = new Set(['top-left', 'top-right', 'bottom-left', 'bottom-right'])
const MAX_VISIBLE = 3
// Between the cards while the stack is fanned out
const FAN_GAP_PX = 10
// What a toast has left, at the least, once somebody lets go of the stack
const MIN_REMAINING_MS = 1500
// How far a finger moves before it is a swipe, and how far or how fast the swipe throws the card away
const SWIPE_START_PX = 6
const SWIPE_PX = 56
const SWIPE_SPEED = 0.5

// `error` is what the app says, `danger` is what it is called here
const TYPE_ALIASES = { error: 'danger' }
const kindOf = (type) => TYPE_ALIASES[type] ?? type

const ICONS = {
  success: <CheckIcon weight="bold" />,
  danger: <ExclamationMarkIcon weight="bold" />,
  warning: <WarningIcon weight="bold" />,
  info: <InfoIcon weight="bold" />,
  loading: <Spinner size={20} />,
}
const CLOSE_ICON = <XIcon weight="bold" />

// A `loading` toast stays until its handle changes it or takes it away
const durationOf = (options, kind) => options.duration ?? (kind === 'loading' ? Infinity : DEFAULT_DURATION)

const NOOP_HANDLE = { update: () => false, dismiss: () => {} }

const create = (tag, className) => {
  const node = document.createElement(tag)
  node.className = className
  return node
}

/** What a slot of the card shows: plain text, or a React element with a root of its own. */
const createFace = (content, className) => {
  const node = create('span', className)
  if (!isValidElement(content)) {
    node.textContent = content
    return { node, content, isText: true, dispose: () => {} }
  }
  const root = createRoot(node)
  root.render(content)
  // Later, because a toast can be dismissed while React is rendering
  return { node, content, isText: false, dispose: () => setTimeout(() => root.unmount()) }
}

const isOneLine = ({ node }) => node.offsetHeight < 1.9 * Number.parseFloat(getComputedStyle(node).lineHeight)

/** Changes one face for another. Only a single line of text can turn into the next letter by letter. */
const swapFaces = (outgoing, incoming, { isShown, isLabel = false }) => {
  const clear = () => {
    outgoing.node.remove()
    outgoing.dispose()
  }
  if (!isShown) return clear()
  if (isLabel && !(outgoing.isText && incoming.isText && isOneLine(outgoing) && isOneLine(incoming))) {
    clear()
    return rise(incoming.node)
  }
  return Promise.allSettled(morph(outgoing.node, incoming.node).map(({ finished }) => finished)).then(clear)
}

/**
 * Reads a toast out. An open dialog makes the rest of the page silent as well as inert, so the words
 * have to come from inside it.
 */
const announce = (text, { isUrgent, hasAction }) => {
  if (!text) return
  const words = hasAction ? `${text}. Actions available` : text
  const dialogs = document.querySelectorAll('dialog:modal')
  const speaker = document.activeElement?.closest('dialog:modal') ?? dialogs[dialogs.length - 1] ?? document
  if (speaker.ariaNotify) {
    speaker.ariaNotify(words, { priority: isUrgent ? 'high' : 'normal' })
    return
  }
  // Older browsers read a live region, which has to be in the page before its words are
  const region = create('div', styles['next-toast__voice'])
  region.ariaLive = isUrgent ? 'assertive' : 'polite'
  ;(speaker.body ?? speaker).append(region)
  setTimeout(() => {
    region.textContent = words
  }, 150)
  setTimeout(() => region.remove(), 10_000)
}

/** Above every popover and dialog opened since, unless the focus is in here and would be lost. */
const raise = (container) => {
  if (!container.showPopover || container.contains(document.activeElement)) return
  if (container.matches(':popover-open')) container.hidePopover()
  container.showPopover()
}

// The newest toast (the last child) is in front, and the older ones look out from behind it, as tall
// as it is. While the stack is fanned out each has a row of its own, away from the edge it hangs from.
const restack = (container) => {
  const direction = container.dataset.position?.startsWith('bottom') ? -1 : 1
  const items = [...container.children].filter((item) => !item.classList.contains(styles['toast--leaving'])).reverse()
  let offset = 0
  items.forEach((item, depth) => {
    const card = item.firstElementChild
    const height = card.firstElementChild.offsetHeight + card.offsetHeight - card.clientHeight
    if (depth === 0) container.style.setProperty('--front-height', `${height}px`)
    item.style.setProperty('--own-height', `${height}px`)
    item.style.setProperty('--stack-index', depth)
    item.style.setProperty('--fan-offset', `${direction * offset}px`)
    item.style.zIndex = String(items.length - depth)
    item.classList.toggle(styles['toast--behind'], depth > 0)
    item.classList.toggle(styles['toast--buried'], depth >= MAX_VISIBLE)
    offset += height + FAN_GAP_PX
  })
}

/** What the toasts of one container share: who keeps them from leaving, and where the focus was. */
const createStack = (container) => {
  const toasts = new Map()
  const holds = new Set()
  const rows = new ResizeObserver(() => restack(container))
  let priorFocus = null

  const isHeld = () => holds.size > 0 || document.hidden
  const sync = () => {
    container.classList.toggle(styles['next-toast--fanned'], ['pointer', 'focus', 'tap'].some((reason) => holds.has(reason)))
    toasts.forEach((each) => (isHeld() ? each.pause() : each.resume(MIN_REMAINING_MS)))
  }
  const hold = (reason) => {
    holds.add(reason)
    sync()
  }
  const release = (reason) => {
    if (holds.delete(reason)) sync()
  }

  container.addEventListener('pointerenter', ({ pointerType }) => pointerType === 'mouse' && hold('pointer'))
  container.addEventListener('pointerleave', () => release('pointer'))
  container.addEventListener('focusin', ({ target, relatedTarget }) => {
    if (relatedTarget && !container.contains(relatedTarget)) priorFocus = relatedTarget
    // A click on the close button focuses it too, and must not keep the others open for good
    if (target.matches(':focus-visible')) hold('focus')
  })
  container.addEventListener('focusout', ({ relatedTarget }) => {
    if (!container.contains(relatedTarget)) release('focus')
  })
  container.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    toasts.forEach((each, item) => item.contains(event.target) && each.dismiss())
  })

  return {
    toasts,
    isHeld,
    hold,
    release,
    sync,
    add(item, controls) {
      toasts.set(item, controls)
      container.append(item)
      rows.observe(item.firstElementChild.firstElementChild)
      restack(container)
    },
    /** Out of the stack at once, so the others close up while its card is still fading. */
    drop(item) {
      const hadFocus = item.contains(document.activeElement)
      const isKeyboard = Boolean(item.querySelector(':focus-visible'))
      toasts.delete(item)
      rows.unobserve(item.firstElementChild.firstElementChild)
      restack(container)
      if (hadFocus) {
        const next = isKeyboard ? [...toasts.values()].at(-1) : null
        if (next) next.focus()
        else priorFocus?.focus({ preventScroll: true })
      }
      // No pointer ever leaves a card that is gone
      if (toasts.size === 0) {
        holds.clear()
        sync()
      }
    },
  }
}

const stacks = new WeakMap()
const stackOf = (container) => {
  if (!stacks.has(container)) stacks.set(container, createStack(container))
  bindWindow()
  return stacks.get(container)
}

const contains = (node, { clientX, clientY }) => {
  const { left, right, top, bottom } = node.getBoundingClientRect()
  return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom
}

let isWindowBound = false
const bindWindow = () => {
  if (isWindowBound) return
  isWindowBound = true
  const current = () => document.querySelector('#toast')

  // The toasts wait for somebody who is in another tab, or in their wallet
  document.addEventListener('visibilitychange', () => stacks.get(current())?.sync())

  window.addEventListener('pointerdown', ({ target }) => {
    const container = current()
    if (container && !container.contains(target)) stacks.get(container)?.release('tap')
  })

  // An open dialog makes the toasts inert although they are drawn above it. A click on one would go
  // to the dialog under it, or close that as a click on its backdrop, so it is handed over here.
  window.addEventListener(
    'click',
    (event) => {
      const container = current()
      if (!event.isTrusted || !event.detail || !container?.childElementCount || !document.querySelector('dialog:modal') || container.contains(event.target)) return
      const item = [...container.children].reverse().find((each) => contains(each, event))
      if (!item) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const close = item.querySelector('[data-toast-close]')
      const target = contains(close, event) ? close : item.querySelector('a, button:not([data-toast-close])')
      target?.click()
    },
    true,
  )
}

/** Lets a finger throw a card away: to either side, or toward the edge the stack hangs from. */
const bindSwipe = (item, { container, stack, onThrow }) => {
  let start = null
  let axis = null
  const move = (name, travel) => item.style.setProperty(`--drag-${name}`, `${travel}px`)
  const edge = () => (container.dataset.position?.startsWith('bottom') ? 1 : -1)
  const travelOf = (event) => (axis === 'x' ? event.clientX - start.x : event.clientY - start.y)

  item.addEventListener('pointerdown', (event) => {
    axis = null
    if (event.pointerType === 'mouse' || !event.isPrimary) return
    start = { x: event.clientX, y: event.clientY, at: event.timeStamp }
    stack.hold('press')
  })
  item.addEventListener('pointermove', (event) => {
    if (!start || !event.isPrimary) return
    if (!axis) {
      const [dx, dy] = [Math.abs(event.clientX - start.x), Math.abs(event.clientY - start.y)]
      if (Math.max(dx, dy) < SWIPE_START_PX) return
      axis = dx > dy ? 'x' : 'y'
      item.setPointerCapture(event.pointerId)
      item.classList.add(styles['toast--dragged'])
    }
    const travel = travelOf(event)
    // Away from its edge it only gives a little
    move(axis, axis === 'y' && travel * edge() < 0 ? travel * 0.15 : travel)
  })

  const finish = (event) => {
    if (!start || !event.isPrimary) return
    const travel = axis ? travelOf(event) : 0
    const reach = axis === 'y' ? travel * edge() : Math.abs(travel)
    const isThrown = event.type === 'pointerup' && (reach > SWIPE_PX || (reach > SWIPE_PX / 3 && reach / (event.timeStamp - start.at) > SWIPE_SPEED))
    start = null
    item.classList.remove(styles['toast--dragged'])
    if (axis) move(axis, isThrown ? Math.sign(travel) * (axis === 'x' ? item.offsetWidth : item.offsetHeight) : 0)
    if (isThrown) onThrow()
    stack.release('press')
  }
  item.addEventListener('pointerup', finish)
  item.addEventListener('pointercancel', finish)

  item.addEventListener(
    'click',
    (event) => {
      // The end of a swipe is not a tap on what the finger was on
      if (axis) {
        event.preventDefault()
        event.stopPropagation()
        axis = null
      } else if (event.pointerType === 'touch' && !event.target.closest('a, button')) {
        stack.hold('tap')
      }
    },
    true,
  )
}

/**
 * Shows a toast.
 *
 * @param {string|ReactElement|Function} message A function is given `show` and returns the element to
 *   draw: the toast stays out of sight until `show` is called, for a sentence that waits for a name.
 * @param {'success'|'error'|'warning'|'info'|'loading'|'notification'} [type]
 * @param {number|object} [options] A number is the duration.
 * @param {number} [options.duration] In ms. `loading` stays by default, everything else five seconds.
 * @param {string} [options.href] Where a click on the card goes.
 * @param {Function} [options.onAction] What a click on the card does instead.
 * @param {string} [options.action] A short word for that click, shown as a button ("View").
 * @param {ReactElement} [options.icon] In place of the type's own icon.
 * @param {string} [options.tone] A notification's colour (NotificationToast).
 * @param {string} [options.footer] A quiet second line.
 * @param {string} [options.position]
 * @returns {{ update: (message, type, options) => boolean, dismiss: () => void }} `update` says whether
 *   the toast was still there to be changed.
 */
export const toast = (message, type, options) => {
  const container = document.querySelector('#toast')
  let kind = kindOf(type)
  const firstWords = message || (kind === 'danger' ? 'Something went wrong. Please try again.' : '')
  if (!container || !firstWords) return NOOP_HANDLE

  const stack = stackOf(container)
  const opts = typeof options === 'number' ? { duration: options } : { ...options }
  let duration = durationOf(opts, kind)

  // The same words again are the same toast with its time back, not one more copy of it
  const twin = Number.isFinite(duration) && !opts.onAction && [...stack.toasts.values()].find((each) => each.says(kind, firstWords, opts.href))
  if (twin) return twin.repeat(duration)

  const item = create('div', styles.toast)
  const card = create('div', '')
  const content = create('div', styles.toast__content)
  const row = create('div', styles.toast__row)
  const icon = create('span', styles.toast__icon)
  const label = create('span', styles.toast__label)
  const action = create('span', styles.toast__action)
  const footer = create('p', styles.toast__footer)
  const close = create('button', styles.toast__close)
  const closeFace = createFace(CLOSE_ICON, styles.toast__glyph)
  let body = null
  let labelFace = null
  let iconFace = null
  let timer = null
  let startedAt = 0
  let remaining = duration
  let isGone = false

  icon.ariaHidden = 'true'
  close.type = 'button'
  close.ariaLabel = 'Dismiss'
  close.dataset.toastClose = ''
  close.append(closeFace.node)

  // --- Drawing ---

  const drawLabel = (words) => {
    if (labelFace?.isText && labelFace.content === words) return
    const previous = labelFace
    labelFace = createFace(words, styles.toast__face)
    label.append(labelFace.node)
    if (previous) swapFaces(previous, labelFace, { isShown: item.isConnected, isLabel: true })
  }

  const drawIcon = () => {
    const drawing = kind === 'loading' ? ICONS.loading : (opts.icon ?? ICONS[kind])
    if (drawing === iconFace?.content) return
    const previous = iconFace
    iconFace = drawing ? createFace(drawing, styles.toast__glyph) : null
    if (iconFace) {
      icon.append(iconFace.node)
      row.prepend(icon)
    } else {
      icon.remove()
    }
    if (previous) swapFaces(previous, iconFace ?? previous, { isShown: Boolean(iconFace) && item.isConnected })
  }

  // The whole card is the link: it is stretched over it, with the close button on top
  const drawBody = () => {
    const isLink = Boolean(opts.href || opts.onAction)
    const next = create(opts.href ? 'a' : opts.onAction ? 'button' : 'div', clsx(styles.toast__body, isLink && styles['toast__body--link']))
    if (opts.href) next.setAttribute('href', opts.href)
    else if (opts.onAction) next.type = 'button'
    if (isLink) {
      next.addEventListener('click', () => {
        if (isGone) return
        dismiss()
        opts.onAction?.()
      })
    }
    action.textContent = opts.action ?? ''
    next.append(label, ...(isLink && opts.action ? [action] : []))
    if (body) body.replaceWith(next)
    else row.append(next, close)
    body = next
  }

  const draw = () => {
    card.className = clsx(styles.toast__card, styles[`toast__card--${kind}`], opts.tone && styles[`toast__card--${opts.tone}`])
    drawIcon()
    footer.textContent = opts.footer ?? ''
    if (opts.footer) content.append(footer)
    else footer.remove()
  }

  // An element draws a moment after it is asked to
  const speak = () => setTimeout(() => !isGone && announce(labelFace.node.textContent, { isUrgent: kind === 'danger', hasAction: Boolean(opts.href || opts.onAction) }), 50)

  // --- Time ---

  const pause = () => {
    if (!timer) return
    clearTimeout(timer)
    timer = null
    remaining -= performance.now() - startedAt
  }

  const resume = (atLeast = 0) => {
    if (timer || isGone || !item.isConnected || stack.isHeld() || !Number.isFinite(remaining)) return
    remaining = Math.max(remaining, atLeast)
    startedAt = performance.now()
    timer = setTimeout(dismiss, remaining)
  }

  const restart = () => {
    pause()
    remaining = duration
    resume()
  }

  const dispose = () => {
    item.remove()
    for (const face of [labelFace, iconFace, closeFace]) face?.dispose()
  }

  function dismiss() {
    if (isGone) return
    pause()
    isGone = true
    if (!item.isConnected) {
      dispose()
      return
    }
    item.classList.add(styles['toast--leaving'])
    stack.drop(item)
    Promise.allSettled(leave(card).map(({ finished }) => finished)).then(dispose)
  }

  // --- Handle ---

  const update = (nextWords, nextType, nextOptions) => {
    if (isGone) return false
    const { duration: nextDuration, ...rest } = typeof nextOptions === 'number' ? { duration: nextOptions } : (nextOptions ?? {})
    const wasLink = [opts.href, opts.onAction, opts.action].join()
    Object.assign(opts, rest)
    kind = kindOf(nextType)
    duration = durationOf({ duration: nextDuration }, kind)
    if ([opts.href, opts.onAction, opts.action].join() !== wasLink) drawBody()
    draw()
    if (nextWords != null) drawLabel(nextWords)
    if (item.isConnected) {
      restack(container)
      // A dialog opened since would cover the outcome
      if (kind !== 'loading') raise(container)
      speak()
    }
    restart()
    return true
  }

  const handle = { update, dismiss }

  const show = () => {
    if (isGone || item.isConnected) return
    // A message is only worth a toast to somebody who can look at it now
    if (opts.tone === 'message' && (document.hidden || document.querySelector('dialog[open]'))) {
      dismiss()
      return
    }
    if (POSITIONS.has(opts.position)) container.dataset.position = opts.position
    raise(container)
    stack.add(item, {
      pause,
      resume,
      dismiss,
      focus: () => close.focus({ preventScroll: true }),
      says: (otherKind, words, href) => labelFace.isText && labelFace.content === words && kind === otherKind && opts.href === href,
      repeat: (nextDuration) => {
        duration = nextDuration
        raise(container)
        if (iconFace) rise(iconFace.node)
        speak()
        restart()
        return handle
      },
    })
    rise(card)
    speak()
    resume()
  }

  drawBody()
  draw()
  content.prepend(row)
  card.append(content)
  item.append(card)
  close.addEventListener('click', dismiss)
  bindSwipe(item, { container, stack, onThrow: dismiss })

  const isDeferred = typeof firstWords === 'function'
  drawLabel(isDeferred ? firstWords(show) : firstWords)
  if (!isDeferred) show()

  return handle
}

export default function NextToast({ position = DEFAULT_POSITION }) {
  return (
    <div
      id="toast"
      popover="manual"
      role="region"
      aria-label="Notifications"
      data-position={POSITIONS.has(position) ? position : DEFAULT_POSITION}
      className={styles['next-toast']}
    />
  )
}
