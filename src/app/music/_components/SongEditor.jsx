'use client'

/**
 * @file app/music/_components/SongEditor.jsx
 * @description The window in which the maker of a song edits it: its title, its cover, its album and the
 * words people read. The sound of a finished song cannot be changed, so it leads to making another one. Of a
 * song from elsewhere, the language and whether it was made with AI can be changed too.
 */

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import SongCover from '@/components/music/SongCover'
import { toast } from '@/components/NextToast'
import SelectField from '@/components/ui/SelectField'
import TextField from '@/components/ui/TextField'
import { ALBUM_TITLE_MAX, SONG_TITLE_MAX, SONG_WORDS_MAX, UPLOAD_WORDS_MAX } from '@/config/music'
import useChecked from '@/hooks/useChecked'
import { MUSIC_URL, toastError, useMusicRefresh, useMusicSession } from '@/hooks/useMusic'
import { isOver } from '@/lib/music/allowance'
import { updateQueuedSong } from '@/lib/music/player'
import { checkSongChange } from '@/lib/music/rules'
import { startSongFrom } from '@/lib/music/songDraft'
import EditorSheet, { EditorForm, useCloseEditor } from './EditorSheet'
import { LANGUAGE_CHOICES } from './languages'
import MusicButton from './MusicButton'
import PictureField, { usePicture } from './PictureField'
import Tick from './Tick'
import styles from './SongEditor.module.scss'

// What stands in the choice of albums for one that is not there yet
const NEW = 'new'

/**
 * @param {Object} props
 * @param {{ id: number }} props.song
 * @param {() => void} props.onExited
 */
export default function SongEditor({ song, onExited }) {
  return (
    <EditorSheet title="Edit song" onExited={onExited}>
      {({ songs, albums, allowance }) => {
        const own = songs.find(({ id }) => id === song.id)
        if (!own) return null
        const ofArtist = albums.filter(({ artist, status }) => artist.id === own.artist.id && status === 'live')
        return <SongEditorForm song={own} albums={ofArtist} mayMake={!isOver(allowance)} />
      }}
    </EditorSheet>
  )
}

function SongEditorForm({ song, albums, mayMake }) {
  const router = useRouter()
  const close = useCloseEditor()
  const formRef = useRef(null)
  const { request } = useMusicSession()
  const refresh = useMusicRefresh()
  const isUpload = song.model === null
  // Of a song made here that nobody sings, there are no words to correct
  const hasWords = isUpload || song.words !== null
  const check = ({ words, album, albumTitle, ...others }) => checkSongChange({ ...others, words: hasWords ? words : null, album: album === NEW ? { title: albumTitle } : Number(album) || null }, song)
  const { form, set, field, errorOf, values, problems, showProblems } = useChecked(
    () => ({ title: song.title, words: song.words ?? '', language: song.language, ai: song.ai, picture: song.picture, album: String(song.album?.id ?? ''), albumTitle: '' }),
    check,
  )
  const picture = usePicture((uri) => set('picture', uri))
  const [isSaving, setIsSaving] = useState(false)
  const [failure, setFailure] = useState('')

  const album = albums.find(({ id }) => String(id) === form.album)
  const lettersLeft = (isUpload ? UPLOAD_WORDS_MAX : SONG_WORDS_MAX) - Array.from(form.words).length

  const save = async (event) => {
    event.preventDefault()
    if (isSaving || picture.isUploading) return
    setFailure('')
    if (problems) return showProblems(formRef.current)

    setIsSaving(true)
    try {
      const saved = await request(`${MUSIC_URL}/songs/${song.id}`, { method: 'PATCH', body: values })
      if (!saved) return
      const { title, words, hasWords, language, ai, album, cover } = saved
      updateQueuedSong(saved.id, { title, words, hasWords, language, ai, album, cover })
      toast('Saved', 'success')
      close()
      await refresh()
      // What the server wrote into the page itself
      router.refresh()
    } catch (error) {
      if (error.problems) showProblems(formRef.current, error.problems)
      else if (error.status) setFailure(error.message)
      else toastError(error)
    } finally {
      setIsSaving(false)
    }
  }

  const makeAnother = () => {
    startSongFrom({ ...song, title: form.title, words: hasWords ? form.words : null })
    close()
    router.push(`/music/create?artist=${song.artist.id}`)
  }

  return (
    <EditorForm formRef={formRef} onSubmit={save} isSaving={isSaving} failure={failure}>
      <div className={styles.top}>
        <PictureField
          picture={picture}
          label={form.picture ? 'Change the cover' : 'Add a cover'}
          error={errorOf('picture')}
          actions={
            form.picture && (
              <button type="button" onClick={() => set('picture', null)}>
                {album?.picture ? 'Use the album’s cover' : `Use ${song.artist.name}’s picture`}
              </button>
            )
          }
        >
          <SongCover song={{ id: song.id, cover: form.picture ?? album?.picture, artist: song.artist }} large eager />
        </PictureField>

        <div className={styles.top__fields}>
          <TextField {...field('title')} label="Title" maxLength={SONG_TITLE_MAX} autoComplete="off" dir="auto" required />
          <SelectField
            {...field('album')}
            label="Album"
            options={[{ value: '', label: 'No album' }, ...albums.map(({ id, title }) => ({ value: String(id), label: title })), { value: NEW, label: 'New album…' }]}
          />
          {form.album === NEW && <TextField {...field('albumTitle')} label="Name of the new album" maxLength={ALBUM_TITLE_MAX} autoComplete="off" dir="auto" autoFocus required />}
        </div>
      </div>

      {hasWords && (
        <TextField
          {...field('words')}
          label={isUpload ? 'Words (optional)' : 'Words'}
          hint={lettersLeft < 200 ? (lettersLeft < 0 ? `${-lettersLeft} letters too many` : `${lettersLeft} letters left`) : isUpload ? 'People can read them while they listen.' : 'This corrects what people read. The singing stays as it is.'}
          multiline
          rows={8}
          dir="auto"
          lang={form.language}
          inputClassName={styles.words}
          required={!isUpload}
        />
      )}
      {isUpload && values.words && <SelectField {...field('language')} label="Language of the words" options={LANGUAGE_CHOICES} />}
      {isUpload && (
        <Tick name="ai" checked={form.ai} onChange={(ai) => set('ai', ai)} hint="People see this on the song.">
          It was made with AI
        </Tick>
      )}

      {mayMake && !isUpload && (
        <div className={styles.another}>
          <p>{hasWords ? 'To change the singing or the music, make a new version of the song.' : 'To change the music, make a new version of it.'}</p>
          <MusicButton onClick={makeAnother}>Make a new version</MusicButton>
        </div>
      )}
    </EditorForm>
  )
}
