'use client'

import Link from 'next/link'
import useSWR from 'swr'
import { useConnection } from 'wagmi'
import { ChartBarIcon, SealCheckIcon, WalletIcon } from '@phosphor-icons/react'
import PageTitle from '@/components/PageTitle'
import FeedError from '@/components/ui/FeedError'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useClientMounted } from '@/hooks/useClientMount'
import { usePremium } from '@/hooks/usePremium'
import useStoredChoice from '@/hooks/useStoredChoice'
import { openConnect } from '@/lib/connectDialog'
import { DEFAULT_INSIGHTS_PERIOD, INSIGHTS_PERIODS, periodName } from '@/lib/insights/periods'
import { localTimeZone } from '@/lib/scheduledPosts'
import InsightsHeader from './_components/InsightsHeader'
import InsightsReport from './_components/InsightsReport'
import InsightsSkeleton from './_components/InsightsSkeleton'
import styles from './page.module.scss'

const PERIOD_VALUES = INSIGHTS_PERIODS.map((period) => period.value)

/** The answer along with the address it came from, to tell one held over from another period. */
const fetcher = async (url) => {
  const response = await fetch(url)
  const body = await response.json()
  if (!response.ok || !body.success) throw new Error(body.error || 'Insights failed to load')
  return { ...body, url }
}

export default function InsightsPage() {
  const mounted = useClientMounted()
  // The wallet you are on the network you are on, which is also whose Premium usePremium reads
  const { address, isConnected } = useActiveWallet()
  const { status } = useConnection()
  const { isPremium } = usePremium()
  const [period, setPeriod] = useStoredChoice('insights-period', PERIOD_VALUES, DEFAULT_INSIGHTS_PERIOD)

  const url = mounted && isConnected && address ? `/api/v1/users/${address}/insights?period=${period}&tz=${encodeURIComponent(localTimeZone())}` : null

  // keepPreviousData holds the last period on screen while the next one loads, so a change of
  // period dims the page instead of swapping it for a skeleton
  const { data, error, isValidating, mutate } = useSWR(url, fetcher, { keepPreviousData: true, revalidateOnFocus: false })
  const isHeldOver = Boolean(data) && data.url !== url
  // Once this period has failed, the last one's numbers would only sit under the wrong title
  const answer = error && isHeldOver ? null : data
  // wagmi reports disconnected until a returning wallet finishes reconnecting
  const isSettling = !mounted || status === 'reconnecting' || status === 'connecting'
  const isSignedOut = !isSettling && !isConnected
  const isShortened = Boolean(answer?.meta.clamped)

  return (
    <>
      <PageTitle name="Insights" showInHeader={false} spacer={false} />
      <div className={styles.page}>
        <div className={`__container ${styles.page__container}`} data-width="small">
          <InsightsHeader period={isSignedOut ? null : isShortened && !isHeldOver ? DEFAULT_INSIGHTS_PERIOD : period} onPeriodChange={setPeriod} isPremium={isPremium} />

          <div className={styles.page__card}>
            {isSignedOut ? (
              <div className={styles.page__empty}>
                <ChartBarIcon size={48} weight="light" aria-hidden="true" />
                <h2>See how your posts do</h2>
                <p>Connect your wallet to see your views, likes and followers, and when to post.</p>
                <button type="button" className={styles.page__connect} onClick={() => openConnect()}>
                  <WalletIcon size={18} aria-hidden="true" />
                  Connect wallet
                </button>
              </div>
            ) : (
              <>
                {error && <FeedError message="Your insights did not load." onRetry={() => mutate()} isRetrying={isValidating} />}
                {isShortened && (
                  <p className={styles.page__notice}>
                    <SealCheckIcon size={18} weight="fill" aria-hidden="true" />
                    <span>
                      Longer periods come with Premium, so these are your last {periodName(answer.meta.days)}. <Link href="/premium">See Premium</Link>
                    </span>
                  </p>
                )}
                {answer ? <InsightsReport data={answer.data} period={periodName(answer.meta.days)} isStale={isHeldOver} /> : !error && <InsightsSkeleton />}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
