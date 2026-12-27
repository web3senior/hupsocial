/**
 * @file components/music/SongList.jsx
 * @description Songs as a list, numbered when it is a chart.
 */

import SongRow from './SongRow'
import styles from './SongList.module.scss'

/**
 * @param {Object} props
 * @param {Object[]} props.songs
 * @param {Object[]} [props.queue] The longer list these are a part of, which plays on after them.
 * @param {number} [props.from] The number of the first one, for a chart.
 * @param {'album' | 'artist'} [props.on] The page it stands on, where its songs have one artist.
 */
export default function SongList({ songs, queue = songs, from, on }) {
  return (
    <div className={styles.songs}>
      <ol className={styles.songs__list} start={from}>
        {songs.map((song, index) => (
          <SongRow key={song.id} song={song} songs={queue} place={from && from + index} on={on} />
        ))}
      </ol>
    </div>
  )
}

/** Where a list is about to be. */
export function SongListWaiting({ rows = 5 }) {
  return (
    <div className={styles.waiting} aria-busy="true" aria-label="Loading songs">
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  )
}
