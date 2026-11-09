'use client'

import dynamic from 'next/dynamic'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import PageTitle from '@/components/PageTitle'
import { ContentSpinner } from '@/components/Loading'
import useAdminPass from '../_components/useAdminPass'
import styles from './page.module.scss'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const BotPanel = dynamic(() => import('./_components/BotPanel'), { ssr: false, loading: () => <ContentSpinner /> })

// The arbitrage bot in the browser rather than a command line: a live dashboard beside its setup (wallet, funds, tokens, settings)
export default function BotPage() {
  const { address, isConnected } = useConnection()
  const adminPass = useAdminPass(address)
  const isAdmin = isConnected && Boolean(ADMIN_WALLET) && address?.toLowerCase() === ADMIN_WALLET

  if (!isAdmin || !adminPass.unlocked) {
    return (
      <>
        <PageTitle name="Arbitrage bot" backHref="/admin" backLabel="Admin" containerWidth="xlarge" />
        <div className={styles.page}>
          <div className={clsx('__container', styles.page__container)} data-width="xlarge">
            <p>{!isConnected ? 'Connect your admin wallet to continue.' : !isAdmin ? 'You do not have permission to access this page.' : 'Sign with the admin wallet to open the arbitrage bot.'}</p>
            {isAdmin && (
              <button type="button" className={styles.page__unlock} disabled={adminPass.signing} onClick={adminPass.unlock}>
                {adminPass.signing ? 'Signing…' : 'Sign to continue'}
              </button>
            )}
            {adminPass.error && <p role="alert">{adminPass.error}</p>}
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <PageTitle name="Arbitrage bot" backHref="/admin" backLabel="Admin" containerWidth="xlarge" />
      <div className={styles.page}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge">
          <header className={styles.page__head}>
            <p>
              Every chain prices each Hup coin in its own market, so the prices drift apart. This bot buys where a coin is cheap, carries it
              over the launchpad&rsquo;s Chainlink CCIP bridge to the chain where it is dear, and sells it on arrival: it pulls the prices back
              together, keeps the difference, and holds nothing between trades. It runs in this tab, with a wallet only this browser holds.
            </p>
            <p className={styles.page__warning}>
              The bot&rsquo;s key is encrypted with your password and kept in this browser only. Use a fresh wallet holding only what you are
              prepared to lose: anything that can read this page while the vault is unlocked can read the key.
            </p>
          </header>
          <BotPanel />
        </div>
      </div>
    </>
  )
}
