'use client'

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { PlusIcon, ScalesIcon, UsersThreeIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import EmptyState from '@/components/ui/EmptyState'
import { stocksRequest, useStocksSession } from '@/hooks/stocks/useStocksSession'
import BasketCard from './BasketCard'
import NewBasketDialog from './NewBasketDialog'
import styles from './StocksHome.module.scss'

const HOW_IT_WORKS = [
  { title: 'Say it', text: 'One sentence and an amount: “AI and the chips behind it, $100”.' },
  { title: 'Review', text: 'The agent picks the stocks and the limits, with sources for every pick.' },
  { title: 'Approve', text: 'Sign the trades. Nothing moves without your signature.' },
  { title: 'Stay on target', text: 'The agent watches for drift and prepares rebalances for you to approve.' },
]

// One tap opens the popup with the sentence already written
const IDEAS = [
  { label: 'AI & chips', text: 'AI and the chips behind it' },
  { label: 'Space', text: 'Space companies' },
  { label: 'Robotics', text: 'Robots and automation, nothing too risky' },
  { label: 'Clean energy', text: 'Clean energy for the long term' },
  { label: 'Big Tech', text: 'The biggest tech companies' },
  { label: 'Crypto economy', text: 'Companies building the crypto economy' },
]

/** /stocks: build a basket in a popup, the owner's baskets, and baskets others shared to copy. */
export default function StocksHome() {
  const router = useRouter()
  const session = useStocksSession()
  const { request } = session
  // "Build a basket with $NVDA" on a stock page lands here with ?include=NVDA&issuer=robinhood
  const params = useSearchParams()
  const linked = params.get('include') ? { include: params.get('include'), issuer: params.get('issuer') } : null
  const [mine, setMine] = useState(null)
  const [shared, setShared] = useState(null)
  // The popup's seed while it is open, null while closed
  const [composing, setComposing] = useState(linked)

  // The market's "Build a basket" links here with ?build=1: open the popup, then drop the flag so
  // closing it and pressing the button again opens it again
  const buildRequested = params.get('build') === '1'
  useEffect(() => {
    if (!buildRequested) return
    // The flag arrives through the URL, which this effect turns into the popup once
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setComposing((current) => current ?? {})
    document.getElementById('baskets')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    router.replace('/stocks', { scroll: false })
  }, [buildRequested, router])

  useEffect(() => {
    stocksRequest('/api/v1/stocks/baskets?scope=public', null)
      .then((data) => setShared(data.baskets))
      .catch(() => setShared([]))
  }, [])

  useEffect(() => {
    if (!session.session) return
    let live = true
    request('/api/v1/stocks/baskets')
      .then((data) => live && setMine(data.baskets))
      .catch(() => live && setMine([]))
    return () => {
      live = false
    }
  }, [session.session, request])

  const isMine = (basket) => Boolean(session.wallet) && String(basket.owner).toLowerCase() === session.wallet

  // Quick buy on someone else's basket: copy it, then land on the copy ready to fund
  const copy = async (basket) => {
    const token = session.session || (await session.signIn().catch(() => null))
    if (!token) return
    try {
      const { basket: copied } = await stocksRequest('/api/v1/stocks/baskets', token, { method: 'POST', body: JSON.stringify({ copyFrom: basket.id }) })
      router.push(`/stocks/${copied.id}`)
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const open = (seed = {}) => setComposing(seed)

  return (
    <div className={styles.home}>
      {composing && <NewBasketDialog session={session} seed={composing} onExited={() => setComposing(null)} />}

      <section className={styles.hero} id="baskets" aria-labelledby="baskets-title">
        <h2 id="baskets-title" className={styles.hero__title}>
          Baskets: own a theme, not one stock
        </h2>
        <p className={styles.hero__lead}>
          Tell Hup what you’re into and how much to put in. Its agent picks the stocks, reads the latest news on each, and keeps the basket on target.
        </p>
        <div className={styles.hero__actions}>
          <button type="button" className={styles.hero__cta} onClick={() => open()}>
            <PlusIcon size={16} weight="bold" aria-hidden="true" /> Build a basket
          </button>
        </div>
        <div className={styles.ideas}>
          <span className={styles.ideas__label}>Or start from an idea</span>
          <ul className={styles.ideas__list}>
            {IDEAS.map((idea) => (
              <li key={idea.label}>
                <button type="button" className={styles.ideas__chip} onClick={() => open({ text: idea.text })}>
                  {idea.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <ol className={styles.how} aria-label="How it works">
        {HOW_IT_WORKS.map((step, index) => (
          <li key={step.title} className={styles.how__step}>
            <span className={styles.how__number} aria-hidden="true">
              {index + 1}
            </span>
            <span className={styles.how__text}>
              <strong>{step.title}</strong>
              <span>{step.text}</span>
            </span>
          </li>
        ))}
      </ol>

      {session.session && (
        <section className={styles.section} aria-labelledby="stocks-mine">
          <header className={styles.section__head}>
            <h2 id="stocks-mine" className={styles.section__title}>
              <ScalesIcon size={18} aria-hidden="true" /> Your baskets
            </h2>
            {mine?.length > 0 && (
              <button type="button" className={styles.section__action} onClick={() => open()}>
                <PlusIcon size={14} weight="bold" aria-hidden="true" /> New basket
              </button>
            )}
          </header>
          {mine === null && <Spinner size={20} label="Loading your baskets" />}
          {mine?.length === 0 && <EmptyState>No baskets yet. Build one above, or copy one below.</EmptyState>}
          {mine?.length > 0 && (
            <ul className={styles.grid}>
              {mine.map((basket) => (
                <BasketCard key={basket.id} basket={basket} mine />
              ))}
            </ul>
          )}
        </section>
      )}

      <section className={styles.section} aria-labelledby="stocks-shared">
        <header className={styles.section__head}>
          <div>
            <h2 id="stocks-shared" className={styles.section__title}>
              <UsersThreeIcon size={18} aria-hidden="true" /> Baskets people shared
            </h2>
            <p className={styles.section__hint}>Quick buy copies a basket to your account, ready to fund. Their amounts stay private.</p>
          </div>
        </header>
        {shared === null && <Spinner size={20} label="Loading shared baskets" />}
        {shared?.length === 0 && <EmptyState>No one has shared a live basket yet.</EmptyState>}
        {shared?.length > 0 && (
          <ul className={styles.grid}>
            {shared.map((basket) => (
              <BasketCard key={basket.id} basket={basket} mine={isMine(basket)} onCopy={copy} />
            ))}
          </ul>
        )}
      </section>

      <p className={styles.fine}>
        You’ll need USDC on Base (Coinbase stocks) or USDG on Robinhood Chain (Robinhood stocks) in your wallet. Not available to U.S. persons or in restricted jurisdictions. Information only, not
        financial advice.
      </p>
    </div>
  )
}
