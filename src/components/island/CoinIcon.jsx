'use client'

/**
 * @file components/island/CoinIcon.jsx
 * @description The coin: Hup Island's everyday currency, earned by digging (`coins` in the code and
 * the database), drawn as a gold pirate coin. A milled rim rings a sunken face stamped with a skull;
 * at 22px and up crossbones sit behind it and a glint catches the rim. Decorative unless given a
 * `label`.
 */

import { useId } from 'react'

const OUTLINE = '#7a4a0c'
const STAMP = '#8a5710'

// The milled edge: short notches around the rim
const MILLING = Array.from({ length: 24 }, (_, i) => {
  const radians = (i / 24) * Math.PI * 2
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)]
  return `M ${(12 + 9.4 * cos).toFixed(2)} ${(12 + 9.4 * sin).toFixed(2)} L ${(12 + 10.4 * cos).toFixed(2)} ${(12 + 10.4 * sin).toFixed(2)}`
}).join(' ')

// The skull: a rounded cranium narrowing to a jaw, with two eyes and a nose
const SKULL = 'M 12 6.9 C 14.9 6.9 16.4 8.8 16.4 11 C 16.4 12.5 15.6 13.4 14.8 13.9 L 14.8 15.6 C 14.8 16.2 14.4 16.6 13.8 16.6 L 10.2 16.6 C 9.6 16.6 9.2 16.2 9.2 15.6 L 9.2 13.9 C 8.4 13.4 7.6 12.5 7.6 11 C 7.6 8.8 9.1 6.9 12 6.9 Z'
const NOSE = 'M 12 12.3 L 12.75 13.6 L 11.25 13.6 Z'
const TEETH = 'M 11 15 L 11 16.6 M 12 15 L 12 16.6 M 13 15 L 13 16.6'
const BONES = 'M 6.6 6.6 L 17.4 17.4 M 17.4 6.6 L 6.6 17.4'
const GLINT = 'M5.3 4.1l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z'

/**
 * @param {{ size?: number, label?: string, className?: string }} props
 */
export default function CoinIcon({ size = 16, label, className }) {
  // Gradient ids unique to each icon, so many on one page don't borrow each other's
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const rim = `${id}-rim`
  const face = `${id}-face`
  const detailed = size >= 22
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
        <linearGradient id={rim} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#fff1a8" />
          <stop offset="0.45" stopColor="#f5c542" />
          <stop offset="1" stopColor="#c27c12" />
        </linearGradient>
        <radialGradient id={face} cx="40%" cy="35%" r="75%">
          <stop offset="0" stopColor="#ffe17a" />
          <stop offset="0.6" stopColor="#f0b632" />
          <stop offset="1" stopColor="#d58f1c" />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="10.9" fill={`url(#${rim})`} stroke={OUTLINE} strokeWidth="0.8" />
      {detailed && <path d={MILLING} stroke={OUTLINE} strokeWidth="0.45" strokeLinecap="round" opacity="0.5" />}
      <circle cx="12" cy="12" r="8.3" fill={`url(#${face})`} stroke={STAMP} strokeWidth="0.7" strokeOpacity="0.8" />
      {detailed && <path d={BONES} stroke="#fff3c4" strokeWidth="1.5" strokeLinecap="round" />}
      {detailed && <path d={BONES} stroke={STAMP} strokeWidth="0.5" strokeLinecap="round" opacity="0.6" />}
      <path d={SKULL} fill="#fff3c4" stroke={STAMP} strokeWidth="0.6" strokeLinejoin="round" />
      <circle cx="10.4" cy="11.1" r="1.25" fill={STAMP} />
      <circle cx="13.6" cy="11.1" r="1.25" fill={STAMP} />
      <path d={NOSE} fill={STAMP} />
      {detailed && <path d={TEETH} stroke={STAMP} strokeWidth="0.4" />}
      {detailed && <path d={GLINT} fill="#ffffff" />}
    </svg>
  )
}
