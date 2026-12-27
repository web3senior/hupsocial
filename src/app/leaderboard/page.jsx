import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import Leaderboard from './_components/Leaderboard'
import styles from './page.module.scss'

export const metadata = {
  title: 'Leaderboard',
  description: 'Who is doing the most on Hup: posts, likes, tips and followers added up into one all-time ranking.',
  alternates: { canonical: '/leaderboard' },
}

/** /leaderboard: everyone ranked, and the reader's own place. /points redirects here. */
export default function Page() {
  return (
    <>
      <PageTitle name="Leaderboard" />
      <div className={clsx(styles.page, 'animate fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="large">
          <Leaderboard />
        </div>
      </div>
    </>
  )
}
