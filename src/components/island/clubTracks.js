/**
 * @file components/island/clubTracks.js
 * @description What the Hup Club's DJ can play, shared by the browser (clubSound plays it, the
 * deck panel lists it) and the presence server (islandClub checks what a DJ asks for). Each track
 * is a one-bar groove of sixteen steps per instrument ('x' a hit, a digit the bass's octave, '.'
 * rest) over a four-bar chord loop; `bpm` is the tempo it's picked at. The light scenes colour the
 * beams, the dance floor and the steam. Everything here is plain data, safe on either side.
 */

const AM_F_C_G = [
  { root: 55, stab: [220, 261.63, 329.63] },
  { root: 43.65, stab: [174.61, 220, 261.63] },
  { root: 65.41, stab: [196, 261.63, 329.63] },
  { root: 49, stab: [196, 246.94, 293.66] },
]

export const TRACKS = [
  {
    id: 'sunset',
    name: 'Sunset House',
    bpm: 124,
    kick: 'x...x...x...x...',
    clap: '....x.......x...',
    hat: '..x...x...x...x.',
    ghost: true,
    bass: '..1...1...1..12.',
    stab: '...x......x.....',
    chords: AM_F_C_G,
    wave: 'sawtooth',
    cutoff: 2400,
  },
  {
    id: 'lagoon',
    name: 'Deep Lagoon',
    bpm: 120,
    kick: 'x...x...x...x...',
    clap: '....x.......x...',
    hat: '..x...x...x...x.',
    ghost: false,
    bass: '1..1..1...1.1...',
    stab: '..x.....x..x....',
    chords: [
      { root: 36.71, stab: [174.61, 220, 261.63, 329.63] },
      { root: 55, stab: [196, 261.63, 329.63, 392] },
      { root: 43.65, stab: [220, 261.63, 329.63, 349.23] },
      { root: 49, stab: [196, 246.94, 293.66, 349.23] },
    ],
    wave: 'triangle',
    cutoff: 1500,
  },
  {
    id: 'volcano',
    name: 'Volcano Techno',
    bpm: 130,
    kick: 'x...x...x...x...',
    clap: '........x.......',
    hat: 'x.xxx.xxx.xxx.xx',
    ghost: false,
    bass: '.111.111.111.111',
    stab: 'x.......x.....x.',
    chords: [
      { root: 41.2, stab: [164.81, 196, 246.94] },
      { root: 41.2, stab: [164.81, 196, 246.94] },
      { root: 43.65, stab: [174.61, 207.65, 261.63] },
      { root: 41.2, stab: [164.81, 196, 246.94] },
    ],
    wave: 'square',
    cutoff: 900,
  },
  {
    id: 'disco',
    name: 'Disco Coco',
    bpm: 118,
    kick: 'x...x...x...x...',
    clap: '....x.......x...',
    hat: '..x...x...x...x.',
    ghost: true,
    bass: '1.2.1.2.1.2.1.2.',
    stab: '..x...x...x...x.',
    chords: [
      { root: 65.41, stab: [261.63, 329.63, 392] },
      { root: 55, stab: [220, 261.63, 329.63] },
      { root: 43.65, stab: [220, 261.63, 349.23] },
      { root: 49, stab: [246.94, 293.66, 392] },
    ],
    wave: 'sawtooth',
    cutoff: 3200,
  },
  {
    id: 'lofi',
    name: 'Lo-fi Palms',
    bpm: 100,
    kick: 'x......x..x.....',
    clap: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.x.',
    ghost: false,
    bass: '1.......1..1....',
    stab: 'x.......x.......',
    chords: [
      { root: 43.65, stab: [174.61, 220, 261.63, 329.63] },
      { root: 41.2, stab: [164.81, 196, 246.94, 293.66] },
      { root: 36.71, stab: [146.83, 174.61, 220, 261.63] },
      { root: 49, stab: [196, 246.94, 293.66, 349.23] },
    ],
    wave: 'triangle',
    cutoff: 900,
  },
  {
    id: 'reef',
    name: 'Reef Breaks',
    bpm: 128,
    kick: 'x......x..x.....',
    clap: '....x.......x..x',
    hat: 'x.xxx.x.x.xxx.x.',
    ghost: false,
    bass: '1...1..1..1.1...',
    stab: '......x.......x.',
    chords: AM_F_C_G,
    wave: 'square',
    cutoff: 1800,
  },
]

/** The tempos a DJ may pick, in beats a minute. */
export const BPM_RANGE = [95, 135]

/** What a DJ can cut out of the mix, as bits. */
export const PARTS = [
  { id: 'kick', label: 'Kick', bit: 1 },
  { id: 'bass', label: 'Bass', bit: 2 },
  { id: 'hats', label: 'Hats', bit: 4 },
  { id: 'keys', label: 'Keys', bit: 8 },
]

/** The light scenes: the beams, the dance floor's tiles and the steam take their colours. */
export const SCENES = [
  { id: 'neon', name: 'Neon', colors: ['#ff4fd8', '#3fe0ff', '#9d66ff', '#ffd27a'] },
  { id: 'ocean', name: 'Ocean', colors: ['#2fd0ff', '#1a6dff', '#3fffd2', '#a8e9ff'] },
  { id: 'fire', name: 'Fire', colors: ['#ff3b2f', '#ff8a1c', '#ffd02a', '#ff4f8a'] },
  { id: 'ice', name: 'Ice', colors: ['#ffffff', '#cfe8ff', '#bde0ff', '#e9f4ff'] },
]

/** How long a build-up runs before its drop, in beats. */
export const BUILD_BEATS = 8
/** How long a DJ has the decks, in minutes. */
export const SET_MINUTES = 20

/** The club with nobody on the decks: the house groove, everything in. */
export const CLUB_DEFAULTS = { track: 0, bpm: TRACKS[0].bpm, filter: 1, echo: false, mutes: 0, scene: 0 }
