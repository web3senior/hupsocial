import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import UpDownDirectory from './_components/UpDownDirectory'
import styles from './page.module.scss'

export const metadata = {
  title: 'Up or Down',
  description: 'Call the next round on Bitcoin, Ethereum and more, staked in LYX on LUKSO.',
}

/** /predict/updown: every Up or Down market as a grid; each card opens its market. */
export default function UpDownPage() {
  return (
    <>
      <PageTitle name="Up or Down" containerWidth="xlarge" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge">
          <UpDownDirectory />
        </div>
      </div>
    </>
  )
}
