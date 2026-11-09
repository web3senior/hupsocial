import PageTitle from '@/components/PageTitle'
import clsx from 'clsx'
import VaultDirectory from './_components/VaultDirectory'
import styles from './page.module.scss'

export const metadata = {
  title: 'Vaults',
  description: 'Hup coins with buyback vaults that burn the coin and staking vaults that share its rewards.',
}

// Every launchpad coin with a community vault; `?kind=staking` opens on the staking tab
export default async function VaultsPage({ searchParams }) {
  const { kind } = await searchParams
  return (
    <>
      <PageTitle name="Vaults" backHref="/launchpad" backLabel="Launchpad" containerWidth="xlarge" />
      <div className={styles.page}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge" data-header-shell data-page-frame>
          <header className={styles.page__header}>
            <h2 className={styles.page__title}>Coins with vaults</h2>
            <p className={styles.page__lead}>
              Buyback vaults turn a coin&apos;s fees into buys that burn it; staking vaults share them with holders. Anyone can create
              either for a Hup coin, and its creator can send trading fees there and lock them for good.
            </p>
          </header>
          <VaultDirectory initialKind={kind === 'staking' ? 'staking' : 'buyback'} />
        </div>
      </div>
    </>
  )
}
