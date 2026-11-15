'use client'

import { useId, useMemo } from 'react'
import clsx from 'clsx'
import {
  CoinsIcon,
  PowerIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SpeakerHighIcon,
  SpeakerXIcon,
} from '@phosphor-icons/react'
import { RADIO_FREQ_MAX, RADIO_FREQ_MIN, RADIO_FREQ_STEP } from '@/config/radio'
import { freqLabel } from '@/lib/radio/shared'
import { useRadioStore } from '@/stores/useRadioStore'
import { Spinner } from '@/components/Loading'
import styles from './RadioSet.module.scss'

// The two ends, and every 10 MHz between them
const SCALE_LABELS = [
  RADIO_FREQ_MIN,
  ...Array.from({ length: Math.floor(RADIO_FREQ_MAX / 100) }, (_, index) => (index + 1) * 100).filter((value) => value > RADIO_FREQ_MIN && value < RADIO_FREQ_MAX),
  RADIO_FREQ_MAX,
]
// Megahertz across the band, for one scale tick each
const SCALE_MHZ = (RADIO_FREQ_MAX - RADIO_FREQ_MIN) / 10
const SIGNAL_BARS = [1, 2, 3, 4]

const position = (freq) => ((freq - RADIO_FREQ_MIN) / (RADIO_FREQ_MAX - RADIO_FREQ_MIN)) * 100

const SIGNAL_LABEL = { off: 'OFF', tuning: 'TUNING', locked: 'LOCKED', static: 'NO SIGNAL', offair: 'OFF AIR' }
const SIGNAL_STRENGTH = { off: 0, tuning: 1, static: 0, offair: 2, locked: 4 }

/** The next held frequency up or down the dial from `freq`, wrapping at the ends. */
export const seekStation = (stations, freq, direction) => {
  const held = (stations ?? []).map((station) => station.freq).sort((a, b) => a - b)
  if (!held.length) return null
  if (direction > 0) return held.find((value) => value > freq) ?? held[0]
  return [...held].reverse().find((value) => value < freq) ?? held[held.length - 1]
}

/** One line saying what the speaker is doing. Shared with the docked radio (RadioDock). */
export const statusLine = (signal, nowPlaying, freq) => {
  if (signal === 'off') return 'Press power to listen'
  if (signal === 'tuning') return 'Tuning…'
  if (signal === 'locked') return nowPlaying?.title || 'On air'
  if (signal === 'offair') return `${nowPlaying?.stationName || `${freqLabel(freq)} FM`} is off air`
  return `Nothing on ${freqLabel(freq)} FM — it's free to own`
}

/**
 * Hup Radio's receiver on /radio, drawn as a small retro set: dial window, amber readout, signal
 * bars and the controls. Away from /radio the docked tabletop radio (RadioDock) plays instead;
 * both drive the same useRadioStore, so they are always in step.
 *
 * @param {object[]} [props.stations] The dial's held stations, for markers and seek.
 * @param {(() => void)|null} [props.onTip] Shown as a Tip button when given.
 * @param {string} [props.className]
 */
