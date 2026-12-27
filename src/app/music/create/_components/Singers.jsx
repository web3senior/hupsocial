import SongCover from '@/components/music/SongCover'
import styles from './Singers.module.scss'

/**
 * Which of somebody's artists a song is by. With one artist there is nothing to pick.
 * @param {Object} props
 * @param {string} props.label
 * @param {Object[]} props.artists
 * @param {number} props.value The id of one of them.
 * @param {(id: number) => void} props.onChange
 */
export default function Singers({ label, artists, value, onChange }) {
  if (artists.length < 2) return null
  return (
    <fieldset className={styles.singers}>
      <legend>{label}</legend>
      {artists.map((artist) => (
        <label key={artist.id} className={styles.singers__one}>
          <input type="radio" name="artist" checked={artist.id === value} onChange={() => onChange(artist.id)} />
          <SongCover song={{ artist }} className={styles.singers__face} />
          <span>{artist.name}</span>
        </label>
      ))}
    </fieldset>
  )
}
