'use client'

import { useRef } from 'react'
import clsx from 'clsx'
import { MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { ContentSpinner } from '@/components/Loading'
import styles from './SearchBox.module.scss'

export const MIN_SEARCH_LENGTH = 2
export const MAX_SEARCH_LENGTH = 200

/**
 * The search field on /search. The results below it follow what is typed, so a submit adds
 * nothing to wait for: it says the words are final, and puts a phone's keyboard away.
 *
 * @param {Object} props
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {() => void} [props.onSubmit]
 * @param {boolean} [props.isPending] Turns the glass into a spinner while results are on their way.
 * @param {string} [props.className] The pill chrome around the icon and input.
 * @param {string} [props.placeholder]
 * @param {boolean} [props.autoFocus]
 */
export default function SearchBox({ value, onChange, onSubmit, isPending = false, className, placeholder = 'Search', autoFocus = false }) {
  const inputRef = useRef(null)

  return (
    // Enter arrives as a submit rather than a keydown: browsers hold that back while an IME is composing
    <form
      role="search"
      className={clsx(styles.box, className)}
      onSubmit={(event) => {
        event.preventDefault()
        inputRef.current?.blur()
        onSubmit?.()
      }}
    >
      <span className={styles.box__glyph}>
        {isPending ? <ContentSpinner size={18} /> : <MagnifyingGlassIcon size={18} aria-hidden="true" />}
      </span>
      <input
        ref={inputRef}
        type="search"
        className={styles.box__input}
        value={value}
        maxLength={MAX_SEARCH_LENGTH}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button
          type="button"
          className={styles.box__clear}
          aria-label="Clear search"
          onClick={() => {
            onChange('')
            inputRef.current?.focus()
          }}
        >
          <XIcon size={16} aria-hidden="true" />
        </button>
      )}
    </form>
  )
}
