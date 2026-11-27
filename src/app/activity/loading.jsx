import PageTitle from '@/components/PageTitle'
import ActivitySkeleton from './_components/ActivitySkeleton'
import styles from './page.module.scss'

export default function Loading() {
  return (
    <>
      <PageTitle name="Activity" showInHeader={false} spacer={false} />
      <div className={styles.page}>
        <div className={`__container ${styles.page__container}`} data-width="small">
          <ActivitySkeleton withBar />
        </div>
      </div>
    </>
  )
}
