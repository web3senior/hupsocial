'use client'

import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { MUSIC_PATH } from '@/config/music'
import styles from './MusicSearch.module.scss'

// How long the typing rests before the page follows
const REST_MS = 220
const SEARCH_MAX = 60

/** What is searched for, from the address: a way back from a song leads to the same results. */
export const useMusicSearch = () => (useSearchParams().get('q') ?? '').trim().slice(0, SEARCH_MAX)

const showSearch = (words) => {
  const was = new URLSearchParams(window.location.search).get('q') ?? ''
  if (words === was) return
  // One step back leaves the search, however much was typed
  const change = words && !was ? 'pushState' : 'replaceState'
  window.history[change](null, '', words ? `${MUSIC_PATH}?${new URLSearchParams({ q: words })}` : MUSIC_PATH)
}

/** The search over all songs, albums and artists. MusicHome shows what it finds. */
export default function MusicSearch() {
  const search = useMusicSearch()
  const field = useRef(null)
  const timer = useRef(null)
  const [words, setWords] = useState(search)
  // The search left the address by a link, such as the page's own name in the sidebar
  const [last, setLast] = useState(search)
  if (search !== last) {
    setLast(search)
    if (!search && words.trim() === last) setWords('')
  }

  useEffect(() => {
    const step = () => {
      clearTimeout(timer.current)
      setWords(new URLSearchParams(window.location.search).get('q') ?? '')
    }
    window.addEventListener('popstate', step)
    return () => {
      window.removeEventListener('popstate', step)
      clearTimeout(timer.current)
    }
  }, [])

  const write = (next, wait = REST_MS) => {
    setWords(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => showSearch(next.trim()), wait)
  }

  return (
    <search className={styles.search}>
      <MagnifyingGlassIcon size={18} aria-hidden="true" />
      <input
        ref={field}
        type="search"
        name="q"
        placeholder="Songs, albums and artists"
        aria-label="Search songs, albums and artists"
        value={words}
        onChange={(event) => write(event.target.value)}
        maxLength={SEARCH_MAX}
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      {words && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            write('', 0)
            field.current.focus()
          }}
        >
          <XIcon size={14} weight="bold" aria-hidden="true" />
        </button>
      )}
    </search>
  )
}
