import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import PredictHub from './_components/PredictHub'
import styles from './updown/page.module.scss'

export const metadata = {
  title: 'Predict',
  description: 'Call the next round on Bitcoin, Ethereum and more in LYX, or back an outcome in markets the community creates.',
}

/** /predict: Up or Down first, then the markets people create, filtered from one rail. */
export default function PredictPage() {
  return (
    <>
      <PageTitle name="Predict" containerWidth="xlarge" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="xxlarge">
          <PredictHub />
        </div>
      </div>
    </>
  )
}