export default function RadioSet({ stations = [], onTip = null, className }) {
  const freq = useRadioStore((state) => state.freq)
  const powered = useRadioStore((state) => state.powered)
  const volume = useRadioStore((state) => state.volume)
  const signal = useRadioStore((state) => state.signal)
  const nowPlaying = useRadioStore((state) => state.nowPlaying)
  const buffering = useRadioStore((state) => state.buffering)
  const setFreq = useRadioStore((state) => state.setFreq)
  const setVolume = useRadioStore((state) => state.setVolume)
  const togglePower = useRadioStore((state) => state.togglePower)

  const dialId = useId()
  const volumeId = useId()
  const shownSignal = powered ? signal : 'off'
  const strength = SIGNAL_STRENGTH[shownSignal] ?? 0
  const stationName = nowPlaying?.stationName || stations.find((station) => station.freq === freq)?.name || ''
  // The track's cover, else the station logo; nothing while the radio is off
  const artwork = powered ? nowPlaying?.artwork || stations.find((station) => station.freq === freq)?.logoUrl || null : null

  const markers = useMemo(() => stations.map((station) => ({ freq: station.freq, live: station.onAir })), [stations])

  const seek = (direction) => {
    const next = seekStation(stations, freq, direction)
    if (next !== null) setFreq(next)
    else setFreq(freq + direction * RADIO_FREQ_STEP)
  }

  const readout = (
    <div className={styles.radio__readout} aria-live="polite">
      <span className={clsx(styles.radio__digits, !powered && styles['radio__digits--dim'])}>{freqLabel(freq)}</span>
      <span className={styles.radio__band}>FM</span>
    </div>
  )

  const signalMeter = (
    <div className={styles.radio__signal} title={SIGNAL_LABEL[shownSignal]}>
      <span className={styles.radio__bars} aria-hidden="true">
        {SIGNAL_BARS.map((bar) => (
          <span key={bar} className={clsx(styles.radio__bar, bar <= strength && styles['radio__bar--on'])} style={{ '--bar': bar }} />
        ))}
      </span>
      <span className={styles.radio__lock}>{SIGNAL_LABEL[shownSignal]}</span>
    </div>
  )

  const controls = (
    <div className={styles.radio__controls}>
      <button type="button" className={styles.radio__key} onClick={() => seek(-1)} aria-label="Previous station">
        <SkipBackIcon size={18} weight="fill" />
      </button>
      <button
        type="button"
        className={clsx(styles.radio__power, powered && styles['radio__power--on'])}
        onClick={togglePower}
        aria-label={powered ? 'Turn the radio off' : 'Turn the radio on'}
        aria-pressed={powered}
      >
        <PowerIcon size={22} weight="bold" />
      </button>
      <button type="button" className={styles.radio__key} onClick={() => seek(1)} aria-label="Next station">
        <SkipForwardIcon size={18} weight="fill" />
      </button>
    </div>
  )

  return (
    <section className={clsx(styles.radio, className)} aria-label="Hup Radio receiver">
      <header className={styles.radio__top}>
        <span className={styles.radio__brand}>
          <span className={clsx(styles.radio__led, powered && styles['radio__led--on'])} aria-hidden="true" />
          HUP RADIO
        </span>
        {signalMeter}
      </header>

      <div className={styles.radio__window}>
        <div className={styles.radio__scale} style={{ '--scale-mhz': SCALE_MHZ }} aria-hidden="true">
          {SCALE_LABELS.map((value) => (
            <span
              key={value}
              className={styles.radio__label}
              // The end labels hang inward so 88 and 108 are not clipped by the window
              style={{ '--at': `${position(value)}%`, '--shift': value === RADIO_FREQ_MIN ? '0%' : value === RADIO_FREQ_MAX ? '-100%' : '-50%' }}
            >
              {value / 10}
            </span>
          ))}
          {markers.map((marker) => (
            <span
              key={marker.freq}
              className={clsx(styles.radio__marker, marker.live && styles['radio__marker--live'])}
              style={{ '--at': `${position(marker.freq)}%` }}
            />
          ))}
        </div>
        <label htmlFor={dialId} className={styles['radio__sr-only']}>
          Frequency
        </label>
        <input
          id={dialId}
          type="range"
          className={styles.radio__dial}
          min={RADIO_FREQ_MIN}
          max={RADIO_FREQ_MAX}
          step={RADIO_FREQ_STEP}
          value={freq}
          aria-valuetext={`${freqLabel(freq)} FM${stationName ? `, ${stationName}` : ''}`}
          onChange={(event) => setFreq(Number(event.target.value))}
        />
      </div>

      <div className={styles.radio__face}>
        {artwork && <img className={styles.radio__art} src={artwork} alt="" />}
        {readout}
        <div className={styles.radio__now}>
          <span className={styles.radio__title}>
            {powered && buffering && <Spinner size={11} className={styles.radio__loading} label="Loading the track" />}
            {statusLine(shownSignal, nowPlaying, freq)}
          </span>
          {stationName && <span className={styles.radio__station}>{stationName}</span>}
        </div>
      </div>

      <footer className={styles.radio__deck}>
        {controls}
        <div className={styles.radio__volume}>
          <button
            type="button"
            className={styles.radio__key}
            onClick={() => setVolume(volume > 0 ? 0 : 0.8)}
            aria-label={volume > 0 ? 'Mute' : 'Unmute'}
          >
            {volume > 0 ? <SpeakerHighIcon size={16} weight="fill" /> : <SpeakerXIcon size={16} weight="fill" />}
          </button>
          <label htmlFor={volumeId} className={styles['radio__sr-only']}>
            Volume
          </label>
          <input
            id={volumeId}
            type="range"
            className={styles.radio__knob}
            min={0}
            max={100}
            step={1}
            value={Math.round(volume * 100)}
            style={{ '--control-value': Math.round(volume * 100) }}
            aria-valuetext={`${Math.round(volume * 100)}%`}
            onChange={(event) => setVolume(Number(event.target.value) / 100)}
          />
        </div>
        {onTip && (
          <button type="button" className={styles.radio__tip} onClick={onTip}>
            <CoinsIcon size={16} weight="fill" />
            Tip
          </button>
        )}
      </footer>
    </section>
  )
}
