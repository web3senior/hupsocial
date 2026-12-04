import { PageLoader } from '@/components/Loading'
import styles from './_components/ShortsFeed.module.scss'

// Same full-width, full-height slot the feed's own loader uses, so the spinner doesn't jump
// from the narrow feed track to the centre when the route hands over to ShortsFeed.
export default function Loading() {
  return (
    <div className={styles.shortsFeed__state}>
      <PageLoader />
    </div>
  )
}
