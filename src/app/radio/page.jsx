import { Suspense } from 'react'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { ContentSpinner } from '@/components/Loading'
import RadioPage from './_components/RadioPage'
import styles from './page.module.scss'

export const metadata = {
  title: 'Radio',
  description: 'Tune the Hup Radio dial, listen to stations live, tip their owners, or own a frequency for a year.',
}

export default function Radio() {
  return (
    <>
      <PageTitle name="Radio" containerWidth="medium" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="medium">
          {/* RadioPage reads ?f= for shared frequency links */}
          <Suspense fallback={<ContentSpinner />}>
            <RadioPage />
          </Suspense>
        </div>
      </div>
    </>
  )
}
