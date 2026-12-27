'use client'

/**
 * @file components/intro/OwnVoice.jsx
 * @description Records an intro in the person's own voice. The recording stays in the browser until
 * the intro is saved.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { MicrophoneIcon, StopIcon } from '@phosphor-icons/react'
import { INTRO_MAX_SECONDS } from '@/config/intro'
import { LIVE_BARS, useVoiceRecorder } from '@/hooks/useVoiceRecorder'
import { openSound } from '@/lib/mp3Encode'
import { formatVoiceDuration } from '@/lib/voiceMessage'
import styles from './OwnVoice.module.scss'

const SHORTEST_PERCENT = 8

/** Records from the moment it is shown until it is stopped or the time is up. */
function Recorder({ onDone }) {
  const { status, error, elapsed, levels, finish } = useVoiceRecorder()
  const stopping = useRef(false)

  const stop = async () => {
    if (stopping.current) return
    stopping.current = true
    const { voice, problem } = await finish()
    if (!voice) return onDone({ problem })
    try {
      return onDone({ sound: await openSound(await voice.file.arrayBuffer()) })
    } catch {
      return onDone({ problem: 'This browser could not open the recording' })
    }
  }

  const failed = status === 'error'
  const isOver = status === 'recording' && elapsed >= INTRO_MAX_SECONDS
  const act = useRef(null)
  useEffect(() => {
    act.current = { stop, onDone }
  })
  useEffect(() => {
    if (failed) act.current.onDone({ problem: error })
  }, [failed, error])
  useEffect(() => {
    if (isOver) act.current.stop()
  }, [isOver])

  const bars = [...Array.from({ length: Math.max(0, LIVE_BARS - levels.length) }, () => 0), ...levels]

  return (
    <div className={styles.voice__recorder} role="group" aria-label="Recording">
      <button type="button" className={clsx(styles.voice__button, styles['voice__button--stop'])} onClick={stop} disabled={status !== 'recording'}>
        <StopIcon size={16} weight="fill" aria-hidden />
        Stop
      </button>
      <span className={styles.voice__levels} aria-hidden="true">
        {bars.map((level, index) => (
          <span key={index} style={{ height: `${Math.max(SHORTEST_PERCENT, level * 100)}%` }} />
        ))}
      </span>
      <span className={styles.voice__time} role="timer">
        {`${formatVoiceDuration(elapsed)} / ${formatVoiceDuration(INTRO_MAX_SECONDS)}`}
      </span>
    </div>
  )
}

/**
 * @param {Object} props
 * @param {boolean} props.recorded There is a recording already.
 * @param {boolean} props.recording The microphone is on.
 * @param {string} [props.note] What there is to say about the recording.
 * @param {boolean} [props.disabled]
 * @param {(recording: boolean) => void} props.onRecording
 * @param {(sound: AudioBuffer) => void} props.onSound
 */
export default function OwnVoice({ recorded, recording, note, disabled = false, onRecording, onSound }) {
  const [problem, setProblem] = useState(null)

  const done = (result) => {
    onRecording(false)
    setProblem(result.problem ?? null)
    if (result.sound) onSound(result.sound)
  }

  const ready = recorded ? 'Recorded. Press play above to hear it.' : 'Read your text out loud. You can record it as often as you like.'

  return (
    <div className={styles.voice}>
      {recording ? (
        <Recorder onDone={done} />
      ) : (
        <button
          type="button"
          className={styles.voice__button}
          disabled={disabled}
          onClick={() => {
            setProblem(null)
            onRecording(true)
          }}
        >
          <MicrophoneIcon size={18} weight="fill" aria-hidden />
          {recorded ? 'Record again' : 'Record'}
        </button>
      )}
      <p className={clsx(styles.voice__note, problem && styles['voice__note--problem'])} role="status">
        {problem ?? (recording ? 'Read your text out loud.' : (note ?? ready))}
      </p>
    </div>
  )
}
