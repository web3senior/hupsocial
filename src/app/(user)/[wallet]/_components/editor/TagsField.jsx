'use client'

import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { XIcon } from '@phosphor-icons/react'
import Field from '@/components/ui/Field'
import { addTags } from '@/lib/profileForm'
import styles from './TagsField.module.scss'

/**
 * A profile's own tags. What is typed becomes a tag on Enter or a comma, several at once when they are
 * pasted; what is still in the field when the profile is saved is saved as well (lib/profileForm.js).
 * @param {Object} props
 * @param {string[]} props.tags
 * @param {(tags: string[]) => void} props.onChange
 * @param {string} props.typed What is in the field and not a tag yet.
 * @param {(text: string) => void} props.onType
 */
export default function TagsField({ tags, onChange, typed, onType }) {
  const boxRef = useRef(null)
  const inputRef = useRef(null)

  const add = (text) => {
    onChange(addTags(tags, text))
    onType('')
  }

  const type = (event) => {
    const text = event.target.value
    // A comma in the middle of a composed word is still being written
    if (/[,،，、\n]/.test(text) && !event.nativeEvent.isComposing) add(text)
    else onType(text)
  }

  const press = (event) => {
    // Enter that confirms a word in a Chinese, Japanese or Korean keyboard would add it half typed
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter') {
      event.preventDefault()
      add(typed)
    }
    // Not while the key is held down: that is somebody emptying the field
    if (event.key === 'Backspace' && typed === '' && tags.length > 0 && !event.repeat) onChange(tags.slice(0, -1))
  }

  const remove = (event, at) => {
    const wasKeyboard = event.detail === 0
    flushSync(() => onChange(tags.toSpliced(at, 1)))
    const buttons = boxRef.current.querySelectorAll('button')
    const beside = buttons[Math.min(at, buttons.length - 1)]
    if (beside) beside.focus()
    // For a finger this would bring up the phone's keyboard, which nobody asked for
    else if (wasKeyboard) inputRef.current.focus()
  }

  return (
    <Field label="Tags" hint="Press Enter after each one.">
      {({ id, describedBy }) => (
        <span ref={boxRef} className={styles.tags}>
          {tags.map((tag, at) => (
            <span key={`${tag}-${at}`} className={styles.tags__tag}>
              <bdi className={styles.tags__name}>#{tag}</bdi>
              <button type="button" className={styles.tags__remove} aria-label={`Remove ${tag}`} title="Remove" onClick={(event) => remove(event, at)}>
                <XIcon size={12} weight="bold" aria-hidden="true" />
              </button>
            </span>
          ))}
          <input
            ref={inputRef}
            id={id}
            className={styles.tags__input}
            type="text"
            value={typed}
            onChange={type}
            onKeyDown={press}
            placeholder={tags.length > 0 ? 'Add another' : 'art, music, travel'}
            aria-describedby={describedBy}
            autoCapitalize="none"
            autoComplete="off"
            // "Done" would put a phone's keyboard away after every single tag
            enterKeyHint="enter"
            dir="auto"
          />
        </span>
      )}
    </Field>
  )
}
