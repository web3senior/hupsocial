import clsx from 'clsx'
import styles from './ChatDock.module.scss'

// Always three, so the room keeps one shape from the wallet coming back to the messages landing
const BUBBLES = [
  { side: 'theirs', width: '58%' },
  { side: 'mine', width: '40%' },
  { side: 'theirs', width: '46%' },
]

/** Shimmering message bubbles that hold the room's place while its lines load. */
export default function ChatSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true" aria-label="Loading chat">
      {BUBBLES.map(({ side, width }, index) => (
        <span key={index} className={clsx(styles.skeleton__bubble, styles[`skeleton__bubble--${side}`])} style={{ width }} />
      ))}
    </div>
  )
}
