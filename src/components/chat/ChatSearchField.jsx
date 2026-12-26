'use client'

import { useImperativeHandle, useRef } from 'react'
import clsx from 'clsx'
import { MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import styles from './ChatSearchField.module.scss'

const MAX_CHARS = 100

/**
 * The chat's one search box: over the room's messages, and over conversations and people.
 *
 * @param {object} props
 * @param {React.Ref<HTMLInputElement>} [props.ref]
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {string} props.label What it searches, for a screen reader; the placeholder too unless one is given.
 * @param {string} [props.placeholder]
 * @param {Function} [props.onKeyDown]
 * @param {string} [props.className] Layout class from the consumer's module.
 */
export default function ChatSearchField({ ref, value, onChange, label, placeholder = label, onKeyDown, className }) {
  const inputRef = useRef(null)
  useImperativeHandle(ref, () => inputRef.current, [])

  return (
    <div className={clsx(styles.field, className)}>
      <MagnifyingGlassIcon size={16} weight="bold" className={styles.field__icon} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        className={styles.field__input}
        value={value}
        placeholder={placeholder}
        aria-label={label}
        maxLength={MAX_CHARS}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {value && (
        <button
          type="button"
          className={styles.field__clear}
          aria-label="Clear search"
          title="Clear"
          onClick={() => {
            onChange('')
            inputRef.current?.focus()
          }}
        >
          <XIcon size={14} weight="bold" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
