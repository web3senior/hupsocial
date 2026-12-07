/**
 * @file lib/uiSounds.js
 * @description Short interface cues, synthesized on the spot: nothing to download or decode, and
 * silence wherever Web Audio is missing or the tab is in the background.
 */

// Each cue is one or more tones: pitch glides from `from` to `to` Hz while the volume swells to
// `gain` and fades, starting `at` ms into the cue
const CUES = {
  // A rising blip as your own message leaves
  send: [{ wave: 'sine', from: 520, to: 1040, at: 0, durationMs: 110, gain: 0.06 }],
  // Someone else's message: two soft falling notes
  receive: [
    { wave: 'sine', from: 880, to: 880, at: 0, durationMs: 180, gain: 0.09 },
    { wave: 'sine', from: 660, to: 660, at: 120, durationMs: 260, gain: 0.075 },
  ],
}

// A cue asked for again this soon is one event heard twice (two polls catching the same line)
const REPEAT_GAP_MS = { receive: 2_000 }

const ATTACK_S = 0.012
const SILENT = 0.0001

let context = null
const lastPlayed = {}

/** The page's one audio context, made on first use; null where Web Audio is missing. */
const audio = () => {
  if (context) return context
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!AudioContextClass) return null
  context = new AudioContextClass()
  return context
}

// A message arrives from a poll, not a tap, and browsers keep audio started outside a tap or key
// press paused. So the context is made, or woken, on the visitor's first one, and stays running
// for the cues that come later
if (typeof window !== 'undefined') {
  const unlock = () => {
    try {
      const ready = audio()
      if (!ready) return
      if (ready.state === 'suspended') ready.resume().catch(() => {})
      if (ready.state !== 'running') return
    } catch {
      return
    }
    for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, unlock, true)
  }
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, unlock, { capture: true, passive: true })
}

/**
 * Plays a cue by name. Audio may only start once the visitor has tapped or typed on the page, so a
 * cue for a message arriving before that stays silent.
 */
export const playCue = (name) => {
  const tones = CUES[name]
  if (!tones || typeof window === 'undefined' || document.hidden) return
  const now = Date.now()
  if (now - (lastPlayed[name] ?? 0) < (REPEAT_GAP_MS[name] ?? 0)) return
  lastPlayed[name] = now
  try {
    if (!audio()) return
    if (context.state === 'suspended') context.resume().catch(() => {})

    for (const tone of tones) {
      const start = context.currentTime + tone.at / 1000
      const end = start + tone.durationMs / 1000
      const oscillator = context.createOscillator()
      const volume = context.createGain()
      oscillator.type = tone.wave
      oscillator.frequency.setValueAtTime(tone.from, start)
      oscillator.frequency.exponentialRampToValueAtTime(tone.to, end)
      volume.gain.setValueAtTime(SILENT, start)
      volume.gain.exponentialRampToValueAtTime(tone.gain, start + ATTACK_S)
      volume.gain.exponentialRampToValueAtTime(SILENT, end)
      oscillator.connect(volume).connect(context.destination)
      oscillator.start(start)
      oscillator.stop(end)
    }
  } catch {
    /* A cue is decoration: a browser that refuses it carries on in silence */
  }
}
