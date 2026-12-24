'use client'

import { useEffect, useRef, useState } from 'react'
import { PauseIcon, PlayIcon } from '@phosphor-icons/react'
import styles from './page.module.scss'

/** Stops and restarts every elixir animation on the page; the stylesheets read `data-motion`. */
export default function MotionToggle() {
  const [paused, setPaused] = useState(false)
  const button = useRef(null)
  const Icon = paused ? PlayIcon : PauseIcon

  // Sections rest while they are scrolled out of sight.
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) target.toggleAttribute('data-offscreen', !isIntersecting)
    })
    const page = button.current.closest('section').parentElement
    for (const section of page.querySelectorAll('section')) observer.observe(section)
    return () => observer.disconnect()
  }, [])

  return (
    <button
      ref={button}
      type="button"
      className={styles.patrons__motion}
      data-motion={paused ? 'paused' : 'running'}
      aria-label={paused ? 'Play animation' : 'Pause animation'}
      onClick={() => setPaused(!paused)}
    >
      <Icon size={14} weight="fill" aria-hidden="true" />
    </button>
  )
}
