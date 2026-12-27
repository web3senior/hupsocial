import styles from './Nothing.module.scss'

/**
 * A page of music with nothing on it yet, and the way out.
 * @param {Object} props
 * @param {React.ElementType} props.Icon
 * @param {string} props.title
 * @param {React.ReactNode} props.children What to do about it.
 * @param {React.ReactNode} [props.action] One button, or a few.
 */
export default function Nothing({ Icon, title, children, action }) {
  return (
    <div className={styles.nothing}>
      <Icon size={32} aria-hidden="true" />
      <strong>{title}</strong>
      <p>{children}</p>
      {action && <div className={styles.nothing__ways}>{action}</div>}
    </div>
  )
}
