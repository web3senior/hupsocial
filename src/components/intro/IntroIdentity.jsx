'use client'

/**
 * @file components/intro/IntroIdentity.jsx
 * @description The top of a profile that can introduce itself: who it is on the left and, where the
 * round picture would be, their picture as a small hologram on the right. While it talks its words
 * stand in the place of the name, so nothing on the page moves. Silent until it is pressed.
 */

import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { PlayIcon, StopIcon } from '@phosphor-icons/react'
import { Rise } from 'cube-motion/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { textTake } from '@/lib/intro/take'
import IntroWords from './IntroWords'
import PictureHologram from './PictureHologram'
import { useIntro } from './useIntro'
import { useTilt } from './useTilt'
import styles from './IntroIdentity.module.scss'

const secondsLong = new Intl.NumberFormat('en', { style: 'unit', unit: 'second', unitDisplay: 'long', maximumFractionDigits: 0 })
const RING_MS = 200

/**
 * @param {Object} props
 * @param {string} props.name
 * @param {string} props.picture
 * @param {string} props.text What it says.
 * @param {number} [props.seconds] How long that takes, when it is known.
 * @param {string} props.locale The language it is in.
 * @param {() => Promise<AudioBuffer>} [props.load] The recording. Without one the browser reads the
 *   text. The same function as long as it is the same recording.
 * @param {boolean} [props.own] It is the person's own voice, not a machine's.
 * @param {string} props.light The colour of the hologram.
 * @param {'stone' | 'night' | 'gold'} [props.base]
 * @param {boolean} [props.universal] It is a Universal Profile.
 * @param {boolean} [props.disabled] It cannot be pressed, and stops if it was talking.
 * @param {() => void} [props.onPictureError]
 * @param {(silent: boolean) => void} [props.onVoice] Told at every start, and again if no voice came.
 * @param {string} [props.figureClassName]
 * @param {import('react').ReactNode} [props.extras] What hangs on the picture; gone while it talks.
 * @param {import('react').ReactNode} props.children The name and what stands under it.
 */
export default function IntroIdentity({
  name,
  picture,
  text,
  seconds,
  locale,
  load,
  own = false,
  light,
  base,
  universal,
  disabled = false,
  onPictureError,
  onVoice,
  className,
  figureClassName,
  extras,
  children,
}) {
  const { phase, take, say, stop, read } = useIntro()
  const { camera, turning, hands } = useTilt()
  const [share, setShare] = useState(0)
  const written = useMemo(() => textTake(text), [text])
  const talking = phase === 'talking'

  // Other words, or the same in another voice, are another intro
  useEffect(() => stop, [written, load, disabled, stop])

  useEffect(() => {
    if (!talking) return undefined
    const timer = setInterval(() => setShare(Math.min(1, Math.max(0, read().time / take.seconds))), RING_MS)
    return () => {
      clearInterval(timer)
      setShare(0)
    }
  }, [talking, read, take])

  const toggle = () => {
    if (disabled) return undefined
    if (phase !== 'silent') return stop()
    onVoice?.(false)
    return say(written, {
      load,
      locale,
      onVoiceless: () => onVoice?.(true),
      onFail: (error) => toast(error.message, 'error'),
    })
  }

  const whose = own ? 'Own voice' : 'AI voice'
  const label = phase === 'silent' ? `Meet ${name}` : 'Stop'
  const length = secondsLong.format(Math.max(1, seconds ?? written.seconds))

  return (
    <header className={clsx(styles.identity, talking && styles['identity--talking'], className)} style={{ '--light': light }} {...hands}>
      <div className={styles.identity__left}>
        <div className={styles.identity__names} inert={talking}>
          {children}
        </div>
        <IntroWords className={styles.identity__words} lines={(take ?? written).lines} locale={locale} talking={talking} read={read} />
        <Rise as="p" show={talking} className={styles.identity__voice}>
          {whose}
        </Rise>
        <p className={styles.identity__whole} lang={locale}>
          {`Introduction: ${text}`}
        </p>
      </div>

      <div className={clsx(styles.identity__figure, figureClassName)}>
        <PictureHologram
          camera={camera}
          turning={turning}
          picture={picture}
          alt={name}
          base={base}
          universal={universal}
          talking={talking}
          read={read}
          onPictureError={onPictureError}
          onClick={toggle}
        />

        {extras && (
          <div className={styles.identity__extras} inert={talking}>
            {extras}
          </div>
        )}

        {talking && <progress className={styles.identity__whole} aria-label="Intro playback" value={share} max={1} />}
        <button
          type="button"
          className={styles.identity__button}
          style={{ '--intro-progress': `${share * 100}%` }}
          onClick={toggle}
          disabled={disabled}
          aria-label={label}
          title={phase === 'silent' ? `${label}: ${length}, ${whose}` : label}
        >
          {phase === 'loading' && <Spinner size={16} label="Loading the intro" />}
          {phase === 'talking' && <StopIcon size={14} weight="fill" aria-hidden />}
          {phase === 'silent' && <PlayIcon size={14} weight="fill" aria-hidden />}
        </button>
      </div>
    </header>
  )
}
