import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { getBasket } from '@/lib/stocks/baskets'
import BasketView from './_components/BasketView'
import styles from '../page.module.scss'

// The title and link preview name the basket when it is public; a private one stays generic
export async function generateMetadata({ params }) {
  const { id } = await params
  try {
    const basket = await getBasket(id)
    if (basket?.isPublic && basket.status !== 'archived') {
      const tickers = (basket.research?.picks ?? []).map((pick) => `$${pick.ticker}`).join(' ')
      return { title: basket.name, description: `A tokenized-stock basket on Hup: ${tickers}`.slice(0, 200) }
    }
  } catch {
    // The page renders without a database too; only the title falls back
  }
  return { title: 'Stock basket' }
}

export default async function BasketPage({ params }) {
  const { id } = await params
  return (
    <>
      <PageTitle name="Stocks" containerWidth="large" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="large">
          <BasketView id={id} />
        </div>
      </div>
    </>
  )
}
