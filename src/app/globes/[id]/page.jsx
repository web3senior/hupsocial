import { notFound } from 'next/navigation'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { GLOBE_MAX_SUPPLY, parseGlobeNumber } from '@/config/globes'
import GlobeView from './_components/GlobeView'
import styles from './page.module.scss'

const count = new Intl.NumberFormat('en')

export async function generateMetadata({ params }) {
  const { id } = await params
  const number = parseGlobeNumber(id)
  if (!number) return { title: 'Globe' }
  return {
    title: `Globe #${number}`,
    description: `Hup Globe #${number} of ${count.format(GLOBE_MAX_SUPPLY)}: a little world in a glass globe on LUKSO. Spin it, dress it with decor, or make an offer.`,
  }
}

export default async function GlobePage({ params }) {
  const { id } = await params
  const number = parseGlobeNumber(id)
  if (!number) notFound()

  return (
    <>
      <PageTitle name={`Globe #${number}`} containerWidth="large" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="large">
          <GlobeView number={number} />
        </div>
      </div>
    </>
  )
}
