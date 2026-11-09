'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import SegmentedControl from '@/components/ui/SegmentedControl'
import CoinComments from './CoinComments'
import CoinUpdates from './CoinUpdates'
import styles from './CoinUpdates.module.scss'

export default function CoinCommunity({ launch }) {
  const router = useRouter()
  const params = useSearchParams()
  const tab = params.get('tab') === 'updates' ? 'updates' : 'comments'
  const select = (value) => {
    const query = new URLSearchParams(params)
    query.set('tab', value)
    router.replace(`?${query}#coin-community`, { scroll: false })
  }
  const tabs = [
    { value: 'comments', label: 'Comments', id: 'coin-tab-comments', panelId: 'coin-panel-comments' },
    { value: 'updates', label: 'Creator updates', id: 'coin-tab-updates', panelId: 'coin-panel-updates' },
  ]
  return (
    <section id="coin-community" className={styles.community} aria-label="Coin community">
      <SegmentedControl options={tabs} value={tab} onChange={select} label="Community views" as="tabs" fullWidth />
      <div className={styles.community__panel} role="tabpanel" id={`coin-panel-${tab}`} aria-labelledby={`coin-tab-${tab}`} tabIndex={0}>
        {tab === 'updates' ? <CoinUpdates key={launch.token} launch={launch} /> : <CoinComments token={launch.token} />}
      </div>
    </section>
  )
}
