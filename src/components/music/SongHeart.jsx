'use client'

/**
 * @file components/music/SongHeart.jsx
 * @description Likes a song, or takes the like back.
 */

import clsx from 'clsx'
import { HeartIcon } from '@phosphor-icons/react'
import { useSongLike } from '@/hooks/useMusic'
import styles from './SongHeart.module.scss'

const countFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/**
 * @param {Object} props
 * @param {Object} props.song
 * @param {boolean} [props.counted] Shows how many people like it.
 * @param {string} [props.className]
 */
export default function SongHeart({ song, counted = false, className }) {
  const { liked, likes, toggle } = useSongLike(song)
  return (
    <button type="button" className={clsx(styles.heart, liked && styles['heart--liked'], className)} onClick={toggle} aria-pressed={liked} aria-label={`Like ${song.title}`} title={liked ? 'Take your like back' : 'Like'}>
      <HeartIcon size={20} weight={liked ? 'fill' : 'regular'} aria-hidden="true" />
      {counted && likes > 0 && <span>{countFormat.format(likes)}</span>}
    </button>
  )
}
