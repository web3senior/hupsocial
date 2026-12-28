'use client'

import { useCallback, useRef, useState } from 'react'

/**
 * State that can be read back the moment it is set.
 *
 * State shows after the next render. A scroll listener that marks a page as on its way, then looks
 * again one frame later, still finds the old mark and asks for the same page a second time. The ref
 * changes at once: code that guards itself reads the ref, the screen reads the state.
 *
 * @template T
 * @param {T | (() => T)} initial As in useState.
 * @returns {[T, (next: T) => void, { readonly current: T }]} The state, its setter and the ref. The
 *   setter takes the next value, not an updater function.
 */
export function useStateRef(initial) {
  const [value, setValue] = useState(initial)
  const ref = useRef(value)

  const set = useCallback((next) => {
    ref.current = next
    setValue(next)
  }, [])

  return [value, set, ref]
}
