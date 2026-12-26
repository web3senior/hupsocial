'use client'

import { useId } from 'react'
import clsx from 'clsx'
import styles from './ChatGate.module.scss'

/**
 * What stands in the card when there is nothing to read yet: what this is, what to do about it, and
 * the button that does it, together in one place. Locked messages, a wallet to connect, an empty
 * inbox and a load that failed all take this one shape.
 *
 * @param {object} props
 * @param {React.ElementType} props.icon A Phosphor icon component.
 * @param {string} props.title
 * @param {React.ReactNode} [props.children] One or two sentences under the title.
 * @param {string|null} [props.error] What went wrong with the last try.
 * @param {{label: string, onClick: Function, disabled?: boolean}|null} [props.action] While it is
 *   `disabled` it keeps the focus, so a dialog it opened can hand it back.
 * @param {{label: string, onClick: Function, disabled?: boolean}|null} [props.aside] The quieter way out.
 * @param {React.ReactNode} [props.note] One more thing worth knowing, small, at the end.
 * @param {boolean} [props.sealed] Draws a conversation behind the icon, closed.
 * @param {boolean} [props.pending] The words are not known yet: they keep their place, unseen.
 * @param {string} [props.className] Layout class from the consumer's module.
 */
export default function ChatGate({
  icon: Icon,
  title,
  children = null,
  error = null,
  action = null,
  aside = null,
  note = null,
  sealed = false,
  pending = false,
  className,
}) {
  const noteId = useId()
  return (
    <div className={clsx(styles.gate, pending && styles['gate--pending'], className)} aria-busy={pending || undefined}>
      <span className={clsx(styles.gate__art, sealed && styles['gate__art--sealed'])} aria-hidden="true">
        {sealed && (
          <>
            <span className={clsx(styles.gate__bubble, styles['gate__bubble--theirs'])} />
            <span className={clsx(styles.gate__bubble, styles['gate__bubble--mine'])} />
            <span className={clsx(styles.gate__bubble, styles['gate__bubble--last'])} />
          </>
        )}
        <span className={styles.gate__icon}>
          <Icon size={26} weight="fill" />
        </span>
      </span>
      <h3 className={styles.gate__title}>{title}</h3>
      {children && <p className={styles.gate__text}>{children}</p>}
      {error && (
        <p className={styles.gate__error} role="alert">
          {error}
        </p>
      )}
      {action && (
        <button
          type="button"
          className={styles.gate__button}
          data-gate-action=""
          onClick={action.disabled ? undefined : action.onClick}
          aria-disabled={action.disabled || undefined}
          aria-describedby={note ? noteId : undefined}
        >
          {action.label}
        </button>
      )}
      {aside && (
        <button
          type="button"
          className={styles.gate__aside}
          onClick={aside.disabled ? undefined : aside.onClick}
          aria-disabled={aside.disabled || undefined}
        >
          {aside.label}
        </button>
      )}
      {note && (
        <p className={styles.gate__note} id={noteId}>
          {note}
        </p>
      )}
    </div>
  )
}
