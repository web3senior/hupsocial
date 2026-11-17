'use client'

import { useState } from 'react'
import clsx from 'clsx'
import styles from './UpDownBoard.module.scss'

/** Roll two crisp digits together, keeping brightness constant throughout a tick. */
export default function CountdownDigit({ value, direction = 'down' }) {
  const [digits, setDigits] = useState({ value, previous: null, direction })

  if (digits.value !== value) {
    setDigits({ value, previous: digits.value, direction })
  }

  return (
    <span className={styles.updown__clockDigit}>
      <span
        key={digits.value}
        className={clsx(
          styles.updown__clockTrack,
          digits.previous !== null && styles['updown__clockTrack--rolling'],
          digits.direction === 'down' && styles['updown__clockTrack--down'],
        )}
      >
        {digits.previous !== null && digits.direction !== 'down' && <span className={styles.updown__clockFace}>{digits.previous}</span>}
        <span className={styles.updown__clockFace}>{digits.value}</span>
        {digits.previous !== null && digits.direction === 'down' && <span className={styles.updown__clockFace}>{digits.previous}</span>}
      </span>
    </span>
  )
}
