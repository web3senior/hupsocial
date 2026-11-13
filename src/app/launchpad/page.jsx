import { Suspense } from 'react'
import PageTitle from '@/components/PageTitle'
import clsx from 'clsx'
import Hero from './_components/Hero'
import Performance from './_components/Performance'
import TopTokens from './_components/TopTokens'
import LaunchDirectory from './_components/LaunchDirectory'
import styles from './page.module.scss'

export const metadata = { title: { absolute: 'Launchpad' } }

// The coin launchpad's home: the claim, the numbers, the newest coins, then every launch
export default function CoinsPage() {
  return (
    <>
      <PageTitle name="Launchpad" containerWidth="xlarge" paddingTop={false} />
      <div className={styles.page}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge" data-header-shell>
          <Hero />
          <Performance />
          <TopTokens />
          {/* The directory reads its sort, chain and layout from the query string (useSearchParams), which needs a boundary */}
          <Suspense fallback={null}>
            <LaunchDirectory />
          </Suspense>
        </div>
      </div>
    </>
  )
}
