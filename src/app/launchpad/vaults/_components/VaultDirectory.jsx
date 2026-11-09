'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { CoinsIcon, FireIcon } from '@phosphor-icons/react'
import EmptyState from '@/components/ui/EmptyState'
import InfoHint from '@/components/ui/InfoHint'
import Shimmer from '@/components/ui/Shimmer'
import { ALL_CHAINS, ChainSelect } from '@/app/launchpad/_components/LaunchDirectory'
import { useVaultCoins } from '@/hooks/launchpad/useVaultCoins'
import VaultCoinCard from './VaultCoinCard'
import styles from './VaultDirectory.module.scss'

const KINDS = [
  {
    key: 'buyback',
    label: 'Buyback',
    icon: FireIcon,
    empty: 'No coin has a buyback vault yet.',
    hint: "Coins whose buyback vault buys the coin on its Hup pool and burns it. Each run spends at most what the coin's locked curve absorbs within its price limit.",
  },
  {
    key: 'staking',
    label: 'Staking',
    icon: CoinsIcon,
    empty: 'No coin has a staking vault yet.',
    hint: 'Coins whose holders can stake to share the rewards that reach the vault, streamed over its reward period.',
  },
]

/**
 * Vault Directory
 * Every launchpad coin with a buyback or staking vault: the kind as tabs, the chain filter on the
 * right, a grid of coins. Coins whose creator locked their fees to a vault come first.
 */
export default function VaultDirectory({ initialKind = 'buyback' }) {
  const [kind, setKind] = useState(KINDS.some((item) => item.key === initialKind) ? initialKind : 'buyback')
  const [chain, setChain] = useState(ALL_CHAINS)
  const { data, error, isLoading } = useVaultCoins({ kind, chain: chain === ALL_CHAINS ? undefined : chain })
  const current = KINDS.find((item) => item.key === kind)

  return (
    <section className={styles.directory} aria-labelledby="vault-coins-title">
      <h2 id="vault-coins-title" className={styles.directory__title}>
        {current.label} vaults
        <InfoHint label={`${current.label.toLowerCase()} vaults`}>{current.hint}</InfoHint>
      </h2>

      <div className={styles.directory__toolbar}>
        <div className={styles.directory__kinds} role="tablist" aria-label="Vault kind">
          {KINDS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={kind === key}
              className={clsx(styles.directory__kind, kind === key && styles['directory__kind--active'])}
              onClick={() => setKind(key)}
            >
              <Icon size={16} weight={kind === key ? 'fill' : 'regular'} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <ChainSelect value={chain} onChange={setChain} />
      </div>

      {isLoading && !data ? (
        <div className={styles.directory__grid} aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Shimmer key={i} className={styles.directory__skeleton} />
          ))}
        </div>
      ) : error && !data ? (
        <EmptyState icon={current.icon}>Vaults could not be loaded. Please retry in a moment.</EmptyState>
      ) : !data?.length ? (
        <EmptyState icon={current.icon}>{chain === ALL_CHAINS ? current.empty : 'No vaults of this kind on this chain yet.'}</EmptyState>
      ) : (
        <div className={styles.directory__grid}>
          {data.map(({ launch, vaults }) => (
            <VaultCoinCard key={launch.token} launch={launch} vaults={vaults} kind={kind} />
          ))}
        </div>
      )}
    </section>
  )
}
