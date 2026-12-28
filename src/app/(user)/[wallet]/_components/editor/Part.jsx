'use client'

import { useId } from 'react'
import styles from './Part.module.scss'

/**
 * A part of the profile editor under a heading of its own.
 * @param {Object} props
 * @param {string} props.title
 * @param {React.ReactNode} [props.note] A few words at the end of the heading's line.
 * @param {React.ReactNode} [props.action] A button there.
 * @param {React.ReactNode} props.children
 */
export default function Part({ title, note, action, children }) {
  const titleId = useId()

  return (
    <section className={styles.part} aria-labelledby={titleId}>
      <div className={styles.part__head}>
        <h3 id={titleId} className={styles.part__title}>
          {title}
        </h3>
        {note && <span className={styles.part__note}>{note}</span>}
        {action}
      </div>
      {children}
    </section>
  )
}
