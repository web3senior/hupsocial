import PairRegistry from '@/components/launchpad/PairRegistry'
import { readListedStocks } from '@/lib/launchpad/pairList'
import styles from './layout.module.scss'

export const metadata = {
  title: { template: '%s · Launchpad', default: 'Launchpad' },
  description: 'Launch and trade coins at one address on every chain, moved between them by Chainlink CCIP.',
}

// The admin's stock list is read per request, so a newly listed stock shows without a deploy
export const dynamic = 'force-dynamic'

export default async function CoinsLayout({ children }) {
  const stocks = await readListedStocks()
  return (
    <PairRegistry stocks={stocks}>
      <div className={styles.coins}>{children}</div>
    </PairRegistry>
  )
}
