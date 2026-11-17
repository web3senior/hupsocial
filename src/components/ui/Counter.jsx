'use client'

import { useState } from 'react'
import clsx from 'clsx'
import styles from './Counter.module.scss'

/**
 * Animated counter value for footer action buttons.
 * Renders statically on mount and plays the slide-up animation only when the
 * value changes afterwards — a remount (e.g. the detail page's Suspense swap)
 * must not replay every counter's entry animation.
 * @param {Object} props
 * @param {number} props.value Raw count driving change detection and the span key.
 * @param {React.ReactNode} [props.children] Formatted display; defaults to the raw value.
 */
export const Counter = ({ value, children }) => {
  // Flips once the value first moves off the one this instance mounted with, and stays set: a
  // countdown that comes back round to its mount value still slides in
  const [mountValue] = useState(value)
  const [changed, setChanged] = useState(false)
  if (!changed && value !== mountValue) setChanged(true)

  return (
    // data-counter: the hook "Show metrics" hides in a copied picture of a post
    <div className={styles.counterWrapper} data-counter>
      <span key={value} className={clsx(styles.counterNumber, changed && styles.counterNumberEnter)} data-enter={changed || undefined}>
        {children ?? value}
      </span>
    </div>
  )
}

export default Counter
