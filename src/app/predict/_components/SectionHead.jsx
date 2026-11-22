'use client'

import clsx from 'clsx'
import styles from './SectionHead.module.scss'

/**
 * A panel's header bar on /predict: an icon and a bold title on the left, small icon actions on
 * the right.
 * @param {Object} props
 * @param {string} props.id Id for the title, for the panel's aria-labelledby
 * @param {import('react').ReactNode} props.icon
 * @param {string} props.title
 * @param {import('react').ReactNode} [props.children] The right-hand actions
 */
export default function SectionHead({ id, icon, title, children }) {
  return (
    <header className={styles.head}>
      <h2 className={styles.head__title}>
        <span className={styles.head__icon} aria-hidden="true">
          {icon}
        </span>
        <span id={id}>{title}</span>
      </h2>
      {children && <div className={styles.head__actions}>{children}</div>}
    </header>
  )
}

/** A square icon button for a SectionHead's actions. */
export function HeadAction({ label, active = false, onClick, children }) {
  return (
    <button type="button" className={clsx(styles.head__action, active && styles['head__action--active'])} onClick={onClick} aria-label={label} title={label} aria-pressed={active || undefined}>
      {children}
    </button>
  )
}
