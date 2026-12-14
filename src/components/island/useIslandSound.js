/**
 * @file components/island/useIslandSound.js
 * @description Hup Island's sound, and the state of the button that turns it on and off. The sea is
 * made in the browser (Web Audio: soft brown noise through a low-pass filter, swelling slowly like
 * waves), so it needs no audio file. An owner's own sound (an upload saved with their island) loops
 * for visitors nearby: it fades in as you walk toward the island, is at its fullest standing on it,
 * and fades out as you leave (`level`, from Plots' SoundWatch), with the sea dipped under it.
 * The Hup Club's music (clubSound) plays the same way, louder and clearer as you near the club.
 * Browsers only start audio after a tap or key press, so nothing plays until the visitor does
 * something. The on/off choice is remembered per browser.
 */

import { useEffect, useRef, useState } from 'react'
import { SpeakerHighIcon, SpeakerSlashIcon } from '@phosphor-icons/react'
import { resolveStorageGatewayUrl } from '@/lib/storageHelper'
import { CLUB_EAR, startClubMusic } from './clubSound'

const SOUND_KEY = 'hup:island-sound'
const OWNER_FULL = 0.8
const SEA_LEVEL = 0.3
// The sea under an owner's sound, at its fullest
const SEA_UNDER_OWNER = 0.1
// How fast the owner's volume follows its target (share of the way per 50 ms step)
const EASE = 0.18

/** Two seconds of brown noise: the hiss of surf, without the harshness of white noise. */
function surfBuffer(context) {
  const length = context.sampleRate * 2
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
    data[i] = last * 3.5
  }
  return buffer
}

/** The sea: looping surf through a low-pass, its level breathing on a slow wave. Returns its gain. */
function startSea(context) {
  const source = context.createBufferSource()
  source.buffer = surfBuffer(context)
  source.loop = true
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 650
  const swell = context.createGain()
  swell.gain.value = 0.7
  const lfo = context.createOscillator()
  lfo.frequency.value = 0.09
  const depth = context.createGain()
  depth.gain.value = 0.3
  lfo.connect(depth).connect(swell.gain)
  const level = context.createGain()
  level.gain.value = 0
  source.connect(filter).connect(swell).connect(level).connect(context.destination)
  source.start()
  lfo.start()
  return level
}

/**
 * @param {string|null} url the nearest owner's sound, if any is in earshot
 * @param {number} level 0 (out of earshot) to 1 (standing on the island)
 * @returns {{ on: boolean, live: boolean, toggle: () => void, Icon: Function }} for the on/off button and the speakers
 */
export default function useIslandSound(url, level) {
  const [on, setOn] = useState(() => {
    try {
      return window.localStorage.getItem(SOUND_KEY) !== 'off'
    } catch {
      return true
    }
  })
  const [started, setStarted] = useState(false)
  const player = useRef(null)
  const target = useRef(0)
  // The switch and how near an owner's sound is, for the steady tick that also plays the club
  const heard = useRef({ on, owner: 0 })

  // Audio may start after the visitor's first tap or key press
  useEffect(() => {
    if (started) return undefined
    const start = () => setStarted(true)
    window.addEventListener('pointerdown', start, { once: true })
    window.addEventListener('keydown', start, { once: true })
    return () => {
      window.removeEventListener('pointerdown', start)
      window.removeEventListener('keydown', start)
    }
  }, [started])

  // The sea, and one looping player for owners' sounds eased toward its target volume
  useEffect(() => {
    if (!started) return undefined
    const context = new AudioContext()
    const sea = startSea(context)
    const club = startClubMusic(context)
    const element = new Audio()
    element.loop = true
    element.volume = 0
    player.current = { context, sea, element, url: null }
    let seaLevel = -1
    const ease = window.setInterval(() => {
      const next = element.volume + (target.current - element.volume) * EASE
      element.volume = Math.abs(next - target.current) < 0.01 ? target.current : next
      if (element.volume === 0 && !element.paused) element.pause()
      // The club, and the sea dipped under whichever of it and an owner's sound is nearer
      const { on: playing, owner } = heard.current
      const clubLevel = playing ? CLUB_EAR.level : 0
      club.tick(clubLevel)
      const seaTarget = playing ? SEA_LEVEL - (SEA_LEVEL - SEA_UNDER_OWNER) * Math.max(owner, clubLevel) : 0
      if (Math.abs(seaTarget - seaLevel) > 0.005) {
        seaLevel = seaTarget
        sea.gain.setTargetAtTime(seaTarget, context.currentTime, 0.4)
      }
    }, 50)
    return () => {
      window.clearInterval(ease)
      element.pause()
      element.removeAttribute('src')
      context.close()
      player.current = null
    }
  }, [started])

  // Follow the switch and the island in earshot: the sea dips as an owner's sound rises
  useEffect(() => {
    const state = player.current
    if (!state) return
    const { context, element } = state
    const source = on && url ? resolveStorageGatewayUrl(url) || url : null
    const owner = source ? level : 0
    if (on && context.state === 'suspended') context.resume()
    heard.current = { on, owner }
    target.current = OWNER_FULL * owner
    if (source && state.url !== source) {
      element.volume = 0
      element.src = source
      state.url = source
    }
    if (target.current > 0 && element.paused) element.play().catch(() => {})
  }, [url, level, on, started])

  const toggle = () => {
    const next = !on
    setOn(next)
    setStarted(true)
    try {
      window.localStorage.setItem(SOUND_KEY, next ? 'on' : 'off')
    } catch {}
  }

  // `live`: sound is on and the browser has let audio start
  return { on, live: on && started, toggle, Icon: on ? SpeakerHighIcon : SpeakerSlashIcon }
}
