'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { useLaunchpadSession } from '@/hooks/launchpad/useLaunchpadSession'
import { LaunchResults } from './LaunchGrid'
import styles from './FollowingLaunches.module.scss'

export default function FollowingLaunches({ chain, view }) {
  const { wallet, session, signingIn, signIn, request } = useLaunchpadSession()
  const [pagination, setPagination] = useState({ wallet: null, page: 1 })
  const page = pagination.wallet === wallet ? pagination.page : 1
  const setPage = (next) => setPagination({ wallet, page: next })
  const [error, setError] = useState('')
  const query = new URLSearchParams({ page: String(page), ...(chain ? { chain } : {}) })
  const { data, error: loadError, isLoading, mutate } = useSWR(session && wallet ? ['launchpad-following', wallet, session, chain, page] : null, () => request(`/api/v1/launchpad/following?${query}`), { refreshInterval: 30_000 })

  if (!session) {
    return (
      <div className={styles.following}>
        <p>Follow coins without buying. Your Following list is saved to your wallet account across devices.</p>
        <button type="button" className={styles.following__button} disabled={signingIn} onClick={async () => {
          setError('')
          try { await signIn() } catch (failure) { setError(failure.message) }
        }}>{signingIn ? 'Waiting for your wallet…' : wallet ? 'Sign in to see Following' : 'Connect your wallet'}</button>
        {error && <p role="alert">{error}</p>}
      </div>
    )
  }

  return (
    <div className={styles.following}>
      <LaunchResults data={data?.launches} error={loadError} isLoading={isLoading} view={view} following />
      {loadError && <button type="button" className={styles.following__button} onClick={() => mutate()}>Retry</button>}
      {(page > 1 || data?.hasMore) && (
        <nav className={styles.following__pages} aria-label="Following pages">
          <button type="button" className={styles.following__button} disabled={page === 1 || isLoading} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {new Intl.NumberFormat().format(page)}</span>
          <button type="button" className={styles.following__button} disabled={!data?.hasMore || isLoading} onClick={() => setPage(page + 1)}>Next</button>
        </nav>
      )}
    </div>
  )
}
