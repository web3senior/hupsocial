'use client'

import { useState } from 'react'
import CountdownDigit from './CountdownDigit'
import styles from './UpDownBoard.module.scss'

/** Keep punctuation still and align digit identity from the decimal end. */
export default function RollingPrice({ text, value }) {
  const [movement, setMovement] = useState({ value, direction: 'up' })

  if (movement.value !== value) {
    setMovement({ value, direction: value < movement.value ? 'down' : 'up' })
  }

  return (
    <span className={styles.updown__rollingPrice} aria-label={text}>
      <span className={styles.updown__rollingPrice} aria-hidden="true">
        {Array.from(text).map((character, index) => (
          /[0-9]/.test(character)
            ? <CountdownDigit key={text.length - index} value={character} direction={movement.direction} />
            : <span key={text.length - index}>{character}</span>
        ))}
      </span>
    </span>
  )
}
