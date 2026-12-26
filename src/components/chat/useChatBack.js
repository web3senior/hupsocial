'use client'

/**
 * @file components/chat/useChatBack.js
 * @description Makes Back work inside the chat on a phone, where the open chat covers the page.
 *
 * While it is open, one entry marked `hupChat` sits on the history stack above the page's own. Back
 * then closes what is on screen instead of leaving the page nobody can see: a dialog first, then the
 * open conversation, then the chat. A profile opened from a name in the chat goes on top of that
 * entry, so Back from the profile lands on it again and the chat reopens where it was.
 *
 * Desktop never gets an entry: the card sits beside the page there and covers nothing.
 */

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

const isChatEntry = () => Boolean(window.history.state?.hupChat)

/* Closes the dialog on top the way Escape does, so one with a reason to stay (a signature on its way)
   can. Left open in a chat that was put away, it would block the page without being seen. */
const closeTopDialog = () => {
  const open = [...document.querySelectorAll('dialog:modal')]
  const top = open.find((dialog) => dialog.contains(document.activeElement)) ?? open.at(-1)
  if (!top) return false
  if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close()
  return true
}

// Same URL, and the router's own state carried over: Next reloads the page on an entry without it
const pushChatEntry = () => window.history.pushState({ ...window.history.state, hupChat: true }, '')

/**
 * @param {object} options
 * @param {boolean} options.enabled Whether the open chat covers the page (a phone, not a framed room).
 * @param {boolean} options.isOpen
 * @param {() => boolean} options.onBack Closes one step; true while the chat is still open after it.
 * @param {() => void} options.onReturn Reopens the chat, on the way back from a page opened in it.
 * @param {() => void} options.onLeave Puts the chat away because a link in it was followed.
 * @returns {{onClickCapture?: Function}} Props for the chat's own element.
 */
export function useChatBack({ enabled, isOpen, onBack, onReturn, onLeave }) {
  const pathname = usePathname()
  const latest = useRef({})
  useEffect(() => {
    latest.current = { isOpen, onBack, onReturn, onLeave }
  })

  // --- The chat's own entry ---

  const releaseTimer = useRef(0)
  useEffect(() => {
    if (!enabled || !isOpen) return undefined
    window.clearTimeout(releaseTimer.current)
    if (!isChatEntry()) pushChatEntry()
    return () => {
      // Closed by its own button: the entry goes too, or Back would have a dead step. After a
      // moment, so a chat that reopens at once keeps the entry it already has
      releaseTimer.current = window.setTimeout(() => {
        if (isChatEntry()) window.history.back()
      })
    }
  }, [enabled, isOpen])

  useEffect(() => {
    if (!enabled) return undefined
    const onPopState = () => {
      const { isOpen: open, onBack: back, onReturn: reopen } = latest.current
      if (isChatEntry()) {
        if (!open) reopen()
        return
      }
      if (open && (closeTopDialog() || back())) pushChatEntry()
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [enabled])

  // --- Links followed from the chat ---

  const leavingRef = useRef(false)
  useEffect(() => {
    if (!leavingRef.current) return
    leavingRef.current = false
    latest.current.onLeave()
  }, [pathname])

  if (!enabled || !isOpen) return {}
  return {
    onClickCapture: (event) => {
      const link = event.target.closest?.('a[href]')
      if (!link || link.target === '_blank' || link.origin !== window.location.origin) return
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (link.pathname !== window.location.pathname) {
        // Put away once the new page is up, so its entry is the one on top
        leavingRef.current = true
        return
      }
      // Already the page underneath: showing it is all there is to do
      event.preventDefault()
      event.stopPropagation()
      onLeave()
    },
  }
}
