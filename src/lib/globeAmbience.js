/**
 * @file lib/globeAmbience.js
 * @description The soft soundscape of a Hup globe, synthesised live with the Web Audio API —
 * no audio files to download. Every globe has the sea lapping against the glass; on top of
 * that its biome adds its own layer (bubbles in the lagoon, wind over the snow and dunes,
 * birdsong in autumn, crickets and a crackling campfire at night) and now and then a quiet
 * music-box note in a scale picked for the biome. Tapping the globe plays a little chime.
 *
 * Browsers only let audio start after the viewer interacts with the page, so the caller
 * creates and starts this from a click. Loaded with a dynamic import, like the 3D scene.
 */

// --- Mix ---
const MASTER = 0.55
const FADE = 0.6
const SEA = 0.22
const NOTE = 0.045
const CHIME = 0.08

// --- Scales (Hz) ---
const MAJOR_PENTATONIC = [0, 2, 4, 7, 9]
const MINOR_PENTATONIC = [0, 3, 5, 7, 10]

const BIOME_SOUND = {
  beach: { root: 523.25, scale: MAJOR_PENTATONIC, sea: 1, layers: [] },
  lagoon: { root: 587.33, scale: MAJOR_PENTATONIC, sea: 1, layers: ['bubbles'] },
  autumn: { root: 440, scale: MAJOR_PENTATONIC, sea: 0.8, layers: ['wind', 'birds'] },
  snow: { root: 659.25, scale: MAJOR_PENTATONIC, sea: 0.5, layers: ['wind'], bell: true },
  desert: { root: 392, scale: MINOR_PENTATONIC, sea: 0.5, layers: ['wind'] },
  candy: { root: 698.46, scale: MAJOR_PENTATONIC, sea: 0.7, layers: ['bubbles'], notesEvery: [2.5, 5] },
  night: { root: 440, scale: MINOR_PENTATONIC, sea: 0.9, layers: ['crickets'] },
  golden: { root: 1046.5, scale: MAJOR_PENTATONIC, sea: 1, layers: [], bell: true },
}

const between = (min, max) => min + Math.random() * (max - min)
const pick = (list) => list[Math.floor(Math.random() * list.length)]

/**
 * @param {ReturnType<import('@/lib/globeSeed').rollGlobe>} globe
 * @returns {{ start: () => Promise<void>, stop: () => void, chime: () => void, dispose: () => void }}
 */
