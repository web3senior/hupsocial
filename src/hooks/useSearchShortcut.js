'use client'

import { useEffect, useEffectEvent } from 'react'
import { toggleSearch } from '@/lib/searchDialog'

const isApplePlatform = () => /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform)

/**
 * The shortcut as this device writes it: `keys` for the visible hint, `aria` for
 * aria-keyshortcuts. Reads the browser, so call it only once mounted.
 */
export const getSearchShortcut = () => (isApplePlatform() ? { keys: ['⌘', 'K'], aria: 'Meta+K' } : { keys: ['Ctrl', 'K'], aria: 'Control+K' })

/**
 * ⌘K / Ctrl+K opens the search popup, and closes it again. It works while typing too: the popup
 * leaves the page as it was, and closing it puts the cursor back.
 * @param {boolean} isEnabled Pass false wherever the hint for it is not on screen to be learned.
 */
export const useSearchShortcut = (isEnabled) => {
  const onKeyDown = useEffectEvent((event) => {
    // The letter on Latin layouts, the key's position on the ones that type another script there.
    // Optional, since picking an autofill suggestion in Chrome fires a keydown with no key at all.
    if (event.key?.toLowerCase() !== 'k' && event.code !== 'KeyK') return
    const hasModifier = isApplePlatform() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    if (!hasModifier || event.altKey || event.shiftKey || event.defaultPrevented) return
    // Any other modal (the composer, a wallet prompt) keeps the screen to itself
    if (document.querySelector('dialog:modal:not([data-search-dialog])')) return

    // Before the repeat check: a held key would otherwise reach the browser's own Ctrl+K
    event.preventDefault()
    if (!event.repeat) toggleSearch()
  })

  useEffect(() => {
    if (!isEnabled) return undefined
    const handleKeyDown = (event) => onKeyDown(event)
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isEnabled])
}
