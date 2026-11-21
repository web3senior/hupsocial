import PageTitle from '@/components/PageTitle'
import ActivityLoader from './_components/ActivityLoader'
import styles from './page.module.scss'

export default function Loading() {
  return (
    <>
      <PageTitle name="Activity" />
      <div className={styles.page}>
        <div className={`__container ${styles.page__container}`} data-width="small">
          <ActivityLoader />
        </div>
      </div>
    </>
  )
}
