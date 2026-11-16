import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { findMarketStock } from '@/lib/stocks/market'
import StockDetail from './_components/StockDetail'
import styles from '../../page.module.scss'

// The tab title and link preview name the stock; an unknown ticker falls back to the plain title
export async function generateMetadata({ params }) {
  const { ticker } = await params
  const wanted = decodeURIComponent(String(ticker)).toUpperCase()
  try {
    const stock = await findMarketStock(wanted)
    if (stock) return { title: `${stock.name} ($${stock.ticker})`, description: `Buy ${stock.name} ($${stock.ticker}) as a tokenized stock on Hup.` }
  } catch {
    // The page renders without the issuers too; only the title falls back
  }
  return { title: `$${wanted}` }
}

export default async function StockPage({ params }) {
  const { ticker } = await params
  return (
    <>
      <PageTitle name="Stocks" containerWidth="xlarge" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge">
          <StockDetail ticker={decodeURIComponent(String(ticker)).toUpperCase()} />
        </div>
      </div>
    </>
  )
}
