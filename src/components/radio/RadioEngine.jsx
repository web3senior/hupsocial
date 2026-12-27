'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRadioStation } from '@/hooks/useRadio'
import { onAirPosition, freqLabel } from '@/lib/radio/shared'
import { endSound, startSound } from '@/lib/soundTurn'
import { useRadioStore } from '@/stores/useRadioStore'

// The dial settles before the station is asked for, so dragging across it does not fire a request per tenth
const TUNE_SETTLE_MS = 250
// Static sits well under the music so a dead frequency hisses rather than blares
const STATIC_LEVEL = 0.08
const OFF_AIR_LEVEL = 0.03

/** One looping buffer of white noise for the static between stations. */
const makeNoise = (context) => {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1
  return buffer
}

/**
 * The radio's one audio output, mounted once in ClientLayout so the broadcast keeps playing while
 * the listener moves around Hup. It reads the tuned frequency and power from useRadioStore, joins
 * the station's broadcast at the moment every other listener is hearing, and hisses static when
 * nothing is on air. Renders only the <audio> element.
 */
export default function RadioEngine() {
  const freq = useRadioStore((state) => state.freq)
  const powered = useRadioStore((state) => state.powered)
  const held = useRadioStore((state) => state.held)
  const volume = useRadioStore((state) => state.volume)
  const setSignal = useRadioStore((state) => state.setSignal)
  const setPowered = useRadioStore((state) => state.setPowered)
  const setHeld = useRadioStore((state) => state.setHeld)
  const setBuffering = useRadioStore((state) => state.setBuffering)

  const audioRef = useRef(null)
  const noiseRef = useRef(null)
  const [settledFreq, setSettledFreq] = useState(freq)
  // Bumped when a track ends, to rejoin the broadcast at the next one
  const [cue, setCue] = useState(0)

  useEffect(() => {
    const timer = setTimeout(() => setSettledFreq(freq), TUNE_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [freq])

  const { data } = useRadioStation(powered ? settledFreq : null)
  // A refetch of the same frequency keeps playing; only another frequency's answer means tuning
  const tuning = powered && (freq !== settledFreq || data?.freq !== settledFreq)

  // --- Static ---

  const setStatic = useCallback((level) => {
    if (level <= 0 && !noiseRef.current) return
    if (!noiseRef.current) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext
      if (!AudioContextClass) return
      const context = new AudioContextClass()
      const gain = context.createGain()
      gain.gain.value = 0
      const filter = context.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = 2200
      filter.Q.value = 0.6
      const source = context.createBufferSource()
      source.buffer = makeNoise(context)
      source.loop = true
      source.connect(filter).connect(gain).connect(context.destination)
      source.start()
      noiseRef.current = { context, gain }
    }
    const { context, gain } = noiseRef.current
    if (level > 0 && context.state === 'suspended') context.resume().catch(() => {})
    gain.gain.setTargetAtTime(level, context.currentTime, 0.05)
  }, [])

  useEffect(
    () => () => {
      noiseRef.current?.context.close().catch(() => {})
      noiseRef.current = null
    },
    [],
  )

  // --- One sound at a time ---

  // A song that starts turns the radio off; a talking intro only silences it while it lasts
  useEffect(() => {
    if (!powered) return undefined
    startSound('radio', { pause: ({ brief } = {}) => (brief ? setHeld(true) : setPowered(false)), resume: () => setHeld(false) })
    return () => endSound('radio')
  }, [powered, setPowered, setHeld])

  // --- Broadcast ---

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    if (!powered || held) {
      audio.pause()
      setStatic(0)
      setBuffering(false)
      return
    }
    if (tuning) {
      audio.pause()
      setBuffering(false)
      setStatic(STATIC_LEVEL * volume)
      setSignal('tuning', null)
      return
    }

    const station = data?.station
    const tracks = data?.tracks ?? []
    if (!station?.onAir || !tracks.length) {
      audio.pause()
      setBuffering(false)
      setStatic((station ? OFF_AIR_LEVEL : STATIC_LEVEL) * volume)
      setSignal(
        station ? 'offair' : 'static',
        station ? { freq: settledFreq, label: freqLabel(settledFreq), stationName: station.name, owner: station.owner, artwork: station.logoUrl } : null,
      )
      return
    }

    const position = onAirPosition(tracks, station.epochMs, Date.now() + (data.clockOffsetMs ?? 0))
    if (!position) return
    const track = tracks[position.index]
    setStatic(0)
    if (audio.dataset.trackId !== String(track.id)) {
      audio.src = track.url
      audio.dataset.trackId = String(track.id)
      // Shown as a small spinner on both radios until the first sound plays
      setBuffering(true)
      // preload="none" keeps an idle radio off the network, so a new source has to be asked for
      // explicitly or loadedmetadata never fires
      audio.load()
    }
    const seekTo = position.offsetMs / 1000
    const join = () => {
      // Within two seconds counts as in sync; seeking for less only stutters
      if (Math.abs(audio.currentTime - seekTo) > 2) audio.currentTime = seekTo
      // Paused again before it began is no reason to turn the radio off
      audio.play().catch((error) => error?.name !== 'AbortError' && setPowered(false))
    }
    if (audio.readyState >= 1) join()
    else audio.addEventListener('loadedmetadata', join, { once: true })

    setSignal('locked', {
      freq: settledFreq,
      label: freqLabel(settledFreq),
      stationName: station.name,
      owner: station.owner,
      title: track.title,
      trackId: track.id,
      // A track's own cover, else the station logo
      artwork: track.coverUrl || station.logoUrl || null,
    })

    return () => audio.removeEventListener('loadedmetadata', join)
    // `volume` is deliberately absent: changing it must not rejoin the broadcast
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [powered, held, tuning, data, settledFreq, cue, setSignal, setStatic, setPowered, setBuffering])

  // Volume moves both outputs without touching the broadcast
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume
    if (useRadioStore.getState().held) return
    const signal = useRadioStore.getState().signal
    if (signal === 'static' || signal === 'tuning') setStatic(STATIC_LEVEL * volume)
    else if (signal === 'offair') setStatic(OFF_AIR_LEVEL * volume)
  }, [volume, setStatic])

  // --- Lock screen ---

  const nowPlaying = useRadioStore((state) => state.nowPlaying)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    if (!powered || !nowPlaying?.title) return
    const shown = new MediaMetadata({
      title: nowPlaying.title,
      artist: `${nowPlaying.label} FM${nowPlaying.stationName ? ` · ${nowPlaying.stationName}` : ''}`,
      album: 'Hup Radio',
      ...(nowPlaying.artwork ? { artwork: [{ src: nowPlaying.artwork }] } : {}),
    })
    navigator.mediaSession.metadata = shown
    navigator.mediaSession.setActionHandler('pause', () => setPowered(false))
    navigator.mediaSession.setActionHandler('stop', () => setPowered(false))
    return () => {
      // The music player may have taken over the lock screen by now
      if (navigator.mediaSession.metadata !== shown) return
      navigator.mediaSession.metadata = null
      navigator.mediaSession.setActionHandler('pause', null)
      navigator.mediaSession.setActionHandler('stop', null)
    }
  }, [powered, nowPlaying, setPowered])

  return (
    <audio
      ref={audioRef}
      preload="none"
      hidden
      onEnded={() => setCue((value) => value + 1)}
      // Playback stopped to wait for more of the file, or sound is coming out again
      onWaiting={() => powered && setBuffering(true)}
      onPlaying={() => setBuffering(false)}
      // A broken file is skipped like a dead track: rejoin, and the broadcast has moved on by then
      onError={() => {
        if (powered) setTimeout(() => setCue((value) => value + 1), 2000)
      }}
    />
  )
}
