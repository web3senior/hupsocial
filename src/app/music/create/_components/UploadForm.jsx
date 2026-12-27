'use client'

import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { UploadSimpleIcon } from '@phosphor-icons/react'
import { lightClass, lightStyle } from '@/components/music/light'
import RecordDeck from '@/components/music/RecordDeck'
import { toast } from '@/components/NextToast'
import SelectField from '@/components/ui/SelectField'
import TextField from '@/components/ui/TextField'
import { SONG_TITLE_MAX, UPLOAD_WORDS_MAX } from '@/config/music'
import { MUSIC_URL, toastError, useMine, useMusicSession } from '@/hooks/useMusic'
import { checkUpload } from '@/lib/music/rules'
import { titleOf } from '@/lib/music/songFile'
import { LANGUAGE_CHOICES, ownLanguage } from '../../_components/languages'
import MusicButton from '../../_components/MusicButton'
import Tick from '../../_components/Tick'
import useChecked from '../../_components/useChecked'
import Singers from './Singers'
import SongFileField from './SongFileField'
import styles from './Maker.module.scss'

const nothing = () => {}
const standing = () => 0

/**
 * Brings a song here that was made somewhere else. Only its owner hears it until they publish it.
 * @param {Object} props
 * @param {Object[]} props.artists
 * @param {Object} props.allowance
 * @param {number} [props.artistId] Whose song it is at first.
 * @param {ReturnType<typeof import('./useSongFile').default>} props.song
 */
export default function UploadForm({ artists, allowance, artistId, song }) {
  const router = useRouter()
  const formRef = useRef(null)
  // Whether this form is what the person is looking at
  const isHere = useRef(false)
  // The title that came from a file. The next file may put its own there
  const givenTitle = useRef('')
  const { request } = useMusicSession()
  const { refresh } = useMine()
  const { form, set, field, errorOf, values, problems, showProblems } = useChecked(() => ({ title: '', words: '', language: ownLanguage(), ai: true, rights: false }), checkUpload)
  const [singer, setSinger] = useState(artistId ?? artists[0].id)
  const [sent, setSent] = useState(null)
  const [failure, setFailure] = useState('')

  useEffect(() => {
    isHere.current = true
    return () => {
      isHere.current = false
    }
  }, [])

  const artist = artists.find(({ id }) => id === singer) ?? artists[0]
  const isSending = sent !== null
  const wordsLeft = UPLOAD_WORDS_MAX - Array.from(form.words).length

  const pick = (file) => {
    song.pick(file)
    set('file', file.name)
    if (form.title.trim() && form.title !== givenTitle.current) return
    givenTitle.current = Array.from(titleOf(file.name)).slice(0, SONG_TITLE_MAX).join('')
    set('title', givenTitle.current)
  }

  const send = async (event) => {
    event.preventDefault()
    if (isSending || song.isReading) return
    setFailure('')
    const missing = { ...(!song.file && { file: 'Pick the file of your song.' }), ...problems }
    if (Object.keys(missing).length) return showProblems(formRef.current, missing)

    const body = new FormData()
    body.set('song', JSON.stringify({ artistId: artist.id, ...values, rights: form.rights }))
    body.set('file', song.file, 'song.mp3')
    setSent(0)
    try {
      const saved = await request(`${MUSIC_URL}/uploads`, { method: 'POST', body, onProgress: setSent })
      if (!saved) return
      if (isHere.current) router.push(`/music/yours?song=${saved.id}`)
      else toast(`${saved.title} is uploaded. It is in your music.`, 'success')
      await refresh()
    } catch (error) {
      // The file field is open again before the keyboard is sent there
      flushSync(() => setSent(null))
      if (error.problems) showProblems(formRef.current, error.problems)
      else if (error.status) setFailure(error.message)
      else toastError(error)
      // The room may have been used up in the meantime
      if (error.status === 403) refresh()
    } finally {
      setSent(null)
    }
  }

  // A file that misses the box is picked all the same. The browser would open it in place of this page
  const catchFile = (event) => {
    if (!event.dataTransfer.types.includes('Files') || (event.target.type === 'file' && !isSending)) return
    event.preventDefault()
    if (event.type === 'drop' && !isSending) pick(event.dataTransfer.files[0])
  }

  return (
    <div className={styles.maker}>
      <form ref={formRef} className={styles.maker__form} onSubmit={send} onDragOver={catchFile} onDrop={catchFile} noValidate>
        <div className={clsx(styles.maker__stage, lightClass)} style={lightStyle()}>
          <div className={styles.maker__deck}>
            <RecordDeck song={{ title: values.title || 'Your song', artist }} out={Boolean(song.file)} playing={isSending} progress={0} read={standing} priority onPlay={nothing} onPause={nothing} onCover={nothing} onHold={nothing} onLetGo={nothing} />
          </div>
          <div>
            <p className={clsx(styles.maker__name, !values.title && styles['maker__name--empty'])}>{values.title || 'Your song'}</p>
            <p className={styles.maker__line}>{artist.name}</p>
          </div>
        </div>

        <div className={styles.maker__fields}>
          <header className={styles.maker__head}>
            <h1>Upload a song</h1>
            <p>Made with another app, or in your own studio.</p>
          </header>

          <SongFileField song={song} onPick={pick} sent={sent} error={errorOf('file')} />
          <Singers label="Whose song it is" artists={artists} value={artist.id} onChange={setSinger} />
          <TextField {...field('title')} label="Title" maxLength={SONG_TITLE_MAX} autoComplete="off" dir="auto" required />

          <div className={styles.maker__part}>
            <TextField
              {...field('words')}
              label="Words (optional)"
              hint={wordsLeft < 200 ? (wordsLeft < 0 ? `${-wordsLeft} letters too many` : `${wordsLeft} letters left`) : 'People can read them while they listen.'}
              multiline
              rows={3}
              dir="auto"
              lang={form.language}
              inputClassName={clsx(styles.maker__text, styles['maker__text--idea'])}
            />
            {values.words && <SelectField {...field('language')} label="Language of the words" options={LANGUAGE_CHOICES} />}
          </div>

          <div className={styles.maker__part}>
            <Tick name="ai" checked={form.ai} onChange={(ai) => set('ai', ai)} hint="People see this on the song.">
              It was made with AI
            </Tick>
            <Tick name="rights" checked={form.rights} onChange={(rights) => set('rights', rights)} error={errorOf('rights')}>
              I made this song, or I have the right to publish it here
            </Tick>
          </div>

          {failure && (
            <p className={styles.maker__error} role="alert">
              {failure}
            </p>
          )}
          <div className={styles.maker__end}>
            <p className={styles.maker__note}>
              There is room for {allowance.uploads.left} more {allowance.uploads.left === 1 ? 'song' : 'songs'}. Only you hear this one until you publish it.
            </p>
            <MusicButton type="submit" Icon={UploadSimpleIcon} strong busy={isSending || song.isReading}>
              {isSending ? 'Uploading' : song.isReading ? 'Getting it ready' : 'Upload the song'}
            </MusicButton>
          </div>
        </div>
      </form>
    </div>
  )
}
