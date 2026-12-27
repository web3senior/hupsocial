import clsx from 'clsx'
import { SONG_MODELS } from '@/config/music'
import { inDollars } from '@/lib/music/allowance'
import styles from './ModelField.module.scss'


/**
 * The music model a song is made with, and what that costs. With more than one, people pick here.
 * @param {Object} props
 * @param {string} props.value The id of one of SONG_MODELS.
 * @param {(id: string) => void} props.onChange
 * @param {Object<string, number>} props.prices What a song costs, in dollars, by the id of its model.
 * @param {string} props.note
 */
export default function ModelField({ value, onChange, prices, note }) {
  const isChoice = SONG_MODELS.length > 1
  const Models = isChoice ? 'fieldset' : 'div'
  const Name = isChoice ? 'legend' : 'p'
  const Model = isChoice ? 'label' : 'div'
  return (
    <Models className={styles.models}>
      <Name className={styles.models__name}>Music model</Name>
      {SONG_MODELS.map(({ id, name, maker }) => (
        <Model key={id} className={clsx(styles.model, isChoice && styles['model--choice'])}>
          {isChoice && <input type="radio" name="model" value={id} checked={id === value} onChange={() => onChange(id)} />}
          <span>
            <strong>{name}</strong> by {maker}
          </span>
          <span className={styles.model__price}>{inDollars(prices[id])} a song</span>
        </Model>
      ))}
      <p className={styles.models__note}>{note}</p>
    </Models>
  )
}
