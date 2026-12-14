'use client'

/**
 * @file components/island/PearlIcon.jsx
 * @description The Pearl: Hup Island's rare find (`gem` in the code and the database), traded at
 * Pete's for a golden shovel, drawn as a lustrous pearl resting in an open scallop shell. A blush fan of five ribbed lobes rises behind it, and the shell's lower lip holds it
 * from below. At 22px and up a small sparkle catches the light. Decorative unless given a `label`.
 */

import { useId } from 'react'
import { COIN_GLYPH, PEARL_GLYPH } from '@/config/islandDig'
import CoinIcon from './CoinIcon'

// The fan's hinge, where its ribs meet (hidden behind the pearl), and its reach
const HINGE = { x: 12, y: 15 }
const REACH = 10
const LOBES = 5
const FROM = 172
const TO = 8

const at = (degrees, reach = REACH) => {
  const radians = (degrees * Math.PI) / 180
  return [HINGE.x + reach * Math.cos(radians), HINGE.y - reach * Math.sin(radians)]
}
const point = ([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`
const step = (FROM - TO) / LOBES
const edges = Array.from({ length: LOBES + 1 }, (_, i) => FROM - i * step)

// The fan's outline: hinge, out along its left side, a rounded scallop per lobe, back to the hinge
const FAN = (() => {
  let path = `M ${point([HINGE.x, HINGE.y])} L ${point(at(FROM))}`
  for (let i = 0; i < LOBES; i += 1) {
    const [x0, y0] = at(edges[i])
    const [x1, y1] = at(edges[i + 1])
    const bulge = Math.hypot(x1 - x0, y1 - y0) * 0.58
    path += ` A ${bulge.toFixed(2)} ${bulge.toFixed(2)} 0 0 1 ${point([x1, y1])}`
  }
  return `${path} Z`
})()

// The grooves between lobes, from just past the pearl to just short of the edge
const RIBS = edges.slice(1, -1).map((degrees) => `M ${point(at(degrees, 5.4))} L ${point(at(degrees, REACH - 0.5))}`).join(' ')

// The lower shell: a shallow bowl whose front lip covers the bottom of the pearl
const LIP = 'M 2.3 15 C 5 22.8, 19 22.8, 21.7 15 C 16 18.3, 8 18.3, 2.3 15 Z'
const LIP_RIDGE = 'M 5.2 18.1 C 9 20.2, 15 20.2, 18.8 18.1'

const SPARKLE = 'M20.6 1.4l.65 1.85 1.85.65-1.85.65-.65 1.85-.65-1.85-1.85-.65 1.85-.65z'
const OUTLINE = '#7a4763'

/**
 * An emoji, or the coin or pearl where config/islandDig's COIN_GLYPH or PEARL_GLYPH stands in for
 * one (lists of finds keep their icons as emoji, and neither has a fitting one).
 * @param {{ emoji: string, size?: number }} props
 */
export function Glyph({ emoji, size = 16 }) {
  if (emoji === COIN_GLYPH) return <CoinIcon size={size} />
  if (emoji === PEARL_GLYPH) return <PearlIcon size={size} />
  return emoji
}

/**
 * @param {{ size?: number, label?: string, className?: string }} props
 */
export default function PearlIcon({ size = 16, label, className }) {
  // Gradient ids unique to each icon, so many on one page don't borrow each other's
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const shell = `${id}-shell`
  const lip = `${id}-lip`
  const pearl = `${id}-pearl`
  const sheen = `${id}-sheen`
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      focusable="false"
    >
      <defs>
        <linearGradient id={shell} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff0e4" />
          <stop offset="0.55" stopColor="#f7c3c6" />
          <stop offset="1" stopColor="#d98aa3" />
        </linearGradient>
        <linearGradient id={lip} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4b3c0" />
          <stop offset="1" stopColor="#b86b8b" />
        </linearGradient>
        <radialGradient id={pearl} cx="38%" cy="32%" r="72%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="#fbf6ff" />
          <stop offset="0.72" stopColor="#e4dcf6" />
          <stop offset="1" stopColor="#a49cd6" />
        </radialGradient>
        <linearGradient id={sheen} x1="0.1" y1="0.2" x2="0.9" y2="0.9">
          <stop offset="0" stopColor="#ffc6e5" stopOpacity="0" />
          <stop offset="0.5" stopColor="#ffc6e5" stopOpacity="0.45" />
          <stop offset="0.8" stopColor="#a5f3fc" stopOpacity="0.4" />
        </linearGradient>
      </defs>
      <path d={FAN} fill={`url(#${shell})`} stroke={OUTLINE} strokeWidth="0.75" strokeLinejoin="round" />
      <path d={RIBS} fill="none" stroke={OUTLINE} strokeWidth="0.6" strokeLinecap="round" opacity="0.55" />
      <circle cx="12" cy="13.7" r="5.1" fill={`url(#${pearl})`} />
      <circle cx="12" cy="13.7" r="5.1" fill={`url(#${sheen})`} stroke="#857bc4" strokeWidth="0.5" strokeOpacity="0.75" />
      <ellipse cx="10.2" cy="11.7" rx="1.8" ry="1.15" transform="rotate(-35 10.2 11.7)" fill="#ffffff" opacity="0.95" />
      <path d={LIP} fill={`url(#${lip})`} stroke={OUTLINE} strokeWidth="0.75" strokeLinejoin="round" />
      <path d={LIP_RIDGE} fill="none" stroke="#ffe3ea" strokeWidth="0.55" strokeLinecap="round" opacity="0.7" />
      {size >= 22 && <path d={SPARKLE} fill="#ffffff" stroke="#e8b54a" strokeWidth="0.45" strokeLinejoin="round" />}
    </svg>
  )
}
