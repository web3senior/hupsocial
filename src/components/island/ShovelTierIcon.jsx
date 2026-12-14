'use client'

/**
 * @file components/island/ShovelTierIcon.jsx
 * @description The digging shovel at each of its levels (config/islandDig.js SHOVELS), one shape in
 * four materials so they read as the same tool getting better: wooden (an all-wood spade with its
 * grain), iron (a steel blade on a wooden shaft), golden (a gold blade with a gold collar) and
 * diamond (a faceted crystal blade on a silver shaft). Drawn upright, then leant at 45° with the
 * grip top right. At 22px and up the golden and diamond ones sparkle. Decorative unless given a
 * `label`.
 */

import { useId } from 'react'

// Each level's materials: the shaft and grip, the collar where the blade meets it, the blade's
// gradient (light to dark), and the marks on the blade (wood grain, steel ridge, crystal facets)
const MATERIALS = {
  wooden: { handle: ['#d79a5b', '#8a5427'], collar: '#7a4a22', blade: ['#f0c48e', '#d29559', '#9c6232'], marks: '#7a4a22', outline: '#5a3416' },
  iron: { handle: ['#c98a4b', '#7e4b22'], collar: '#4b5563', blade: ['#ffffff', '#cbd5e1', '#64748b'], marks: '#ffffff', outline: '#334155' },
  golden: { handle: ['#8a5428', '#4a2a10'], collar: '#f5c542', blade: ['#fff6c2', '#f5c542', '#c27c12'], marks: '#fff6c2', outline: '#7a4a0c' },
  diamond: { handle: ['#f1f5f9', '#94a3b8'], collar: '#67e8f9', blade: ['#ecfeff', '#7dd3fc', '#3b82f6'], marks: '#ffffff', outline: '#1e3a8a' },
}

// The upright shovel in a 24×24 box: a D grip on top, the shaft, a collar, and a pointed spade
const GRIP = 'M9.2 1.6 h5.6 a1.6 1.6 0 0 1 1.6 1.6 v1.1 a1.6 1.6 0 0 1 -1.6 1.6 h-5.6 a1.6 1.6 0 0 1 -1.6 -1.6 v-1.1 a1.6 1.6 0 0 1 1.6 -1.6 z M9.6 2.9 v1.7 h4.8 v-1.7 z'
const SHAFT = 'M11.15 5.6 h1.7 v8.2 h-1.7 z'
const COLLAR = 'M10.3 13.2 h3.4 v1.8 h-3.4 z'
const BLADE = 'M7.4 14.6 h9.2 v3.4 c0 2.6 -2.2 4.4 -4.6 5.4 c-2.4 -1 -4.6 -2.8 -4.6 -5.4 z'
// What each material shows on its blade
const MARKS = {
  wooden: 'M9.4 15.6 c0.4 2.2 0.4 3.8 1.4 5.6 M12 15.4 v6.6 M14.6 15.6 c-0.4 2.2 -0.4 3.8 -1.4 5.6',
  iron: 'M12 15.2 v6.8',
  golden: 'M12 15.2 v6.8',
  diamond: 'M7.4 17.6 L12 15 L16.6 17.6 M12 15 V23.2 M7.6 18.6 L12 23 L16.4 18.6',
}
const SPARKLE = 'M19.6 13.4l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z'

/**
 * @param {{ kind?: 'wooden'|'iron'|'golden'|'diamond', size?: number, label?: string, className?: string }} props
 */
export default function ShovelTierIcon({ kind = 'wooden', size = 16, label, className }) {
  const material = MATERIALS[kind] ?? MATERIALS.wooden
  // Gradient ids unique to each icon, so many on one page don't borrow each other's
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const handle = `${id}-handle`
  const blade = `${id}-blade`
  const shiny = kind === 'golden' || kind === 'diamond'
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
        <linearGradient id={handle} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={material.handle[0]} />
          <stop offset="1" stopColor={material.handle[1]} />
        </linearGradient>
        <linearGradient id={blade} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor={material.blade[0]} />
          <stop offset="0.5" stopColor={material.blade[1]} />
          <stop offset="1" stopColor={material.blade[2]} />
        </linearGradient>
      </defs>
      {/* Leant over, grip to the top right, scaled a touch so the diagonal fills the box */}
      <g transform="rotate(45 12 12) translate(12 12) scale(1.16) translate(-12 -12.4)">
        <path d={GRIP} fill={`url(#${handle})`} fillRule="evenodd" stroke={material.outline} strokeWidth="0.6" strokeLinejoin="round" />
        <path d={SHAFT} fill={`url(#${handle})`} stroke={material.outline} strokeWidth="0.6" />
        <path d={BLADE} fill={`url(#${blade})`} stroke={material.outline} strokeWidth="0.7" strokeLinejoin="round" />
        <path d={MARKS[kind] ?? MARKS.wooden} fill="none" stroke={material.marks} strokeWidth="0.55" strokeLinecap="round" strokeLinejoin="round" opacity={kind === 'wooden' ? 0.55 : 0.7} />
        <path d={COLLAR} fill={material.collar} stroke={material.outline} strokeWidth="0.5" />
      </g>
      {shiny && size >= 22 && <path d={SPARKLE} fill="#ffffff" stroke={kind === 'golden' ? '#e8b54a' : '#38bdf8'} strokeWidth="0.45" strokeLinejoin="round" />}
    </svg>
  )
}
