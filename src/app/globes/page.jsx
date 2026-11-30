import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import GlobeHome from './_components/GlobeHome'
import styles from './page.module.scss'

export const metadata = {
  title: 'Globes',
  description: '4,000 little worlds in glass globes on LUKSO. Mint one, dress it up with decor, write in its sand, and keep it or trade it.',
}

export default function GlobesPage() {
  return (
    <>
      <PageTitle name="Globes" containerWidth="medium" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="medium">
          <GlobeHome />
        </div>
      </div>
    </>
  )
}
