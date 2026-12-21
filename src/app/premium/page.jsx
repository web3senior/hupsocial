import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import PremiumPlans from './_components/PremiumPlans'
import styles from './page.module.scss'

export default function PremiumPage() {
  return (
    <>
      <PageTitle name="Premium" />
      <div className={styles.page}>
        <div className={clsx('__container', styles.page__container)} data-width="large">
          <PremiumPlans />
        </div>
      </div>
    </>
  )
}
