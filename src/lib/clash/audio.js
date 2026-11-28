/**
 * @file lib/clash/audio.js
 * @description Hup Clash's sound: hit, whoosh, block, throw and knockout effects synthesized with the
 * Web Audio API (no sound files), an announcer, and the agents' own lines read aloud. Browser-only.
 *
 * Voices use the browser's speech synthesis, so they work offline and cost nothing; each fighter
 * gets its own pitch and pace. Browsers only allow sound after the viewer taps or presses a key, so
 * the page calls `unlock()` from a click.
 */

const NUMBER_WORDS = ['zero', 'one', 'two', 'three']

export const createClashAudio = () => {
  let ac = null
  let master = null
  let noiseBuffer = null
  let muted = false
  let voices = []

  const loadVoices = () => {
    try {
      voices = window.speechSynthesis?.getVoices?.() ?? []
    } catch {
      voices = []
    }
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    loadVoices()
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices)
  }

  const ensure = () => {
    if (typeof window === 'undefined') return null
    if (!ac) {
      const Context = window.AudioContext || window.webkitAudioContext
      if (!Context) return null
      ac = new Context()
      const compressor = ac.createDynamicsCompressor()
      compressor.threshold.value = -14
      compressor.ratio.value = 4
      master = ac.createGain()
      master.gain.value = 0.7
      master.connect(compressor)
      compressor.connect(ac.destination)
      noiseBuffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate)
      const data = noiseBuffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {})
    return ac
  }

  // --- Building blocks ---

  const envelope = (gainNode, at, peak, attack, decay) => {
    gainNode.gain.setValueAtTime(0.0001, at)
    gainNode.gain.exponentialRampToValueAtTime(peak, at + attack)
    gainNode.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
  }

  const noise = ({ delay = 0, duration = 0.1, filter = 'bandpass', freq = 1000, to = null, q = 1, gain = 0.5, attack = 0.004 }) => {
    const now = ac.currentTime + delay
    const source = ac.createBufferSource()
    source.buffer = noiseBuffer
    const biquad = ac.createBiquadFilter()
    biquad.type = filter
    biquad.frequency.setValueAtTime(freq, now)
    if (to) biquad.frequency.exponentialRampToValueAtTime(to, now + duration)
    biquad.Q.value = q
    const amp = ac.createGain()
    envelope(amp, now, gain, attack, duration)
    source.connect(biquad).connect(amp).connect(master)
    source.start(now, Math.random() * 0.5)
    source.stop(now + attack + duration + 0.05)
  }

  const tone = ({ delay = 0, duration = 0.1, type = 'sine', freq = 200, to = null, gain = 0.5, attack = 0.003 }) => {
    const now = ac.currentTime + delay
    const osc = ac.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), now + duration)
    const amp = ac.createGain()
    envelope(amp, now, gain, attack, duration)
    osc.connect(amp).connect(master)
    osc.start(now)
    osc.stop(now + attack + duration + 0.05)
  }

  // --- Sounds ---

  const SOUNDS = {
    whoosh: () => noise({ duration: 0.11, freq: 500, to: 2200, q: 1.4, gain: 0.22 }),
    whooshHeavy: () => noise({ duration: 0.2, freq: 300, to: 1600, q: 1.2, gain: 0.32 }),
    hit: () => {
      tone({ duration: 0.09, freq: 190, to: 70, gain: 0.7 })
      noise({ duration: 0.06, freq: 1600, q: 0.9, gain: 0.45 })
    },
    hitHeavy: () => {
      tone({ duration: 0.24, freq: 130, to: 38, gain: 1 })
      noise({ duration: 0.16, filter: 'lowpass', freq: 900, gain: 0.7 })
      noise({ duration: 0.05, filter: 'highpass', freq: 2600, gain: 0.35 })
    },
    block: () => {
      tone({ duration: 0.06, type: 'square', freq: 920, to: 700, gain: 0.18 })
      noise({ duration: 0.09, freq: 3200, q: 9, gain: 0.35 })
    },
    throw: () => {
      noise({ duration: 0.14, freq: 600, to: 200, gain: 0.35 })
      tone({ delay: 0.12, duration: 0.3, freq: 95, to: 35, gain: 0.9 })
    },
    land: () => {
      tone({ duration: 0.3, freq: 75, to: 30, gain: 0.9 })
      noise({ duration: 0.22, filter: 'lowpass', freq: 380, gain: 0.6 })
    },
    jump: () => tone({ duration: 0.08, freq: 280, to: 520, gain: 0.08 }),
    step: () => noise({ duration: 0.04, filter: 'lowpass', freq: 400, gain: 0.15 }),
    beam: () => {
      tone({ duration: 0.34, type: 'sawtooth', freq: 220, to: 980, gain: 0.16 })
      noise({ duration: 0.3, freq: 2000, to: 600, q: 3, gain: 0.2 })
    },
    slam: () => {
      tone({ duration: 0.45, freq: 60, to: 28, gain: 1 })
      noise({ duration: 0.4, filter: 'lowpass', freq: 500, gain: 0.7 })
    },
    special: () => tone({ duration: 0.25, type: 'triangle', freq: 420, to: 1300, gain: 0.18 }),
    counter: () => {
      tone({ duration: 0.5, type: 'triangle', freq: 1250, gain: 0.25 })
      tone({ duration: 0.5, type: 'triangle', freq: 1870, gain: 0.15 })
    },
    teleport: () => {
      tone({ duration: 0.18, type: 'sine', freq: 1800, to: 300, gain: 0.2 })
      noise({ delay: 0.05, duration: 0.15, freq: 4000, q: 4, gain: 0.15 })
    },
    super: () => {
      tone({ duration: 0.5, type: 'sawtooth', freq: 120, to: 900, gain: 0.2 })
      tone({ delay: 0.45, duration: 0.6, freq: 70, to: 30, gain: 1 })
      noise({ delay: 0.45, duration: 0.4, filter: 'lowpass', freq: 700, gain: 0.7 })
    },
    ko: () => {
      tone({ duration: 0.9, freq: 85, to: 24, gain: 1 })
      noise({ duration: 0.7, filter: 'lowpass', freq: 600, gain: 0.8 })
      noise({ delay: 0.12, duration: 0.5, filter: 'lowpass', freq: 400, gain: 0.35 })
    },
    shatter: () => {
      tone({ duration: 0.8, freq: 70, to: 25, gain: 1 })
      for (let i = 0; i < 16; i++) {
        noise({ delay: i * 0.04 + Math.random() * 0.03, duration: 0.05 + Math.random() * 0.08, freq: 1500 + Math.random() * 5000, q: 6, gain: 0.28 })
        if (i % 3 === 0) tone({ delay: i * 0.05, duration: 0.25, type: 'triangle', freq: 1800 + Math.random() * 2600, gain: 0.08 })
      }
    },
    bell: () => {
      tone({ duration: 1.2, type: 'triangle', freq: 880, gain: 0.3 })
      tone({ duration: 1.2, type: 'sine', freq: 1320, gain: 0.15 })
    },
  }

  const play = (name) => {
    if (muted || !SOUNDS[name] || !ensure()) return
    try {
      SOUNDS[name]()
    } catch {
      // A sound that fails to build is skipped, never thrown into the game loop
    }
  }

  // --- Voices ---

  const pickVoice = () => voices.find((voice) => /en[-_]/i.test(voice.lang) && /male|david|daniel|alex|fred|google uk english male/i.test(voice.name)) ?? voices.find((voice) => /^en/i.test(voice.lang)) ?? null

  const speak = (text, { pitch = 1, rate = 1, volume = 1, interrupt = false } = {}) => {
    if (muted || !text || typeof window === 'undefined' || !window.speechSynthesis) return
    try {
      if (interrupt) window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 220))
      const voice = pickVoice()
      if (voice) utterance.voice = voice
      utterance.pitch = pitch
      utterance.rate = rate
      utterance.volume = volume
      window.speechSynthesis.speak(utterance)
    } catch {
      // No speech engine: the words are on screen anyway
    }
  }

  /** The announcer: deep and slow, cutting off whatever was being said. */
  const announce = (text) => speak(text, { pitch: 0.35, rate: 0.82, interrupt: true })

  /** A fighter's own line, in its own voice. */
  const say = (text, voice) => speak(text, { pitch: voice?.pitch ?? 1, rate: voice?.rate ?? 1.02 })

  /** Sounds and calls for one engine event. */
  const event = (e) => {
    switch (e.type) {
      case 'swing':
        play(e.heavy ? 'whooshHeavy' : 'whoosh')
        break
      case 'hit':
        play(e.damage >= 9 ? 'hitHeavy' : 'hit')
        break
      case 'block':
      case 'armor':
        play('block')
        break
      case 'throw':
        play('throw')
        break
      case 'land':
        play('land')
        break
      case 'jump':
        play('jump')
        break
      case 'step':
        play('step')
        break
      case 'special':
        play(e.special === 'beam' ? 'beam' : e.special === 'slam' ? 'slam' : e.special === 'teleport' ? 'teleport' : 'special')
        break
      case 'counter':
        play('counter')
        break
      case 'super':
        play('super')
        break
      case 'ko':
        play('ko')
        if (!e.finish) announce('K. O.')
        break
      case 'dazed':
        announce('Finish it!')
        break
      case 'finisher':
        announce('Finisher!')
        break
      case 'time':
        play('bell')
        announce('Time!')
        break
      default:
        break
    }
  }

  return {
    play,
    event,
    announce,
    say,
    /** Round calls in words: "Round one", "Final round". */
    roundCall: (round, final) => announce(final ? 'Final round!' : `Round ${NUMBER_WORDS[round] ?? round}!`),
    /** Must run inside a click or key press, or the browser keeps sound off. */
    unlock: () => {
      ensure()
      loadVoices()
    },
    get muted() {
      return muted
    },
    setMuted(next) {
      muted = Boolean(next)
      if (muted) window.speechSynthesis?.cancel()
    },
    close() {
      try {
        window.speechSynthesis?.cancel()
        ac?.close()
      } catch {
        // Already closed
      }
    },
  }
}
