import PageTitle from '@/components/PageTitle'
import InsightsHeader from './_components/InsightsHeader'
import InsightsSkeleton from './_components/InsightsSkeleton'
import styles from './page.module.scss'

export default function Loading() {
  return (
    <>
      <PageTitle name="Insights" showInHeader={false} spacer={false} />
      <div className={styles.page}>
        <div className={`__container ${styles.page__container}`} data-width="small">
          <InsightsHeader isLoading />
          <div className={styles.page__card}>
            <InsightsSkeleton />
          </div>
        </div>
      </div>
    </>
  )
}
