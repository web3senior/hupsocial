'use client'

import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { CaretUpIcon, PlusIcon, XIcon } from '@phosphor-icons/react'
import { newLinkRow } from '@/lib/profileForm'
import Part from './Part'
import styles from './LinksField.module.scss'

// Enter that confirms a word in a Chinese, Japanese or Korean keyboard is not the person's Enter
const isEnter = (event) => event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229

/**
 * A profile's links, each written where it stands. The profile shows the first one and keeps the rest
 * behind it, so they can be put in order.
 * @param {Object} props
 * @param {{ id: number, name: string, url: string }[]} props.links
 * @param {(links: object[]) => void} props.onChange
 * @param {(id: number) => string | undefined} props.problemOf What is wrong with a row.
 * @param {(id: number) => void} props.onLeave An address was left with something in it.
 */
export default function LinksField({ links, onChange, problemOf, onLeave }) {
  const fieldId = useId()
  const listRef = useRef(null)
  const addRef = useRef(null)
  const [said, setSaid] = useState('')

  const change = (id, part) => onChange(links.map((link) => (link.id === id ? { ...link, ...part } : link)))

  const add = () => {
    // On the page before the keyboard goes to it
    flushSync(() => onChange([...links, newLinkRow()]))
    listRef.current.lastElementChild.querySelector('input').focus()
  }

  const moveUp = (at) => {
    if (at === 0) return
    onChange(links.with(at - 1, links[at]).with(at, links[at - 1]))
    setSaid(`Now link ${at} of ${links.length}.`)
  }

  // The pressed button goes with its row, so the keyboard goes on at the row beside it
  const remove = (at) => {
    flushSync(() => onChange(links.toSpliced(at, 1)))
    const buttons = listRef.current?.querySelectorAll('[data-remove]') ?? []
    ;(buttons[Math.min(at, buttons.length - 1)] ?? addRef.current).focus()
    setSaid('Link removed.')
  }

  return (
    <Part title="Links" note={links.length > 1 && 'Your profile shows the first one'}>
      {links.length > 0 && (
        <ul ref={listRef} className={styles.links}>
          {links.map(({ id, name, url }, at) => {
            const problem = problemOf(id)
            const problemId = `${fieldId}-${id}`

            return (
              <li key={id}>
                <div className={styles.links__row} data-invalid={problem ? '' : undefined}>
                  <div className={styles.links__words}>
                    <input
                      className={styles.links__name}
                      type="text"
                      value={name}
                      onChange={(event) => change(id, { name: event.target.value })}
                      onKeyDown={(event) => {
                        if (!isEnter(event)) return
                        event.preventDefault()
                        event.currentTarget.nextElementSibling.focus()
                      }}
                      placeholder="Title"
                      aria-label={`Title of link ${at + 1}`}
                      autoComplete="off"
                      enterKeyHint="next"
                      dir="auto"
                    />
                    <input
                      className={styles.links__url}
                      name={`link-${id}`}
                      type="text"
                      inputMode="url"
                      value={url}
                      onChange={(event) => change(id, { url: event.target.value })}
                      onBlur={() => url.trim() && onLeave(id)}
                      onKeyDown={(event) => {
                        if (!isEnter(event)) return
                        event.preventDefault()
                        event.currentTarget.blur()
                      }}
                      placeholder="hup.social"
                      aria-label={`Address of link ${at + 1}`}
                      aria-invalid={Boolean(problem)}
                      aria-describedby={problem ? problemId : undefined}
                      autoCapitalize="none"
                      autoComplete="off"
                      enterKeyHint="done"
                      spellCheck={false}
                      dir="ltr"
                    />
                  </div>
                  {links.length > 1 && (
                    // Stays in the first row too: a button that goes away under the finger loses the keyboard's place
                    <button type="button" className={styles.links__button} aria-disabled={at === 0 || undefined} aria-label={`Move link ${at + 1} up`} title="Move up" onClick={() => moveUp(at)}>
                      <CaretUpIcon size={16} weight="bold" aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" data-remove="" className={styles.links__button} aria-label={`Remove link ${at + 1}`} title="Remove" onClick={() => remove(at)}>
                    <XIcon size={16} weight="bold" aria-hidden="true" />
                  </button>
                </div>
                {problem && (
                  <span id={problemId} className={styles.links__problem}>
                    {problem}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <button ref={addRef} type="button" className={styles.links__add} onClick={add}>
        <PlusIcon size={16} weight="bold" aria-hidden="true" />
        Add a link
      </button>
      <span role="status" className={styles.links__said}>
        {said}
      </span>
    </Part>
  )
}
