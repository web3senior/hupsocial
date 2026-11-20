'use client'

import clsx from 'clsx'
import { ArrowLeftIcon } from '@phosphor-icons/react'
import styles from './DialogHeader.module.scss'

/**
 * The one modal header: centered title, plain-text dismiss button on the left — the NewPost
 * composer's pattern, extracted so every NativeDialog modal shares identical placement,
 * typography, and behavior instead of each one drifting on its own.
 * `actions` (optional) renders into the right-hand grid cell. `compact` trims the height and
 * title size for form dialogs (community create/modify, member management) where the header is
 * a label over a long form rather than the composer's headline.
 * `back` swaps the text dismiss for a back arrow, for sheets that read as a step away from the
 * page under them (the reply composer opened from a post) rather than a task to cancel.
 */
export default function DialogHeader({ title, onCancel, cancelLabel = 'Cancel', actions = null, compact = false, back = false }) {
  return (
    <header className={clsx(styles.header, compact && styles['header--compact'])}>
      {back ? (
        <button type="button" className={clsx(styles.header__cancel, styles['header__cancel--back'])} onClick={onCancel} aria-label="Back" title="Back">
          <ArrowLeftIcon size={22} aria-hidden="true" />
        </button>
      ) : (
        <button type="button" className={styles.header__cancel} onClick={onCancel}>
          {cancelLabel}
        </button>
      )}
      <h2 className={styles.header__title}>{title}</h2>
      {actions && <div className={styles.header__actions}>{actions}</div>}
    </header>
  )
}
