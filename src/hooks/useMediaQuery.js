'use client'

import { useCallback, useSyncExternalStore } from 'react'

/**
 * Whether a media query matches, kept live. Read through useSyncExternalStore, so a window resized
 * across the breakpoint re-renders every reader in the same commit. The server has no viewport and
 * answers false; the browser's own answer follows straight after hydration.
 * @param {string} query A media query, e.g. '(min-width: 1024px)'.
 * @returns {boolean}
 */
export default function useMediaQuery(query) {
  const subscribe = useCallback(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    [query]
  )

  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false
  )
}
