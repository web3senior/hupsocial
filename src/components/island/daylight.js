/**
 * @file components/island/daylight.js
 * @description Island time: how Hup Island looks at any hour, from starry night through a pink
 * dawn, bright day and a golden sunset. `lookAt(hour)` blends hand-picked keyframes; the sun (or,
 * after dark, the moon) swings across the sky with the hour. The sky, sea and lights read shared
 * uniforms from here, so one component (DayNight) moves the whole island's clock each frame.
 */

import * as THREE from 'three'

// --- Keyframes ---

const COLOR_NAMES = ['top', 'horizon', 'fog', 'hemiSky', 'hemiGround', 'light', 'water', 'deep', 'foam']

/** What the island looks like at each hour; anything in between is blended. */
const KEYS = [
  { hour: 0, top: '#0b1440', horizon: '#2a2f6b', fog: '#1d2357', hemiSky: '#8a9cf0', hemiGround: '#4a4f8a', hemi: 0.78, light: '#c8d4ff', lightPower: 0.7, water: '#2f68a8', deep: '#14336f', foam: '#93a6e0', stars: 1 },
  { hour: 5, top: '#101a4a', horizon: '#3a3a78', fog: '#252a63', hemiSky: '#8a9cf0', hemiGround: '#4a4f8a', hemi: 0.76, light: '#c8d4ff', lightPower: 0.55, water: '#3270ad', deep: '#163872', foam: '#9aabe2', stars: 0.9 },
  { hour: 6.5, top: '#5d7cc6', horizon: '#ffb4a8', fog: '#e8a9a8', hemiSky: '#e8d8f0', hemiGround: '#a88a8a', hemi: 0.8, light: '#ffb08a', lightPower: 0.5, water: '#4f9fd6', deep: '#2667ad', foam: '#ffe0e0', stars: 0.15 },
  { hour: 8, top: '#9dd3fb', horizon: '#ffd9c8', fog: '#ffe0d4', hemiSky: '#ffffff', hemiGround: '#f2d6ab', hemi: 0.98, light: '#ffe2bd', lightPower: 1.3, water: '#5fcdef', deep: '#2a9fd5', foam: '#ffffff', stars: 0 },
  { hour: 12, top: '#a8dcff', horizon: '#ffe8ee', fog: '#ffe8ee', hemiSky: '#ffffff', hemiGround: '#f6dfa8', hemi: 1.05, light: '#fff6e6', lightPower: 1.55, water: '#62d2f2', deep: '#2aa3d8', foam: '#ffffff', stars: 0 },
  { hour: 17, top: '#a3d6fc', horizon: '#ffe2e2', fog: '#ffe4e6', hemiSky: '#ffffff', hemiGround: '#f6dba4', hemi: 1.02, light: '#fff0da', lightPower: 1.5, water: '#62d0f0', deep: '#2aa0d6', foam: '#ffffff', stars: 0 },
  { hour: 19, top: '#7a92d8', horizon: '#ffad88', fog: '#ffbf9f', hemiSky: '#ffe2d4', hemiGround: '#d9a07a', hemi: 0.88, light: '#ffaa70', lightPower: 1.15, water: '#5ab5e2', deep: '#2a80c2', foam: '#fff0e6', stars: 0 },
  { hour: 20.2, top: '#33397e', horizon: '#c0729a', fog: '#7a5590', hemiSky: '#a6a6e2', hemiGround: '#4f4374', hemi: 0.68, light: '#ff9a7a', lightPower: 0.35, water: '#3c77b8', deep: '#1d4488', foam: '#d8c0de', stars: 0.35 },
  { hour: 21.5, top: '#0f1848', horizon: '#33356f', fog: '#222760', hemiSky: '#8a9cf0', hemiGround: '#4a4f8a', hemi: 0.78, light: '#c8d4ff', lightPower: 0.7, water: '#2f68a8', deep: '#14336f', foam: '#93a6e0', stars: 1 },
  { hour: 24, top: '#0b1440', horizon: '#2a2f6b', fog: '#1d2357', hemiSky: '#8a9cf0', hemiGround: '#4a4f8a', hemi: 0.78, light: '#c8d4ff', lightPower: 0.7, water: '#2f68a8', deep: '#14336f', foam: '#93a6e0', stars: 1 },
].map((key) => ({
  ...key,
  ...Object.fromEntries(COLOR_NAMES.map((name) => [name, new THREE.Color(key[name])])),
}))

