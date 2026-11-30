'use client'

/**
 * @file Globe.jsx
 * @description A Hup globe, drawn from a rolled globe (lib/globeSeed's rollGlobe, with any decor
 * from placeDecor). The caller rolls it, so the page decides which seed and which decor show; the
 * three.js scene that draws it is imported on mount and only on mount, so three.js never reaches
 * a page that doesn't show one. A new globe object (another seed, a decor piece tried on)
 * rebuilds the scene; memoise it in the caller.
 *
 * With `sound`, a speaker button turns on the globe's soundscape (lib/globeAmbience, also
 * loaded on demand). It is off until the viewer asks for it; the choice is remembered in this
 * browser, and a remembered "on" waits for the viewer's first tap, since browsers won't start
 * audio before one. Sound pauses while the tab is hidden, and tapping the globe chimes.
 *
 * `onReady` receives the scene's handle ({ snapshot, exportGlb }) once it is drawing, for
 * callers that need a still or a 3D file of it — the mint flow, a share card.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { SpeakerHighIcon, SpeakerSlashIcon } from '@phosphor-icons/react'
import { loadGlobeFont } from '@/lib/globeFont'
import { Spinner } from '@/components/Loading'
import styles from './Globe.module.scss'

const SOUND_KEY = 'hup:globe-sound'

let scenePromise = null
const loadScene = () => {
  if (!scenePromise) scenePromise = import('@/lib/globeScene')
  return scenePromise
}

let ambiencePromise = null
const loadAmbience = () => {
  if (!ambiencePromise) ambiencePromise = import('@/lib/globeAmbience')
  return ambiencePromise
}

const readSoundPreference = () => {
  try {
    return localStorage.getItem(SOUND_KEY) === 'on'
  } catch {
    return false
  }
}

const writeSoundPreference = (on) => {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off')
  } catch {
    // Storage blocked: the toggle still works for this visit
  }
}

export default function Globe({ globe, className, interactive = true, transparent = false, sound = false, onReady, label }) {
  const canvasRef = useRef(null)
  const onReadyRef = useRef(onReady)
  const ambienceRef = useRef(null)
  // What the viewer last asked for; a start that finishes loading after an "off" bails out
  const wantSoundRef = useRef(false)
  const [status, setStatus] = useState('loading')
  // The sound button only renders once the scene is ready, after hydration, so reading the
  // remembered choice here can't make the server and client markup disagree
  const [soundOn, setSoundOn] = useState(() => sound && readSoundPreference())
  // The soundscape follows the seed alone, so trying decor on doesn't restart it
  const soundGlobe = useMemo(() => globe, [globe.seed]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onReadyRef.current = onReady
  }, [onReady])

  useEffect(() => {
    let cancelled = false
    let handle = null
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    Promise.all([loadScene(), loadGlobeFont()])
      .then(([{ createGlobeScene }, writingFont]) => {
        if (cancelled || !canvasRef.current) return
        handle = createGlobeScene(canvasRef.current, globe, { reducedMotion, interactive, transparent, writingFont })
        setStatus('ready')
        onReadyRef.current?.(handle)
      })
      .catch((error) => {
        console.error('Globe scene failed to start', error)
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
      handle?.dispose()
      onReadyRef.current?.(null)
    }
  }, [globe, interactive, transparent])

  // --- Sound ---

  // One soundscape per globe; a new seed gets a new one
  useEffect(() => {
    return () => {
      ambienceRef.current?.dispose()
      ambienceRef.current = null
    }
  }, [soundGlobe])

  const startSound = useCallback(async () => {
    const { createGlobeAmbience } = await loadAmbience()
    if (!wantSoundRef.current) return
    if (!ambienceRef.current) ambienceRef.current = createGlobeAmbience(soundGlobe)
    await ambienceRef.current.start()
  }, [soundGlobe])

  const toggleSound = useCallback(() => {
    const next = !soundOn
    wantSoundRef.current = next
    setSoundOn(next)
    writeSoundPreference(next)
    if (next) startSound().catch((error) => console.error('Globe sound failed to start', error))
    else ambienceRef.current?.stop()
  }, [soundOn, startSound])

  // A remembered "on" starts on the first tap anywhere, since audio needs one
  useEffect(() => {
    if (!sound || !readSoundPreference()) return
    wantSoundRef.current = true
    const begin = () => startSound().catch(() => {})
    window.addEventListener('pointerdown', begin, { once: true })
    return () => window.removeEventListener('pointerdown', begin)
  }, [sound, startSound])

  useEffect(() => {
    if (!soundOn) return
    const onVisibility = () => {
      if (document.hidden) ambienceRef.current?.stop()
      else if (wantSoundRef.current) ambienceRef.current?.start()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [soundOn])

  const onGlobePointerDown = () => {
    if (soundOn) ambienceRef.current?.chime()
  }

  return (
    <div className={clsx(styles.globe, interactive && styles['globe--interactive'], className)}>
      <canvas
        ref={canvasRef}
        className={clsx(styles.globe__canvas, status === 'ready' && styles['globe__canvas--ready'])}
        role="img"
        aria-label={label || `${globe.biome.name} globe, ${globe.rarity.tier}`}
        onPointerDown={onGlobePointerDown}
      />
      {sound && status === 'ready' && (
        <button
          type="button"
          className={clsx(styles.globe__sound, soundOn && styles['globe__sound--on'])}
          aria-pressed={soundOn}
          aria-label="Globe sound"
          title="Globe sound"
          onClick={toggleSound}
        >
          {soundOn ? <SpeakerHighIcon size={18} weight="bold" aria-hidden="true" /> : <SpeakerSlashIcon size={18} weight="bold" aria-hidden="true" />}
        </button>
      )}
      {status === 'loading' && (
        <div className={styles.globe__status}>
          <Spinner size={28} label="Loading globe" />
        </div>
      )}
      {status === 'error' && (
        <p className={clsx(styles.globe__status, styles['globe__status--error'])}>This globe needs WebGL to show.</p>
      )}
    </div>
  )
}