export function createGlobeAmbience(globe) {
  const ctx = new AudioContext()
  const sound = BIOME_SOUND[globe.biome.id] || BIOME_SOUND.beach
  const hasCampfire = globe.props.some((p) => p.type === 'campfire')

  // master → soft compressor → speakers, so stacked layers never clip
  const compressor = ctx.createDynamicsCompressor()
  compressor.threshold.value = -18
  compressor.ratio.value = 3
  compressor.connect(ctx.destination)
  const master = ctx.createGain()
  master.gain.value = 0
  master.connect(compressor)

  // A short airy echo the notes and chimes ring into
  const echo = ctx.createDelay(1)
  echo.delayTime.value = 0.29
  const echoFeedback = ctx.createGain()
  echoFeedback.gain.value = 0.32
  const echoTone = ctx.createBiquadFilter()
  echoTone.type = 'lowpass'
  echoTone.frequency.value = 2400
  echo.connect(echoTone).connect(echoFeedback).connect(echo)
  echoTone.connect(master)

  // Two seconds of white noise, looped by every layer that needs hiss
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1

  const sources = []
  const loopNoise = () => {
    const source = ctx.createBufferSource()
    source.buffer = noise
    source.loop = true
    source.loopStart = Math.random()
    source.start()
    sources.push(source)
    return source
  }
  const lfo = (frequency, depth, target) => {
    const osc = ctx.createOscillator()
    osc.frequency.value = frequency
    const amount = ctx.createGain()
    amount.gain.value = depth
    osc.connect(amount).connect(target)
    osc.start()
    sources.push(osc)
  }

  // --- Continuous layers ---

  // The sea: low rumbling swells, a hiss of foam riding on them, drifting left and right
  const sea = () => {
    const level = SEA * sound.sea
    const pan = ctx.createStereoPanner()
    pan.connect(master)
    lfo(0.05, 0.35, pan.pan)

    const rumble = ctx.createBiquadFilter()
    rumble.type = 'lowpass'
    rumble.frequency.value = 520
    const swell = ctx.createGain()
    swell.gain.value = level
    loopNoise().connect(rumble).connect(swell).connect(pan)
    lfo(0.11, level * 0.8, swell.gain)

    const hiss = ctx.createBiquadFilter()
    hiss.type = 'highpass'
    hiss.frequency.value = 2600
    const foam = ctx.createGain()
    foam.gain.value = level * 0.12
    loopNoise().connect(hiss).connect(foam).connect(pan)
    lfo(0.13, level * 0.1, foam.gain)
  }

  const wind = () => {
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 420
    band.Q.value = 1.4
    const gain = ctx.createGain()
    gain.gain.value = 0.09
    loopNoise().connect(band).connect(gain).connect(master)
    lfo(0.07, 220, band.frequency)
    lfo(0.045, 0.05, gain.gain)
  }

  // --- Occasional sounds ---

  const timers = new Set()
  let running = false
  const every = (range, play) => {
    const schedule = () => {
      const id = setTimeout(() => {
        timers.delete(id)
        if (!running) return
        play()
        schedule()
      }, between(...range) * 1000)
      timers.add(id)
    }
    schedule()
  }

  const envelope = (peak, attack, decay, at = ctx.currentTime) => {
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(peak, at + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
    return gain
  }

  const tone = (type, from, to, length, peak, at = ctx.currentTime, out = master) => {
    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(from, at)
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + length)
    const gain = envelope(peak, 0.005, length, at)
    osc.connect(gain).connect(out)
    osc.start(at)
    osc.stop(at + length + 0.05)
  }

  // A music-box note: fundamental plus quieter partials, ringing into the echo. Bells (snow,
  // golden) get an inharmonic partial that makes them shimmer
  const note = (frequency, peak, at = ctx.currentTime) => {
    const partials = sound.bell ? [[1, 1], [2.76, 0.28], [5.4, 0.08]] : [[1, 1], [2, 0.22], [3, 0.06]]
    for (const [ratio, share] of partials) {
      const osc = ctx.createOscillator()
      osc.frequency.value = frequency * ratio
      const gain = envelope(peak * share, 0.004, sound.bell ? 2.6 : 1.8, at)
      osc.connect(gain)
      gain.connect(master)
      gain.connect(echo)
      osc.start(at)
      osc.stop(at + 3)
    }
  }
  const scaleNote = (octaveShift = 0) => {
    const step = pick(sound.scale)
    const octave = pick([0, 0, 1]) + octaveShift
    return sound.root * 2 ** ((step + octave * 12) / 12)
  }

  const bubbles = () => {
    const count = pick([1, 1, 2, 3])
    for (let i = 0; i < count; i++) {
      const at = ctx.currentTime + i * between(0.08, 0.16)
      const from = between(280, 420)
      tone('sine', from, from * between(2.2, 3), 0.09, 0.035, at)
    }
  }

  const birds = () => {
    const chirps = pick([2, 3, 4])
    const base = between(2600, 3400)
    for (let i = 0; i < chirps; i++) {
      const at = ctx.currentTime + i * between(0.1, 0.15)
      tone('sine', base, base * between(1.2, 1.5), 0.07, 0.022, at)
    }
  }

  const crickets = () => {
    for (let i = 0; i < 3; i++) tone('sine', 4400, 4400, 0.035, 0.012, ctx.currentTime + i * 0.06)
  }

  const crackle = () => {
    const source = ctx.createBufferSource()
    source.buffer = noise
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = between(1200, 2600)
    const gain = envelope(between(0.03, 0.07), 0.002, between(0.02, 0.05))
    source.connect(band).connect(gain).connect(master)
    source.start(ctx.currentTime, Math.random() * 1.5, 0.08)
  }

  // Continuous layers run (silently) from the start; the master fade decides what's heard
  sea()
  if (sound.layers.includes('wind')) wind()

  const startOccasional = () => {
    every(sound.notesEvery || [3.5, 8], () => note(scaleNote(), NOTE))
    if (sound.layers.includes('bubbles')) every([2, 6], bubbles)
    if (sound.layers.includes('birds')) every([4, 10], birds)
    if (sound.layers.includes('crickets')) every([0.8, 1.6], crickets)
    if (hasCampfire) every([0.06, 0.5], crackle)
  }

  return {
    async start() {
      if (running) return
      running = true
      await ctx.resume()
      master.gain.cancelScheduledValues(ctx.currentTime)
      master.gain.setTargetAtTime(MASTER, ctx.currentTime, FADE)
      startOccasional()
    },

    stop() {
      if (!running) return
      running = false
      timers.forEach(clearTimeout)
      timers.clear()
      master.gain.cancelScheduledValues(ctx.currentTime)
      master.gain.setTargetAtTime(0, ctx.currentTime, FADE / 3)
      const id = setTimeout(() => {
        timers.delete(id)
        if (!running && ctx.state === 'running') ctx.suspend()
      }, 900)
      timers.add(id)
    },

    // Two or three rising notes from the globe's scale
    chime() {
      if (!running) return
      const count = pick([2, 3])
      const first = sound.scale.indexOf(pick(sound.scale))
      for (let i = 0; i < count; i++) {
        const step = sound.scale[(first + i) % sound.scale.length] + (first + i >= sound.scale.length ? 12 : 0)
        note(sound.root * 2 ** (step / 12), CHIME, ctx.currentTime + i * 0.09)
      }
    },

    dispose() {
      running = false
      timers.forEach(clearTimeout)
      timers.clear()
      sources.forEach((source) => {
        try {
          source.stop()
        } catch {
          // already stopped
        }
      })
      ctx.close()
    },
  }
}
