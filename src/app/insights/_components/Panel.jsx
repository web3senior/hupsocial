'use client'

import { useId } from 'react'
import clsx from 'clsx'
import InfoHint from '@/components/ui/InfoHint'
import styles from './Panel.module.scss'

/**
 * One block of the Insights page: a title, a line saying what it shows, and the thing itself.
 * @param {Object} props
 * @param {React.ReactNode} props.title
 * @param {string} [props.hintLabel] What the info dot is about, when the title is more than a name.
 * @param {React.ReactNode} [props.hint] What the numbers count, behind an info dot by the title.
 * @param {React.ReactNode} props.intro
 * @param {React.ReactNode} [props.action] A control at the far end of the title row.
 * @param {string} [props.className]
 * @param {Object} [props.style]
 */
export default function Panel({ title, hintLabel = title, hint, intro, action, className, style, children }) {
  const titleId = useId()

  return (
    <section className={clsx(styles.panel, className)} style={style} aria-labelledby={titleId}>
      <header className={styles.panel__header}>
        <div className={styles.panel__heading}>
          <h2 id={titleId} className={styles.panel__title}>
            {title}
            {hint && <InfoHint label={hintLabel}>{hint}</InfoHint>}
          </h2>
          <p className={styles.panel__intro}>{intro}</p>
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}
