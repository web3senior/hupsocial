'use client'

import { useId } from 'react'
import { config } from '@/config/wagmi'
import styles from './ElixirTube.module.scss'

// The glass holds this much elixir under a little air; even a small share stays a visible band.
const DEPTH = 33
const THINNEST = 4
const FALLBACK = '#ffc04f'
const NEAR_BLACK = /^#(0{3}|([0-2][\da-f]){3})$/i

/** A network's brand color. One that is nearly black would look like an empty vial, so it gives its light accent. */
function colorOf(id) {
  const chain = config.chains.find((candidate) => candidate.id === id)
  if (!chain?.primaryColor) return FALLBACK
  return NEAR_BLACK.test(chain.primaryColor) ? chain.textColor : chain.primaryColor
}

/** Each network's band as `{ id, color, y, height }`, the largest gift at the bottom. */
function readBands(networks) {
  const total = networks.reduce((sum, { cents }) => sum + cents, 0)
  const heights = networks.map(({ cents }) => Math.max((cents / total) * DEPTH, THINNEST))
  const scale = DEPTH / heights.reduce((sum, height) => sum + height, 0)
  let floor = 38
  return networks.map(({ id }, i) => {
    const height = heights[i] * scale
    floor -= height
    return { id, color: colorOf(id), y: floor, height }
  })
}

/**
 * A vial of what someone gave, one band per network in that network's color. The text beside it
 * names the networks, so the picture itself is decorative.
 * @param {{ networks: { id: number, cents: number }[] }} props Largest gift first.
 */
export default function ElixirTube({ networks }) {
  const vial = useId()
  const bands = readBands(networks)

  return (
    <svg className={styles.tube} viewBox="0 0 26 66" aria-hidden="true" focusable="false">
      <radialGradient id={`${vial}glow`}>
        <stop stopColor={bands[0].color} stopOpacity="0.42" />
        <stop offset="1" stopColor={bands[0].color} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${vial}light`}>
        <stop stopColor="#fff" stopOpacity="0.85" />
        <stop offset="0.55" stopColor="#fff" stopOpacity="0.3" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </radialGradient>

      <ellipse className={styles.tube__glow} cx="13" cy="33" rx="31" ry="30" fill={`url(#${vial}glow)`} />
      <svg x="6.5" y="14" width="13" height="38" viewBox="0 0 13 38">
        <rect className={styles.tube__empty} width="13" height="38" />
        {bands.map(({ id, color, y, height }) => (
          <g key={id} style={{ '--elixir': color }}>
            <rect className={styles.tube__band} y={y} width="13" height={height + 0.5} />
            <ellipse className={styles.tube__surface} cx="6.5" cy={y} rx="6.5" ry="1.7" />
          </g>
        ))}
        {/* Starts at the surface, so light and bubbles vanish there; a second set of bubbles below the first keeps their rise seamless. */}
        <svg y="6" width="13" height="32" viewBox="0 0 13 32">
          <ellipse className={styles.tube__light} cx="6.5" cy="44" rx="12.3" ry="11.5" fill={`url(#${vial}light)`} />
          <path className={styles.tube__bubbles} d="M4 5h.01M8.6 14h.01M6 24h.01M4 37h.01M8.6 46h.01M6 56h.01" />
        </svg>
        <path d="M0 0H2V38H0ZM11 0H13V38H11Z" fill="#000" opacity="0.22" />
        <path d="M3.1 3V34" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" opacity="0.6" />
      </svg>
      <rect x="6.5" y="14" width="13" height="38" fill="none" stroke="#2a1e19" strokeWidth="1" />
      {['', 'matrix(1 0 0 -1 0 66)'].map((flip) => (
        <g key={flip} transform={flip || undefined} stroke="#2a1e19" strokeWidth="1" strokeLinejoin="round">
          <rect x="11.8" y="1" width="2.4" height="6" rx="1.2" fill="#8d7259" />
          <path d="M9.6 6H16.4L18.5 9.5H7.5Z" fill="#6d5a4b" />
          <rect x="4.5" y="9.5" width="17" height="5" rx="1.2" fill="#5d4c41" />
          <path d="M7 10.5V13.5M9.5 10.5V13.5" stroke="#c9a877" strokeWidth="1.1" opacity="0.7" />
        </g>
      ))}
    </svg>
  )
}
