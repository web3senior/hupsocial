import PageTitle from '@/components/PageTitle'
import clsx from 'clsx'
import BridgePanel from './_components/BridgePanel'
import styles from './page.module.scss'

export const metadata = { title: 'Bridge', description: 'Bridge Hup coins across supported networks with Chainlink CCIP.' }

// Launch-aware Hup coin transfers with searchable coin selection.
export default async function BridgePage({ searchParams }) {
  const { token } = await searchParams
  return (
    <>
      <PageTitle name="Bridge" backHref="/launchpad" backLabel="Launchpad" containerWidth="xlarge" />
      <div className={styles.page}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge" data-header-shell data-page-frame>
          <header className={styles.page__header}>
            <div>
              <h2 className={styles.page__title}>Move your Hup coins</h2>
              <p className={styles.page__lead}>Choose a coin, select your networks and bridge.</p>
            </div>
            <span className={styles.page__provider}>
              <img src="/launchpad/chainlink.svg" alt="" width={16} height={16} />
              Powered by Chainlink CCIP
            </span>
          </header>
          <BridgePanel initialToken={typeof token === 'string' ? token : null} />
        </div>
      </div>
    </>
  )
}
