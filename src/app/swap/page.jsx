import PageTitle from '@/components/PageTitle'
import SwapPanel from '@/components/swap/SwapPanel'
import { readSwapIntent } from '@/lib/swapIntent'
import styles from './page.module.scss'

export const metadata = {
  title: 'Swap',
  description: 'Swap ETH on Ethereum for LYX on LUKSO, or LYX for ETH.',
}

const one = (value) => (Array.isArray(value) ? value[0] : value)

// A link can fill the form in (/swap?from=ETH&to=LYX&amount=0.1). It never swaps by itself
export default async function SwapPage({ searchParams }) {
  const params = await searchParams
  const intent = readSwapIntent({ from: one(params.from), to: one(params.to), amount: one(params.amount) })
  const start = intent.error ? { from: 'ETH', amount: '' } : { from: intent.from, amount: intent.amount ?? '' }

  return (
    <>
      <PageTitle name="Swap" />
      <div className={styles.page}>
        <div className={`__container ${styles.page__container}`} data-width="small">
          <header className={styles.page__intro}>
            <h2 className={styles.page__title}>Swap ETH and LYX</h2>
            <p className={styles.page__lead}>ETH on Ethereum for LYX on LUKSO, or the other way round.</p>
          </header>
          {/* A new link is a new swap, even when the page is already open */}
          <SwapPanel key={`${start.from}:${start.amount}`} {...start} />
          <p className={styles.page__note}>
            KyberSwap makes the swap on Ethereum, and Hyperlane moves the LYX between Ethereum and LUKSO. Hup never holds your money.
          </p>
        </div>
      </div>
    </>
  )
}
