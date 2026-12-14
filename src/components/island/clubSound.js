/**
 * @file components/island/clubSound.js
 * @description The Hup Club's music, made in the browser (Web Audio, no audio file): whatever is on
 * the decks (clubLive) played from its groove (clubTracks): kick, claps, hats, bass and chord stabs,
 * minus any part the DJ cut, through the DJ's filter and, when it's on, an echo. A drop comes with a
 * build-up over the bars before it (a snare roll speeding up, a rising sweep, the kick falling away
 * for the last beat) and lands with a crash. Steps are set up just ahead on the server's beat, so
 * every browser plays the same note at the same time. Heard from `CLUB_EAR.level` (0 out of earshot,
 * 1 on the floor), which HupClub writes each frame: from afar it's quiet and muffled, opening up as
 * you walk in. useIslandSound plays it.
 */

import { BUILD_BEATS, PARTS } from './clubTracks'
import { CLUB_LIVE, beatAt, serverNow, trackAt } from './clubLive'

/** How much of the club can be heard where the visitor stands (0 to 1), written by HupClub. */
export const CLUB_EAR = { level: 0 }

// How far ahead notes are set up (the scheduler runs every ~50 ms), in seconds
const AHEAD = 0.25
// Loudest, on the dance floor
const FULL = 0.5
const MUTED = Object.fromEntries(PARTS.map((part) => [part.id, part.bit]))

/** One second of white noise, for the claps, hats and sweeps. */
function noiseBuffer(context) {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}

/** A gain that jumps to `peak` at `at` and dies away over `length` seconds. */
function envelope(context, at, peak, length) {
  const gain = context.createGain()
  gain.gain.setValueAtTime(peak, at)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  return gain
}

function kick(context, out, at) {
  const osc = context.createOscillator()
  osc.frequency.setValueAtTime(150, at)
  osc.frequency.exponentialRampToValueAtTime(45, at + 0.12)
  osc.connect(envelope(context, at, 1, 0.32)).connect(out)
  osc.start(at)
  osc.stop(at + 0.35)
}

function hiss(context, out, noise, at, { type, frequency, q = 1, peak, length }) {
  const source = context.createBufferSource()
  source.buffer = noise
  source.loop = length > 0.9
  const filter = context.createBiquadFilter()
  filter.type = type
  filter.frequency.value = frequency
  filter.Q.value = q
  source.connect(filter).connect(envelope(context, at, peak, length)).connect(out)
  source.start(at, Math.random() * 0.5)
  source.stop(at + length + 0.02)
  return filter
}

function synth(context, out, at, frequencies, { cutoff, peak, length, type = 'sawtooth' }) {
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = cutoff
  filter.Q.value = 2
  const gain = envelope(context, at, peak, length)
  filter.connect(gain).connect(out)
  for (const frequency of frequencies) {
    const osc = context.createOscillator()
    osc.type = type
    osc.frequency.value = frequency
    osc.connect(filter)
    osc.start(at)
    osc.stop(at + length + 0.02)
  }
}

/**
 * Plays sixteenth step `step` (counted on the server's beat) at `at` in the context's time, as the
 * deck `state` has it; `beatSeconds` is how long a beat lasts now.
 */
