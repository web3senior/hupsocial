'use client'

import { useId } from 'react'
import clsx from 'clsx'
import styles from './PotMoney.module.scss'

// Where each piece floats, as a share of the container: x/y in %, size in px, a resting tilt, and
// its own drift timing so nothing moves in step. Fixed (never random) so server and client agree.
// Small, faint pieces read as far away; the larger ones sit up by the headline, to its right.
// `wide` pieces sit where a phone's narrower card puts text, so phones leave them out.
const PIECES = [
  // Around the headline: the big, near pieces, kept to the right of the pool figure
  { kind: 'note', x: 66, y: 9, size: 56, tilt: -18, depth: 'near', duration: 9, delay: -2, wide: true },
  { kind: 'btc', x: 82, y: 24, size: 42, tilt: -12, depth: 'near', duration: 7, delay: -4 },
  { kind: 'eth', x: 93, y: 7, size: 32, tilt: 10, depth: 'mid', duration: 8, delay: -1 },
  { kind: 'lyx', x: 55, y: 27, size: 26, tilt: 0, depth: 'mid', duration: 6, delay: -3, wide: true },
  { kind: 'btc', x: 44, y: 5, size: 20, tilt: 16, depth: 'far', duration: 11, delay: -5 },
  // Down the leaderboard: smaller and fainter, so the rows stay easy to read
  { kind: 'note', x: 90, y: 42, size: 38, tilt: 22, depth: 'mid', duration: 10, delay: -6 },
  { kind: 'eth', x: 60, y: 50, size: 18, tilt: 12, depth: 'far', duration: 12, delay: -2 },
  { kind: 'lyx', x: 34, y: 60, size: 20, tilt: -8, depth: 'far', duration: 9, delay: -7 },
  { kind: 'btc', x: 75, y: 68, size: 24, tilt: -20, depth: 'far', duration: 10, delay: -3 },
  { kind: 'note', x: 12, y: 80, size: 28, tilt: 30, depth: 'far', duration: 13, delay: -8 },
  { kind: 'eth', x: 50, y: 88, size: 18, tilt: -14, depth: 'far', duration: 11, delay: -4 },
  { kind: 'lyx', x: 64, y: 95, size: 22, tilt: 6, depth: 'far', duration: 8, delay: -5 },
]

function Coin({ kind, gold }) {
  return (
    <svg viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="20" r="18" fill={`url(#${gold})`} stroke="#cc8b24" strokeWidth="1.5" />
      <circle cx="20" cy="20" r="13.5" stroke="#fff0ac" strokeWidth="1.5" />
      {kind === 'btc' && (
        <text x="20" y="27.5" textAnchor="middle" fill="#a56b13" fontSize="20" fontFamily="Arial, sans-serif" fontWeight="700">
          ₿
        </text>
      )}
      {kind === 'eth' && <path d="m20 10 6 10-6 3.4-6-3.4zm0 14.6 6-3.4-6 8.8-6-8.8z" fill="#a56b13" />}
      {kind === 'lyx' && <path d="m20 11 7.8 4.5v9L20 29l-7.8-4.5v-9zm0 4.4-4 2.3v4.6l4 2.3 4-2.3v-4.6z" fill="#a56b13" fillRule="evenodd" />}
    </svg>
  )
}

function Note() {
  return (
    <svg viewBox="0 0 44 50" fill="none">
      <rect x="1" y="1" width="42" height="48" rx="5" fill="#3eaa7b" />
      <rect x="6" y="6" width="32" height="38" rx="3" stroke="#b3efd2" strokeWidth="2" />
      <ellipse cx="22" cy="25" rx="7" ry="10" fill="#b3efd2" />
    </svg>
  )
}

/**
 * Decorative money drifting across whatever it's placed in: absolutely positioned to fill its
 * (position: relative) parent, behind the content. The real pot balance is the text above it.
 * Still for anyone who prefers reduced motion.
 * @param {{ className?: string }} props
 */
export default function PotMoney({ className }) {
  const gold = `${useId()}-gold`

  return (
    <div className={clsx(styles.money, className)} aria-hidden="true">
      {/* One shared gradient for every coin */}
      <svg className={styles.money__defs} width="0" height="0" focusable="false">
        <defs>
          <linearGradient id={gold} x1="0%" y1="0%" x2="85%" y2="100%">
            <stop stopColor="#ffe99a" />
            <stop offset="0.5" stopColor="#f6c44d" />
            <stop offset="1" stopColor="#dc931d" />
          </linearGradient>
        </defs>
      </svg>
      {PIECES.map((piece, index) => (
        <span
          key={index}
          className={clsx(styles.money__piece, styles[`money__piece--${piece.depth}`], piece.wide && styles['money__piece--wide'])}
          style={{
            '--x': `${piece.x}%`,
            '--y': `${piece.y}%`,
            '--size': `${piece.size}px`,
            '--tilt': `${piece.tilt}deg`,
            '--duration': `${piece.duration}s`,
            '--delay': `${piece.delay}s`,
          }}
        >
          {piece.kind === 'note' ? <Note /> : <Coin kind={piece.kind} gold={gold} />}
        </span>
      ))}
    </div>
  )
}
