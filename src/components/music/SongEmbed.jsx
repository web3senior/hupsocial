'use client'

/**
 * @file components/music/SongEmbed.jsx
 * @description The song a post carries. A post keeps only the song's number, so a song that is taken
 * back or taken down stops playing in every post at once.
 */

import { useSong } from '@/hooks/useMusic'
import RecordCard from './RecordCard'
import SongList from './SongList'
import styles from './SongEmbed.module.scss'

/**
 * @param {Object} props
 * @param {{ id: number }} props.reference
 * @param {boolean} [props.compact] One line, for a post inside a post.
 */
export default function SongEmbed({ reference, compact = false }) {
  const id = Number(reference?.id)
  const isKnown = Number.isSafeInteger(id) && id > 0
  const { data: song, error, mutate } = useSong(isKnown ? id : null)

  if (song && !compact) return <RecordCard song={song} />
  return (
    <div className={styles.embed} data-compact={compact || undefined} data-waiting={(isKnown && !song && !error) || undefined} onClick={(event) => event.stopPropagation()}>
      {song ? (
        <SongList songs={[song]} />
      ) : !isKnown || error?.status === 404 ? (
        <p>This song is no longer on Hup.</p>
      ) : (
        error && (
          <p>
            The song did not load.{' '}
            <button type="button" onClick={() => mutate()}>
              Try again
            </button>
          </p>
        )
      )}
    </div>
  )
}
