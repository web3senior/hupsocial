import { useId } from 'react'
import clsx from 'clsx'
import styles from './Choices.module.scss'

/**
 * One of a few, all of them in sight. Radio buttons underneath, so the arrow keys and screen readers
 * know them.
 * @param {Object} props
 * @param {string} props.label
 * @param {string} props.name
 * @param {{ id: string, label: string }[]} props.choices
 * @param {string} props.value
 * @param {(id: string) => void} props.onChange
 * @param {string} [props.error]
 */
export default function Choices({ label, name, choices, value, onChange, error }) {
  const errorId = useId()
  return (
    <fieldset className={styles.choices} aria-describedby={error ? errorId : undefined}>
      <legend>{label}</legend>
      <div className={styles.choices__row}>
        {choices.map((choice) => (
          <label key={choice.id} className={clsx(styles.choice, choice.id === value && styles['choice--on'])}>
            <input type="radio" name={name} value={choice.id} checked={choice.id === value} onChange={() => onChange(choice.id)} />
            {choice.label}
          </label>
        ))}
      </div>
      {error && (
        <p id={errorId} className={styles.choices__error}>
          {error}
        </p>
      )}
    </fieldset>
  )
}