const COLORS = COLOR_NAMES
const NUMBERS = ['hemi', 'lightPower', 'stars']

/** An empty look to blend into, reused frame after frame. */
export const newLook = () => ({ ...Object.fromEntries(COLORS.map((name) => [name, new THREE.Color()])), hemi: 0, lightPower: 0, stars: 0, night: 0 })

const SUNRISE = 6.4
const SUNSET = 20

/** The island at `hour` (0–24, fractions allowed), written into `out`. */
export function lookAt(hour, out) {
  const h = ((hour % 24) + 24) % 24
  const next = KEYS.findIndex((key) => key.hour > h)
  const a = KEYS[next - 1]
  const b = KEYS[next]
  const t = (h - a.hour) / (b.hour - a.hour)
  for (const name of COLORS) out[name].copy(a[name]).lerp(b[name], t)
  for (const name of NUMBERS) out[name] = a[name] + (b[name] - a[name]) * t
  // Daylight is the sun's; between sunset and sunrise the moon lights the island instead
  out.night = h < SUNRISE || h > SUNSET ? 1 : 0
  return out
}

/** Blend `current` toward `target` by `amount` (0–1): how the sky glides when the setting changes. */
export function blendLook(current, target, amount) {
  for (const name of COLORS) current[name].lerp(target[name], amount)
  for (const name of NUMBERS) current[name] += (target[name] - current[name]) * amount
  current.night = target.night
}

/**
 * Where the light comes from at `hour`: the sun rising in the east and setting in the west by day,
 * the moon doing the same by night. Never lower than a little above the horizon, so shadows stay
 * on the island rather than stretching off to sea.
 */
export function lightDirection(hour, out) {
  const h = ((hour % 24) + 24) % 24
  const day = h >= SUNRISE && h <= SUNSET
  const span = day ? SUNSET - SUNRISE : 24 - (SUNSET - SUNRISE)
  const into = day ? h - SUNRISE : (h - SUNSET + 24) % 24
  const progress = into / span
  const azimuth = progress * Math.PI
  const elevation = Math.max(0.22, Math.sin(progress * Math.PI) * 1.05)
  return out.set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), 0.45 * Math.cos(elevation)).normalize()
}

// --- Shared uniforms ---

/** Where the light comes from now; the sky draws the sun or moon here and the light shines from it. */
export const SUN_DIRECTION = lightDirection(15, new THREE.Vector3())

/** The sky's uniforms, shared with DayNight, which moves them with the hour. */
export const SKY_UNIFORMS = {
  uTop: { value: new THREE.Color('#a8dcff') },
  uHorizon: { value: new THREE.Color('#ffe8ee') },
  uSunDir: { value: SUN_DIRECTION },
  uNight: { value: 0 },
  uStars: { value: 0 },
  uTime: { value: 0 },
}

// Shader clocks wrap at an hour. A clock left to grow feeds ever larger numbers into the shaders'
// sin() and noise, which lose precision as it climbs: after a long stay the sea stops flowing
// and steps. The wrap costs one small jump of the pattern an hour.
const CLOCK_WRAP = 3600

/**
 * Moves a shader clock uniform on by one frame. The step is capped so a tab coming back from the
 * background does not leap the water forward.
 * @param {{ value: number }} uniform
 * @param {number} delta Seconds since the last frame.
 */
export const tickClock = (uniform, delta) => {
  uniform.value = (uniform.value + Math.min(delta, 0.1)) % CLOCK_WRAP
}

/** A clock that only ever grows (three's elapsedTime), folded into the same hour. */
export const wrapClock = (seconds) => seconds % CLOCK_WRAP

/** The sea's colours and clock, shared the same way (the wet beach reads them too). */
export const SEA_UNIFORMS = {
  uTime: { value: 0 },
  uShallow: { value: new THREE.Color('#62d2f2') },
  uDeep: { value: new THREE.Color('#2aa3d8') },
  uFoam: { value: new THREE.Color('#ffffff') },
}

// --- The setting ---

/** Island time follows the visitor's clock, or is held at day or night. */
export const TIME_SETTINGS = ['auto', 'day', 'night']
const HELD = { day: 13, night: 23 }

/** Whether the island is dark at `hour`: between sunset and sunrise, when the moon lights it. */
export const isNightHour = (hour) => {
  const h = ((hour % 24) + 24) % 24
  return h < SUNRISE || h > SUNSET
}

/** The hour the island shows for a setting at `date`. */
export const islandHour = (setting, date = new Date()) => HELD[setting] ?? date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600
