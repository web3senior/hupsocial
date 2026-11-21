import { Spinner } from '@/components/Loading'
import styles from './ActivityLoader.module.scss'

const label = 'Loading'

export default function ActivityLoader() {
  return (
    <div className={styles['activity-loader']} role="progressbar" aria-label={label}>
      <span className={styles['activity-loader__icon']} aria-hidden="true">
        <Spinner size={12} />
      </span>
      <span>{label}</span>
    </div>
  )
}
