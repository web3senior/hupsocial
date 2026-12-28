'use client'

/**
 * @file app/music/_components/AlbumEditor.jsx
 * @description The window in which an album is made and edited: its name, its cover, and which songs are
 * on it in which order.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { CaretDownIcon, CaretUpIcon, PlusIcon, XIcon } from '@phosphor-icons/react'
import AlbumCover from '@/components/music/AlbumCover'
import SongCover from '@/components/music/SongCover'
import { toast } from '@/components/NextToast'
import EmptyState from '@/components/ui/EmptyState'
import SelectField from '@/components/ui/SelectField'
import TextField from '@/components/ui/TextField'
import { ALBUM_SONGS_MAX, ALBUM_TITLE_MAX } from '@/config/music'
import useChecked from '@/hooks/useChecked'
import { MUSIC_URL, toastError, useMusicRefresh, useMusicSession } from '@/hooks/useMusic'
import { lengthOf } from '@/lib/music/length'
import { updateQueuedSong } from '@/lib/music/player'
import { checkAlbum } from '@/lib/music/rules'
import EditorSheet, { EditorForm, useCloseEditor } from './EditorSheet'
import PictureField, { usePicture } from './PictureField'
import styles from './AlbumEditor.module.scss'

const TRAVEL = { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
// A screen reader says the button again after a move; what is said about the move waits for that
const SAY_AFTER_MS = 500

const isFinished = ({ status }) => status === 'ready' || status === 'published'

/**
 * Words for a screen reader about what just happened.
 * @returns {[string, (words: string) => void]}
 */
function useSaid() {
  const waiting = useRef(0)
  const [said, setSaid] = useState('')
  useEffect(() => () => clearTimeout(waiting.current), [])
  const say = (words) => {
    clearTimeout(waiting.current)
    setSaid('')
    waiting.current = setTimeout(() => setSaid(words), SAY_AFTER_MS)
  }
  return [said, say]
}

/**
 * A pressed button goes away with its row: the keyboard goes on at the next row, or the one before, or
 * at the section when no row is left.
 */
const goOnBeside = (row, section) => {
  const beside = row.nextElementSibling ?? row.previousElementSibling
  const target = beside?.querySelector('[data-go-on]') ?? section
  target.focus()
}

/**
 * @param {Object} props
 * @param {{ id: number } | null} props.album Null makes a new one.
 * @param {() => void} props.onExited
 */
export default function AlbumEditor({ album, onExited }) {
  return (
    <EditorSheet title={album ? 'Edit album' : 'New album'} onExited={onExited}>
      {({ artists, songs, albums }) => {
        const own = album && albums.find(({ id, status }) => id === album.id && status === 'live')
        const singers = artists.filter(({ status }) => status === 'live')
        if (album ? !own : !singers.length) return null
        return <AlbumEditorForm album={own} artists={singers} songs={songs.filter(isFinished)} />
      }}
    </EditorSheet>
  )
}

/** The songs of an album among all songs, in their order. */
const songsOn = (album, songs) => songs.filter((song) => song.album?.id === album?.id && album).sort((one, other) => one.albumPlace - other.albumPlace)

