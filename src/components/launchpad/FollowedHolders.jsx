'use client'

import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import useSWR from 'swr'
import { useClientMounted } from '@/hooks/useClientMount'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { formatCount } from '@/lib/launchpad/format'
import Profile from './CoinProfile'
import styles from './FollowedHolders.module.scss'

export default function FollowedHolders({ token }) {
  const { address } = useEvmWallet()
  const mounted = useClientMounted()
  const { data } = useSWR(mounted && address ? `/api/v1/launchpad/${token}/social?viewer=${address}` : null, fetchData, { refreshInterval: 30000 })
  if (!data?.count) return null
  return <div className={styles.followed}>
    <span className={styles.followed__faces}>{data.sample.map((wallet) => <Profile key={wallet} address={wallet} variant="imageOnly" size={20} />)}</span>
    <span>{formatCount(data.count)} you follow hold this coin</span>
  </div>
}

