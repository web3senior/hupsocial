import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import UpDownBoard from '../_components/UpDownBoard'
import styles from '../page.module.scss'

const description = 'Call the next round, staked in LYX on LUKSO.'

/* The root layout pins canonical to '/', which X follows — each market states its own URL so a
   shared link resolves to the market rather than the home page */
export async function generateMetadata({ params }) {
  const { marketId } = await params
  const url = `/predict/updown/${marketId}`

  return {
    title: 'Up or Down',
    description,
    alternates: { canonical: url },
    openGraph: { type: 'website', url, siteName: process.env.NEXT_PUBLIC_NAME, locale: 'en_US', title: 'Up or Down', description },
  }
}

/** /predict/updown/<marketId>[?side=up|down]: one market's live round, trade card and history. */
export default async function UpDownMarketPage({ params, searchParams }) {
  const { marketId } = await params
  const { side } = await searchParams
  const id = Number(marketId)

  return (
    <>
      <PageTitle name="Up or Down" containerWidth="xlarge" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge">
          <UpDownBoard initialMarketId={Number.isSafeInteger(id) && id > 0 ? id : null} initialSide={side === 'up' || side === 'down' ? side : null} />
        </div>
      </div>
    </>
  )
}