function AlbumEditorForm({ album, artists, songs }) {
  const router = useRouter()
  const close = useCloseEditor()
  const formRef = useRef(null)
  const { request } = useMusicSession()
  const refresh = useMusicRefresh()
  const { form, set, fill, field, errorOf, values, problems, showProblems } = useChecked(
    () => ({
      title: album?.title ?? '',
      picture: album?.picture ?? null,
      // A new one begins with the artist of the last song
      artist: String(album?.artist.id ?? songs[0]?.artist.id ?? artists[0].id),
      songs: songsOn(album, songs).map(({ id }) => id),
    }),
    checkAlbum,
  )
  const picture = usePicture((uri) => set('picture', uri))
  const [said, say] = useSaid()
  const [isSaving, setIsSaving] = useState(false)
  const [failure, setFailure] = useState('')

  const artist = artists.find(({ id }) => String(id) === form.artist) ?? album.artist
  const ofArtist = songs.filter((song) => song.artist.id === artist.id)
  const chosen = form.songs.map((id) => ofArtist.find((song) => song.id === id)).filter(Boolean)
  const others = ofArtist.filter(({ id }) => !form.songs.includes(id))

  const add = (event, song) => {
    set('songs', [...form.songs, song.id])
    say(`${song.title} is number ${chosen.length + 1} on the album.`)
    goOnBeside(event.currentTarget.closest('li'), event.currentTarget.closest('section'))
  }

  const save = async (event) => {
    event.preventDefault()
    if (isSaving || picture.isUploading) return
    setFailure('')
    if (problems) return showProblems(formRef.current)

    setIsSaving(true)
    try {
      const saved = await request(album ? `${MUSIC_URL}/albums/${album.id}` : `${MUSIC_URL}/albums`, { method: album ? 'PATCH' : 'POST', body: { ...values, artistId: artist.id } })
      if (!saved) return
      for (const song of chosen) updateQueuedSong(song.id, { album: { id: saved.id, title: saved.title }, cover: song.picture ?? saved.picture ?? artist.picture })
      for (const song of songsOn(album, songs)) if (!values.songs.includes(song.id)) updateQueuedSong(song.id, { album: null, cover: song.picture ?? artist.picture })
      toast(album ? 'Saved' : `“${saved.title}” is made.`, 'success')
      close()
      await refresh()
      // What the server wrote into the page itself
      router.refresh()
    } catch (error) {
      if (error.problems) showProblems(formRef.current, error.problems)
      if (error.status) setFailure(error.message)
      else toastError(error)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <EditorForm formRef={formRef} onSubmit={save} isSaving={isSaving} failure={failure} save={album ? 'Save' : 'Make album'}>
      <div className={styles.top}>
        <PictureField
          picture={picture}
          label={form.picture ? 'Change the cover' : 'Add a cover'}
          error={errorOf('picture')}
          actions={
            form.picture && (
              <button type="button" onClick={() => set('picture', null)}>
                Use the cover Hup makes
              </button>
            )
          }
        >
          <AlbumCover album={{ id: album?.id, title: values.title || 'New album', picture: form.picture, artist }} large eager />
        </PictureField>

        <div className={styles.top__fields}>
          <TextField {...field('title')} label="Name" maxLength={ALBUM_TITLE_MAX} autoComplete="off" dir="auto" required />
          {!album && artists.length > 1 && (
            <SelectField
              label="Artist"
              name="artist"
              options={artists.map(({ id, name }) => ({ value: String(id), label: name }))}
              value={form.artist}
              // An album is one artist's
              onChange={(event) => fill({ artist: event.target.value, songs: [] })}
            />
          )}
          <p className={styles.top__note}>Everyone sees the album as soon as one of its songs is published.</p>
        </div>
      </div>

      <TrackList songs={chosen} onChange={(ids) => set('songs', ids)} say={say} />

      <section className={styles.part} aria-labelledby="album-add" tabIndex={-1}>
        <h3 id="album-add" className={styles.heading}>
          Add songs
        </h3>
        {others.length ? (
          <ul className={styles.list}>
            {others.map((song) => (
              <li key={song.id}>
                <button type="button" data-go-on="" className={clsx(styles.song, styles['song--add'])} disabled={chosen.length >= ALBUM_SONGS_MAX} onClick={(event) => add(event, song)}>
                  <Song song={song} note={song.album && song.album.id !== album?.id && `Now in “${song.album.title}”`} />
                  <span className={styles.song__sign} aria-hidden="true">
                    <PlusIcon size={16} weight="bold" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState>{ofArtist.length ? 'All songs of this artist are in the album.' : 'This artist has no finished songs yet. Make one, then put it in here.'}</EmptyState>
        )}
      </section>
      <p role="status" className={styles.said}>
        {said}
      </p>
    </EditorForm>
  )
}

function Song({ song, note }) {
  return (
    <>
      <SongCover song={song} className={styles.song__cover} />
      <span className={styles.song__words}>
        <span dir="auto">{song.title}</span>
        {(note || song.status === 'ready') && <small>{[song.status === 'ready' && 'Not published yet', note].filter(Boolean).join(' · ')}</small>}
      </span>
    </>
  )
}

/** The songs on the album, each with buttons to move it and to take it out. */
function TrackList({ songs, onChange, say }) {
  const list = useRef(null)
  const places = useRef(new Map())
  const ids = songs.map(({ id }) => id)
  const order = ids.join()

  // Rows travel to their new places instead of jumping there
  useLayoutEffect(() => {
    const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const rows = [...(list.current?.children ?? [])]
    for (const row of rows) {
      const from = places.current.get(row.dataset.song)
      if (!isStill && from !== undefined && from !== row.offsetTop) row.animate({ translate: [`0px ${from - row.offsetTop}px`, '0px 0px'] }, TRAVEL)
    }
    places.current = new Map(rows.map((row) => [row.dataset.song, row.offsetTop]))
  }, [order])

  const move = (at, by) => {
    const to = at + by
    if (to < 0 || to >= ids.length) return
    const next = [...ids]
    ;[next[at], next[to]] = [next[to], next[at]]
    onChange(next)
    say(`${songs[at].title} is number ${to + 1} of ${ids.length}.`)
  }

  const takeOut = (event, at) => {
    onChange(ids.filter((_, place) => place !== at))
    say(`${songs[at].title} is out of the album.`)
    goOnBeside(event.currentTarget.closest('li'), event.currentTarget.closest('section'))
  }

  return (
    <section className={styles.part} aria-labelledby="album-songs" tabIndex={-1}>
      <h3 id="album-songs" className={styles.heading}>
        Songs on it
        {songs.length > 0 && (
          <small>
            {songs.length} {songs.length === 1 ? 'song' : 'songs'} · {lengthOf(songs)}
          </small>
        )}
      </h3>
      {songs.length ? (
        <ol ref={list} className={styles.list}>
          {songs.map((song, at) => (
            <li key={song.id} data-song={song.id} className={styles.song}>
              <span className={styles.song__number}>{at + 1}</span>
              <Song song={song} />
              <span className={styles.song__buttons}>
                <button type="button" onClick={() => move(at, -1)} aria-disabled={at === 0 || undefined} aria-label={`Move ${song.title} up`} title="Up">
                  <CaretUpIcon size={16} weight="bold" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => move(at, 1)} aria-disabled={at === songs.length - 1 || undefined} aria-label={`Move ${song.title} down`} title="Down">
                  <CaretDownIcon size={16} weight="bold" aria-hidden="true" />
                </button>
                <button type="button" data-go-on="" onClick={(event) => takeOut(event, at)} aria-label={`Take ${song.title} out of the album`} title="Take out">
                  <XIcon size={16} weight="bold" aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState>None yet. Add some from below.</EmptyState>
      )}
    </section>
  )
}
