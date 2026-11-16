import { Suspense } from 'react'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import StocksHome from './_components/StocksHome'
import MarketDirectory from './market/_components/MarketDirectory'
import styles from './page.module.scss'

export const metadata = {
  title: 'Stocks',
  description: 'Every tokenized stock you can buy on Hup, and baskets Hup’s agent researches and keeps on target for you.',
}

/** /stocks: the market first, laid out like the launchpad, then baskets below it. */
export default function StocksPage() {
  return (
    <>
      <PageTitle name="Stocks" containerWidth="xlarge" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge">
          <MarketDirectory />
          {/* StocksHome reads ?include= and ?build= from the query string, which needs a boundary */}
          <Suspense fallback={null}>
            <StocksHome />
          </Suspense>
        </div>
      </div>
    </>
  )
}