function playStep(context, out, noise, step, at, state, beatSeconds) {
  const beat = step / 4
  const inBar = step % 16
  const track = trackAt(beat, state)
  const chord = track.chords[Math.floor(beat / 4) % track.chords.length]
  const cut = (part) => (state.mutes & MUTED[part]) !== 0
  // The build-up before a drop: from BUILD_BEATS out, and the kick gone for its last beat
  const toDrop = state.drop === null ? Infinity : state.drop - beat
  const building = toDrop > 0 && toDrop <= BUILD_BEATS
  const hit = (pattern) => pattern[inBar] === 'x'
  if (hit(track.kick) && !cut('kick') && !(building && toDrop <= 1)) kick(context, out, at)
  if (hit(track.clap) && !building) hiss(context, out, noise, at, { type: 'bandpass', frequency: 1500, q: 0.8, peak: 0.55, length: 0.16 })
  if (!cut('hats')) {
    if (hit(track.hat)) hiss(context, out, noise, at, { type: 'highpass', frequency: 7000, peak: 0.22, length: 0.06 })
    else if (track.ghost && inBar % 2 === 1) hiss(context, out, noise, at, { type: 'highpass', frequency: 9000, peak: 0.06, length: 0.03 })
  }
  const octave = Number(track.bass[inBar])
  if (octave && !cut('bass') && !(building && toDrop <= 2)) synth(context, out, at, [chord.root * octave], { cutoff: 420, peak: 0.32, length: Math.min(0.22, beatSeconds * 0.45), type: 'sawtooth' })
  if (hit(track.stab) && !cut('keys')) synth(context, out, at, chord.stab.flatMap((note) => [note * 0.997, note * 1.003]), { cutoff: track.cutoff, peak: 0.07, length: 0.22, type: track.wave })
  if (building) {
    // A snare roll: eighths, then sixteenths over the last half of the build, louder as it goes
    const fast = toDrop <= BUILD_BEATS / 2
    if (fast || step % 2 === 0) hiss(context, out, noise, at, { type: 'bandpass', frequency: 1900, q: 1.2, peak: 0.12 + 0.3 * (1 - toDrop / BUILD_BEATS), length: 0.08 })
    // One sweep rising over the whole build, set off as it starts
    if (Math.abs(toDrop - BUILD_BEATS) < 0.01) {
      const length = BUILD_BEATS * beatSeconds
      const sweep = hiss(context, out, noise, at, { type: 'bandpass', frequency: 300, q: 2, peak: 0.25, length })
      sweep.frequency.exponentialRampToValueAtTime(9000, at + length)
    }
  }
  // The drop lands: a long crash over the first kick back
  if (Math.abs(toDrop) < 0.01) hiss(context, out, noise, at, { type: 'highpass', frequency: 4000, peak: 0.45, length: 1.6 })
}

/**
 * Starts the club's music in `context`, silent until `tick` is given a level. Call `tick(level)`
 * every 50 ms or so: it sets the notes just ahead up on the server's beat and eases the volume,
 * the distance's muffle, the DJ's filter and the echo.
 * @returns {{ tick: (level: number) => void }}
 */
export function startClubMusic(context) {
  const noise = noiseBuffer(context)
  // The mix goes through the DJ's filter, then (far off) a muffle letting only the low end through
  // the trees; an echo branch taps it, three sixteenths late, when the DJ turns it on
  const mix = context.createGain()
  const djFilter = context.createBiquadFilter()
  djFilter.type = 'lowpass'
  djFilter.Q.value = 4
  djFilter.frequency.value = 18000
  const muffle = context.createBiquadFilter()
  muffle.type = 'lowpass'
  muffle.frequency.value = 300
  const volume = context.createGain()
  volume.gain.value = 0
  const delay = context.createDelay(2)
  const feedback = context.createGain()
  feedback.gain.value = 0.38
  const wet = context.createGain()
  wet.gain.value = 0
  mix.connect(djFilter).connect(muffle).connect(volume).connect(context.destination)
  djFilter.connect(wet).connect(delay)
  delay.connect(feedback).connect(delay)
  delay.connect(muffle)
  let next = null
  let heard = -1
  let shaped = ''
  return {
    tick(level) {
      const now = context.currentTime
      const state = CLUB_LIVE.state
      if (Math.abs(level - heard) > 0.005) {
        heard = level
        volume.gain.setTargetAtTime(FULL * level, now, 0.3)
        muffle.frequency.setTargetAtTime(300 + 17000 * level ** 2, now, 0.3)
      }
      const beatSeconds = 60 / state.bpm
      const shape = `${state.filter}|${state.echo}|${state.bpm}`
      if (shape !== shaped) {
        shaped = shape
        djFilter.frequency.setTargetAtTime(180 * 100 ** state.filter, now, 0.08)
        delay.delayTime.setTargetAtTime(Math.min(1.9, beatSeconds * 0.75), now, 0.05)
        wet.gain.setTargetAtTime(state.echo ? 0.45 : 0, now, 0.05)
      }
      if (level <= 0 || context.state !== 'running') {
        next = null
        return
      }
      // The server's time now, and the step about to come up; a step's time is worked out from the
      // deck as it stands, so a tempo change carries straight on from the beat it was on
      const serverMs = serverNow()
      const stepAt = (step) => state.t0 + ((step / 4 - state.b0) * 60_000) / state.bpm
      const due = Math.ceil(beatAt(serverMs, state) * 4)
      if (next === null || next > due + 8 || next < due - 8) next = due
      while (stepAt(next) < serverMs + AHEAD * 1000) {
        const at = now + (stepAt(next) - serverMs) / 1000
        if (at >= now) playStep(context, mix, noise, next, at, state, beatSeconds)
        next++
      }
    },
  }
}
