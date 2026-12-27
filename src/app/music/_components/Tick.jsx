import { useId } from 'react'
import styles from './Tick.module.scss'

/**
 * Something a person says about their song by ticking it.
 * @param {Object} props
 * @param {string} props.name
 * @param {boolean} props.checked
 * @param {(checked: boolean) => void} props.onChange
 * @param {React.ReactNode} props.children What they say.
 * @param {string} [props.hint]
 * @param {string} [props.error]
 */
export default function Tick({ name, checked, onChange, children, hint, error }) {
  const id = useId()
  const about = error || hint
  return (
    <div className={styles.tick}>
      <label>
        <input type="checkbox" name={name} checked={checked} onChange={(event) => onChange(event.target.checked)} aria-describedby={about ? id : undefined} aria-invalid={Boolean(error) || undefined} />
        <span>{children}</span>
      </label>
      {about && (
        <p id={id} data-error={error ? '' : undefined}>
          {about}
        </p>
      )}
    </div>
  )
}
