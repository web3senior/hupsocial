import PageTitle from '@/components/PageTitle'
import ActivityStream from './_components/ActivityStream'
import styles from './page.module.scss'

export const metadata = {
  title: 'Activity',
  description: 'Everything happening on Hup right now — posts, likes, follows, NFT sales, offers, tips, bets and swaps.',
}

export default function Page() {
  return (
    <>
      {/* The stream titles itself ("Activity All ⌄"), so the app header only keeps document.title */}
      <PageTitle name={`Activity`} showInHeader={false} spacer={false} />
      <div className={`${styles.page} ms-motion-slideDownIn`}>
        <div className={`__container ${styles.page__container}`} data-width="small">
          <ActivityStream />
        </div>
      </div>
    </>
  )
}
