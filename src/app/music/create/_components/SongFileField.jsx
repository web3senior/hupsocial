'use client'

import { useId, useState } from 'react'
import clsx from 'clsx'
import { CheckCircleIcon, UploadSimpleIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import ProgressBar from '@/components/ui/ProgressBar'
import { UPLOAD_SECONDS_MAX } from '@/config/music'
import { formatVoiceDuration as clock } from '@/lib/voiceMessage'
import styles from './SongFileField.module.scss'

// The endings help where a system does not know the kind of a file
const KINDS = 'audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus'

const megabytes = new Intl.NumberFormat('en', { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 })
const percent = new Intl.NumberFormat('en', { style: 'percent' })

/** What is going on with the file, in a few words. */
const standOf = ({ name, isReading, share, file, seconds }, sent) => {
  if (sent !== null) return sent < 1 ? `Sending it, ${percent.format(sent)}` : 'Almost done'
  if (isReading) return share === null ? 'Opening it' : `Making it an MP3, ${percent.format(share)}`
  if (file) return `${clock(seconds)} · ${megabytes.format(file.size / 1024 / 1024)} · Press to pick another one`
  return !name && `MP3, WAV, M4A, FLAC or OGG, up to ${UPLOAD_SECONDS_MAX / 60} minutes`
}

/**
 * The file of a song that was made elsewhere: a press on the box, or a file dropped on it, picks one.
 * @param {Object} props
 * @param {ReturnType<typeof import('./useSongFile').default>} props.song
 * @param {(file: File) => void} props.onPick
 * @param {number | null} props.sent How much of it has been sent, 0 to 1, or null while it is not being sent.
 * @param {string} [props.error] What the form found wrong with it.
 */
export default function SongFileField({ song, onPick, sent, error }) {
  const id = useId()
  const [isOver, setIsOver] = useState(false)
  const { name, isReading, share, file, trouble } = song
  const isSending = sent !== null
  const problem = trouble || error
  const done = sent ?? share

  return (
    <div>
      <label
        className={clsx(styles.file, isOver && styles['file--over'], isSending && styles['file--busy'], problem && styles['file--wrong'])}
        onDragEnter={() => setIsOver(true)}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget) && setIsOver(false)}
        onDrop={() => setIsOver(false)}
      >
        <span className={styles.file__sign} aria-hidden="true">
          {isReading ? <Spinner size={24} /> : file ? <CheckCircleIcon size={28} weight="fill" /> : <UploadSimpleIcon size={28} />}
        </span>
        <span className={styles.file__words}>
          <strong>
            {name ? (
              <bdi>{name}</bdi>
            ) : (
              <>
                Pick the file of your song<span className={styles.file__drop}>, or drop it here</span>
              </>
            )}
          </strong>
          <span id={`${id}-stand`}>{standOf(song, sent)}</span>
        </span>
        {done !== null && <ProgressBar percent={done * 100} color="var(--text)" gradient={false} ariaLabel={isSending ? 'Sending the song' : 'Making it an MP3'} className={styles.file__bar} />}
        <input
          type="file"
          name="file"
          aria-label={name ? 'Pick another file' : 'Pick the file of your song'}
          aria-describedby={clsx(`${id}-stand`, problem && `${id}-problem`)}
          aria-invalid={Boolean(problem) || undefined}
          accept={KINDS}
          disabled={isSending}
          onChange={(event) => {
            const [picked] = event.target.files
            // The same file again after an error has to count as a new pick
            event.target.value = ''
            if (picked) onPick(picked)
          }}
        />
      </label>
      <span className={styles.file__ready} role="status">
        {file && !isSending && `${name} is ready to upload`}
      </span>
      {problem && (
        <p id={`${id}-problem`} className={styles.file__problem} role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}
