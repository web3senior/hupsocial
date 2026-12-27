/**
 * @file components/music/PlaySign.jsx
 * @description The sign of what a press on a song does: play it, pause it, or wait while it loads.
 */

import { PauseIcon, PlayIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'

/**
 * @param {Object} props
 * @param {'idle' | 'loading' | 'playing' | 'paused' | 'failed'} props.state What the song is doing (useSongState).
 * @param {number} props.size In pixels.
 */
export default function PlaySign({ state, size }) {
  if (state === 'loading') return <Spinner size={size} />
  const Icon = state === 'playing' ? PauseIcon : PlayIcon
  return <Icon size={size} weight="fill" aria-hidden="true" />
}
