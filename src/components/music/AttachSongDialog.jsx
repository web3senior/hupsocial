'use client'

/**
 * @file components/music/AttachSongDialog.jsx
 * @description Picks the song a post carries: your own first, then all of them, with a search.
 * `ref.open()` opens it.
 */

import { forwardRef, useDeferredValue, useImperativeHandle, useRef, useState } from 'react'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import DialogSheet from '@/components/ui/DialogSheet'
import { useMine, useSongs } from '@/hooks/useMusic'
import { formatVoiceDuration as clock } from '@/lib/voiceMessage'
import SongCover from './SongCover'
import styles from './AttachSongDialog.module.scss'

const stop = (event) => event.stopPropagation()

function Songs({ title, songs, onPick }) {
  return (
    <section>
      <h3 className={styles.picker__title}>{title}</h3>
      <DialogSheet.Group>
        {songs.map((song) => (
          <DialogSheet.Row key={song.id} icon={<SongCover song={song} className={styles.picker__cover} />} name={song.title} description={song.artist.name} meta={clock(song.seconds)} onClick={() => onPick(song)} />
        ))}
      </DialogSheet.Group>
    </section>
  )
}

function SongPicker({ onPick }) {
  const [words, setWords] = useState('')
  const search = useDeferredValue(words.trim())
  const { songs, hasMore, showMore, isLoading, isLoadingMore, error } = useSongs({ sort: 'popular', search })
  const mine = useMine()

  const isMatch = ({ title, artist }) => `${title} ${artist.name}`.toLowerCase().includes(search.toLowerCase())
  const own = mine.songs.filter((song) => song.status === 'published' && isMatch(song))
  const others = songs.filter(({ id }) => !own.some((song) => song.id === id))

  return (
    <div className={styles.picker}>
      <label className={styles.picker__search}>
        <MagnifyingGlassIcon size={18} aria-hidden="true" />
        <input type="search" value={words} onChange={(event) => setWords(event.target.value)} placeholder="Songs and artists" aria-label="Search songs and artists" />
      </label>

      {own.length > 0 && <Songs title="Your songs" songs={own} onPick={onPick} />}
      {others.length > 0 && <Songs title={own.length ? 'More songs' : 'Songs'} songs={others} onPick={onPick} />}
      {hasMore && (
        <button type="button" className={styles.picker__more} onClick={showMore} aria-disabled={isLoadingMore || undefined}>
          {isLoadingMore && <Spinner size={16} color="currentColor" />}
          Show more
        </button>
      )}
      {!own.length && !others.length && (
        <p className={styles.picker__none} role="status">
          {isLoading ? <Spinner size={20} /> : error ? error.message : search ? `No song or artist called “${search}”.` : 'There are no songs yet.'}
        </p>
      )}
    </div>
  )
}

/** @param {(song: Object) => void} props.onAttached */
const AttachSongDialog = forwardRef(function AttachSongDialog({ onAttached }, ref) {
  const sheetRef = useRef(null)
  // Every opening starts with an empty search, and a composer that never asks reads no songs
  const [opening, setOpening] = useState(0)

  useImperativeHandle(ref, () => ({
    open: () => {
      setOpening((count) => count + 1)
      sheetRef.current?.open()
    },
  }))

  const close = () => sheetRef.current?.close()

  return (
    <DialogSheet ref={sheetRef} lightDismiss aria-label="Add a song" onClick={stop} onClose={stop} onCancel={stop}>
      <DialogSheet.Header title="Add a song" onClose={close} bordered />
      <DialogSheet.Body>
        {opening > 0 && (
          <SongPicker
            key={opening}
            onPick={(song) => {
              onAttached(song)
              close()
            }}
          />
        )}
      </DialogSheet.Body>
    </DialogSheet>
  )
})

export default AttachSongDialog
