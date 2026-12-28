'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import clsx from 'clsx'
import { lockPageScroll, unlockPageScroll } from '@/lib/scrollLock'
import styles from './NativeDialog.module.scss'

/**
 * Modal counterpart to NativePopover, built on <dialog>.showModal():
 * top-layer rendering plus real modality — click-blocking ::backdrop,
 * inert document, focus trap, and native Esc via the cancel event.
 * The dialog element itself is the content root: pass chrome (size,
 * background, radius) through className, and wire onCancel/onClose
 * through the usual React <dialog> props. `lightDismiss` closes the
 * dialog when the backdrop is clicked; a function is called instead, for
 * a dialog that has to ask first. Opening also locks the page
 * scroller — showModal() makes the document inert but leaves it free
 * to scroll behind the backdrop. `appear` picks the motion: 'rise'
 * (default, fade + 2px lift) or 'zoom' (soft scale-in, scale-out on close).
 * `onExited` fires once the closing animation has finished — unmount
 * from there, not from onClose, or the exit never plays.
 *
 * `onHistoryBack` (opt-in) puts the open dialog on the history stack: opening
 * pushes a same-URL entry, so the browser's Back (or a phone's back gesture)
 * calls this instead of leaving the page underneath — a reader who hits Back
 * on a full-screen sheet expects the sheet to go, not the feed they scrolled.
 * Closing any other way pops the entry again, so history never fills with
 * dead steps. The callback decides what Back means (the composer asks before
 * discarding a draft); if the dialog is still open afterwards, the entry is
 * pushed back so the next Back asks again.
 *
 * Consumer styles: put ONLY `display` under `&[open]`. close() drops the
 * [open] attribute before the exit animation runs; `display` is held through
 * the fade by allow-discrete, but anything else keyed on [open] (flex-direction,
 * gap, width, max-height…) snaps back instantly and the dialog visibly falls
 * apart while fading out. Layout props on the base selector are inert while
 * closed, since the closed dialog is display:none anyway.
 */
const NativeDialog = forwardRef(function NativeDialog(
  { children, className, lightDismiss = false, appear = 'rise', onExited, onHistoryBack, onClick, onPointerDown, ...rest },
  ref
) {
  const dialogRef = useRef(null)
  const onExitedRef = useRef(onExited)
  const onHistoryBackRef = useRef(onHistoryBack)
  useEffect(() => {
    onExitedRef.current = onExited
    onHistoryBackRef.current = onHistoryBack
  })

  // This instance's history entry, while it owns one: { id, onPopState }. Same URL, no url
  // argument — Next's patched pushState copies its own tree state in and dispatches nothing,
  // and stepping back to the page's entry is a traverse to the URL already showing (a no-op).
  const historyRef = useRef(null)
  const disarmHistory = () => {
    const entry = historyRef.current
    if (!entry) return null
    historyRef.current = null
    window.removeEventListener('popstate', entry.onPopState)
    return entry
  }
  const armHistory = () => {
    if (historyRef.current || !onHistoryBackRef.current) return
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    const onPopState = () => {
      // Still on our entry (a forward step onto it, or a nested dialog's entry popping): stay
      if (window.history.state?.hupDialog === id) return
      disarmHistory()
      onHistoryBackRef.current?.()
      if (dialogRef.current?.open) armHistory()
    }
    historyRef.current = { id, onPopState }
    window.history.pushState({ hupDialog: id }, '')
    window.addEventListener('popstate', onPopState)
  }
  // Closed by its own UI: take the entry back off so Back goes where the reader expects. Only
  // when it is still the current one — a real navigation that replaced it must not be undone.
  const releaseHistory = () => {
    const entry = disarmHistory()
    if (entry && window.history.state?.hupDialog === entry.id) window.history.back()
  }

  // This instance's claim on the page-scroll lock. Acquire/release are idempotent per
  // instance, so it never matters which of the release paths below wins the race — the
  // global refcount in scrollLock moves exactly once per open, whatever the close path.
  const lockedRef = useRef(false)
  const acquireLock = () => {
    if (lockedRef.current) return
    lockedRef.current = true
    lockPageScroll()
  }
  const releaseLock = () => {
    if (!lockedRef.current) return
    lockedRef.current = false
    unlockPageScroll()
  }

  // Backdrop events dispatch to the dialog element itself; one whose coordinates
  // fall outside the dialog's box can only have come from the ::backdrop
  const isOnBackdrop = (event) => {
    const el = dialogRef.current
    if (!el || event.target !== el) return false
    const rect = el.getBoundingClientRect()
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
  }

  // Selecting text in a field and letting go beside the dialog also ends in a click on the
  // backdrop. Only a press that began out there as well means to leave.
  const pressedBackdropRef = useRef(false)
  const handlePointerDown = (event) => {
    onPointerDown?.(event)
    pressedBackdropRef.current = isOnBackdrop(event)
  }

  const handleClick = (event) => {
    onClick?.(event)
    if (!lightDismiss || event.defaultPrevented || !pressedBackdropRef.current || !isOnBackdrop(event)) return
    if (typeof lightDismiss === 'function') lightDismiss()
    else dialogRef.current.close()
  }

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        const el = dialogRef.current
        if (!el || el.open) return
        armHistory()
        el.showModal()
        acquireLock()
      },
      close: () => dialogRef.current?.close(),
      isOpen: () => Boolean(dialogRef.current?.open),
    }),
    []
  )

  // Released on the *native* close event, not React's onClose: React re-dispatches close
  // up the component tree, so a nested dialog closing would otherwise release the parent's
  // lock too. Native close doesn't bubble, so one close releases exactly one lock.
  //
  // The cleanup releases unconditionally (not gated on el.open): a consumer that unmounts
  // the dialog from its onClose handler (the composer's mount = open / unmount = close
  // contract) unmounts DURING the close dispatch — React's directly-attached onClose runs
  // first, its sync flush runs this cleanup, and removeEventListener pulls our listener out
  // of the in-flight dispatch before it ever fires, with el.open already false. Only the
  // per-instance flag in releaseLock knows whether this instance still owes an unlock.
  useEffect(() => {
    const el = dialogRef.current
    if (!el) return

    // StrictMode's simulated unmount runs the cleanup below while the dialog stays open,
    // and the replayed open() early-returns on el.open — re-acquire here or a dialog that
    // mounts open (the composer) sits open with the page scroller unlocked in dev.
    if (el.open) acquireLock()

    // onExited waits out the exit transition (opacity/transform plus the backdrop's
    // overlay hold), so a consumer that unmounts on close can do it from onExited and
    // still play the closing animation. getAnimations() flushes style, so the transitions
    // the close just triggered are already in the list; none (reduced support) = at once.
    let alive = true
    const handleNativeClose = () => {
      releaseLock()
      releaseHistory()
      Promise.allSettled(el.getAnimations().map((animation) => animation.finished)).then(() => {
        if (alive && !el.open) onExitedRef.current?.()
      })
    }

    el.addEventListener('close', handleNativeClose)
    return () => {
      alive = false
      el.removeEventListener('close', handleNativeClose)
      releaseLock()
      // StrictMode's simulated unmount leaves the dialog open and in the document: keep the
      // entry, or the async back() would land after the replayed setup and close it. A real
      // unmount has already detached the element.
      if (!(el.isConnected && el.open)) releaseHistory()
    }
  }, [])

  return (
    <dialog ref={dialogRef} className={clsx(styles.dialog, appear === 'zoom' && styles['dialog--zoom'], className)} onPointerDown={handlePointerDown} onClick={handleClick} {...rest}>
      {children}
    </dialog>
  )
})

export default NativeDialog
