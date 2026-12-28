/**
 * Draws the ready-made profile pictures (src/config/pfps.js) into public/pfp.
 * Run after changing a look: node scripts/generate-pfps.mjs
 */
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { PFPS } from '../src/config/pfps.js'

const SIZE = 512
const OUT = fileURLToPath(new URL('../public/pfp/', import.meta.url))
const INK = '#1b1b1f'

// --- Parts. The head's middle is at 0 0, and the drawing is 96 wide ---

const HOOD = 'M-33 6 C-36 -34 36 -34 33 6 L33 24 L-33 24 Z'

/** Hair behind the head. */
const BACK = {
  hood: (c) => `<path d="${HOOD}" fill="${c}"/>`,
  long: (c) => `<path d="M-34 6 C-37 -35 37 -35 34 6 L36 48 L-36 48 Z" fill="${c}"/>`,
  bun: (c) => `<circle cy="-33" r="11" fill="${c}"/><path d="${HOOD}" fill="${c}"/>`,
  buns: (c) => `<circle cx="-23" cy="-25" r="11" fill="${c}"/><circle cx="23" cy="-25" r="11" fill="${c}"/><path d="${HOOD}" fill="${c}"/>`,
  ears: (c) => `<path d="M-31 -6 L-29 -39 L-7 -24 Z M31 -6 L29 -39 L7 -24 Z" fill="${c}" stroke="${c}" stroke-width="4" stroke-linejoin="round"/><path d="${HOOD}" fill="${c}"/>`,
  curls: (c) =>
    `<g fill="${c}">${[[-29, 12], [-31, -3], [-25, -17], [-13, -26], [2, -29], [16, -25], [27, -15], [31, -1], [29, 13]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10"/>`).join('')}</g>`,
  spikes: (c) => `<path d="M-32 12 L-37 -9 L-26 -13 L-27 -32 L-12 -25 L-3 -41 L8 -26 L24 -34 L25 -15 L37 -11 L32 12 Z" fill="${c}" stroke="${c}" stroke-width="4" stroke-linejoin="round"/>`,
}

/** What lies over the head. */
const FRONT = {
  fringe: (c) => `<path d="M-26.5 1 C-27 -31 27 -31 26.5 1 C17 -4 11 -9 6 -13 C-2 -7 -14 -3 -26.5 1 Z" fill="${c}"/>`,
  bowl: (c) => `<path d="M-28 -3 C-28 -32 28 -32 28 -3 Q0 -11 -28 -3 Z" fill="${c}"/>`,
  beanie: (c, d) => `<circle cy="-33" r="6" fill="${d}"/><path d="M-28 -8 C-28 -39 28 -39 28 -8 Z" fill="${c}"/><rect x="-31" y="-14" width="62" height="10" rx="5" fill="${d}"/>`,
  headphones: (c, d) => `<path d="M-29 4 C-32 -36 32 -36 29 4" stroke="${INK}" stroke-width="5" fill="none"/><rect x="-35" y="-5" width="12" height="20" rx="6" fill="${d}"/><rect x="23" y="-5" width="12" height="20" rx="6" fill="${d}"/>`,
}

const EYES = {
  dots: (x) => `<circle cx="${x - 9}" cy="2" r="3.1" fill="${INK}"/><circle cx="${x + 9}" cy="2" r="3.1" fill="${INK}"/>`,
  happy: (x) => `<path d="M${x - 13} 3.5 q4 -6 8 0 M${x + 5} 3.5 q4 -6 8 0" stroke="${INK}" stroke-width="2.8" fill="none" stroke-linecap="round"/>`,
  wink: (x) => `<circle cx="${x - 9}" cy="2" r="3.1" fill="${INK}"/><path d="M${x + 5} 3 q4 -5 8 0" stroke="${INK}" stroke-width="2.8" fill="none" stroke-linecap="round"/>`,
}

const MOUTHS = {
  smile: (x) => `<path d="M${x - 7} 12 Q${x} 19 ${x + 7} 12" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  open: (x) => `<path d="M${x - 6} 12 a6 6 0 0 0 12 0 Z" fill="${INK}"/>`,
  smirk: (x) => `<path d="M${x - 4} 14.5 Q${x + 3} 16.5 ${x + 7} 11.5" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
}

const cheeks = (x, c) => `<circle cx="${x - 15.5}" cy="9.5" r="3.8" fill="${c}"/><circle cx="${x + 15.5}" cy="9.5" r="3.8" fill="${c}"/>`
const glasses = (x, c) => `<g fill="#fff" fill-opacity=".35" stroke="${c}" stroke-width="2.4"><circle cx="${x - 9.5}" cy="2" r="7.6"/><circle cx="${x + 9.5}" cy="2" r="7.6"/></g>`

// --- Looks ---

const LOOKS = {
  nova: { ground: '#ffd34e', skin: '#fff4d6', hair: '#ff6b4a', tilt: -6, look: 2, mouth: 'open' },
  ivy: { ground: '#1f8a5b', skin: '#d8f3b0', hair: '#0f4d35', tilt: 5, look: -2 },
  milo: { ground: '#2f6bff', skin: '#cfe0ff', hair: '#122a75', tilt: -4, look: 3 },
  juno: { ground: '#ff8fb8', skin: '#ffe3ee', hair: '#a51c56', tilt: 7, look: -3, mouth: 'open' },
  theo: { ground: '#17181c', skin: '#f5b04c', hair: '#f5f5f5', tilt: 3, look: 1 },
  pia: { ground: '#a78bfa', skin: '#efe9ff', hair: '#4c1d95', tilt: -7, look: 2 },
  kai: { ground: '#19b5c9', skin: '#ffe2c4', hair: '#0b3f52', back: 'spikes', tilt: 4, look: -2, mouth: 'smirk' },
  luna: { ground: '#23265c', skin: '#e4e2ff', hair: '#8f8bff', back: 'long', front: 'fringe', tilt: -4, look: 2, eyes: 'happy' },
  otis: { ground: '#ff7a3d', skin: '#8a4b2c', hair: '#33160c', back: 'curls', tilt: 5, look: 1, mouth: 'open' },
  wren: { ground: '#b6e3a1', skin: '#fff6df', hair: '#8a4a21', back: 'bun', front: 'fringe', tilt: -5, look: 2, cheek: '#ffb59e' },
  remy: { ground: '#e5484d', skin: '#ffe0d1', front: 'beanie', hair: '#fff3e2', trim: '#ffc53d', tilt: 6, look: -2 },
  suki: { ground: '#ffd9e6', skin: '#fffaf5', hair: '#2b2130', back: 'buns', front: 'bowl', tilt: -3, look: 1, cheek: '#ff9dbb' },
  finn: { ground: '#0d7a75', skin: '#ffd9b0', hair: '#ff9f2e', back: 'curls', tilt: -6, look: 3, glasses: '#1b1b1f' },
  cleo: { ground: '#f4b400', skin: '#b87345', hair: '#1e1a2b', back: 'long', front: 'bowl', tilt: 4, look: -1, mouth: 'smirk' },
  gus: { ground: '#cfd8e3', skin: '#ffe9d2', front: 'headphones', trim: '#ff5a3c', tilt: -5, look: 2, eyes: 'happy' },
  mika: { ground: '#6d3bd1', skin: '#ffd6f0', hair: '#ff77c8', back: 'ears', tilt: 6, look: -2, mouth: 'open' },
  hugo: { ground: '#3d2c23', skin: '#f3d3b3', hair: '#c96f35', front: 'fringe', tilt: -4, look: 2, glasses: '#3d2c23' },
  zuri: { ground: '#ff5c8a', skin: '#6f3b25', hair: '#241019', back: 'buns', tilt: 5, look: -2, eyes: 'happy', cheek: '#a34e3b' },
  arlo: { ground: '#8ecbff', skin: '#fff1dc', hair: '#f2c14b', back: 'spikes', front: 'fringe', tilt: 6, look: -3 },
  dot: { ground: '#fff0c9', skin: '#ffb8a3', hair: '#e2493b', back: 'bun', tilt: -7, look: 2, eyes: 'wink' },
  enzo: { ground: '#134e3a', skin: '#e9b78c', front: 'beanie', hair: '#f08a4b', trim: '#ffe0b8', tilt: -5, look: 2, mouth: 'open' },
  faye: { ground: '#c4f1e4', skin: '#e9fff8', hair: '#12a383', back: 'long', tilt: 5, look: -2, eyes: 'wink', cheek: '#ffb3a7' },
  bo: { ground: '#101d42', skin: '#ffe08a', hair: '#ff7043', back: 'ears', tilt: -3, look: 1 },
  tess: { ground: '#e9d5ff', skin: '#9c5b3b', front: 'headphones', back: 'curls', hair: '#3b1d5e', trim: '#ffd34e', tilt: 4, look: -2 },
}

// --- Drawing ---

const draw = ({ ground, skin, hair, trim = hair, back = 'front', front, tilt, look, eyes = 'dots', mouth = 'smile', cheek, glasses: rims }) => {
  // The hood of the first six, unless the look has hair of its own on top
  const behind = BACK[back] ?? (front ? null : BACK.hood)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 96 96">
  <rect width="96" height="96" fill="${ground}"/>
  <g transform="translate(48 56) rotate(${tilt})">
    ${behind?.(hair) ?? ''}
    <rect x="-26" y="-22" width="52" height="70" rx="25" fill="${skin}"/>
    ${cheek ? cheeks(look, cheek) : ''}
    ${rims ? glasses(look, rims) : ''}
    ${EYES[eyes](look)}
    ${MOUTHS[mouth](look)}
    ${front ? FRONT[front](hair, trim) : ''}
  </g>
</svg>`
}

await mkdir(OUT, { recursive: true })
await Promise.all(
  PFPS.map(({ id }) => {
    if (!LOOKS[id]) throw new Error(`No look for ${id}`)
    return sharp(Buffer.from(draw(LOOKS[id]))).png({ palette: true, compressionLevel: 9 }).toFile(`${OUT}${id}.png`)
  }),
)
console.log(`Drew ${PFPS.length} pictures in ${OUT}`)
