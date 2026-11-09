'use client'

import Link from 'next/link'
import clsx from 'clsx'
import { LockSimpleIcon } from '@phosphor-icons/react'
import Profile from '@/components/Profile'
import { LaunchArt, LaunchChains, formatTokenUsd, useLaunchUsd } from '@/components/launchpad/LaunchCard'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { formatAmount, formatPair } from '@/lib/launchpad/format'
import { metricUsd } from '@/lib/launchpad/metrics'
import { launchPair } from '@/lib/launchpad/pairs'
import styles from './VaultCoinCard.module.scss'

const sum = (vaults, field) => vaults.reduce((total, vault) => total + BigInt(vault[field] ?? 0), 0n)

/** Where the coin's creator fees go: locked to one of these vaults beats merely pointed at one. */
function FeeBadge({ vaults }) {
  if (vaults.some((vault) => vault.feesLocked)) {
    return (
      <span className={clsx(styles.badge, styles['badge--locked'])} title="The creator locked their trading fees to this vault for good">
        <LockSimpleIcon size={11} weight="bold" aria-hidden="true" />
        Fees locked
      </span>
    )
  }
  if (vaults.some((vault) => vault.receivesFees)) {
    return (
      <span className={styles.badge} title="The creator currently sends their trading fees here">
        Gets creator fees
      </span>
    )
  }
  return null
}

/** One chain's vault in a line: the chain, then what the vault holds or has done there. */
function ChainLine({ launch, vault, kind }) {
  const network = LAUNCH_CHAINS[vault.chainKey]
  const pair = launchPair(launch, vault.chainKey)
  const text =
    kind === 'buyback'
      ? `${formatPair(vault.toSpend ?? 0, pair)} ready · ${formatAmount(vault.burned ?? 0)} burned`
      : `${formatAmount(vault.totalStaked ?? 0)} staked · ${formatPair(vault.pairRewards ?? 0, pair)} + ${formatAmount(vault.coinRewards ?? 0)} ${launch.symbol} rewards`
  return (
    <li className={styles.card__chain}>
      <img src={network.iconUrl} alt="" width={16} height={16} />
      <span className={styles.card__chainName}>{network.shortName}</span>
      <span className={styles.card__chainText}>{text}</span>
      {vault.feesLocked && <LockSimpleIcon size={12} weight="bold" className={styles.card__chainLock} aria-label="Fees locked here" />}
    </li>
  )
}

/**
 * One coin in the vaults directory: the coin and its creator, where its creator fees go, its
 * headline vault figure across chains, then each chain's vault. The card opens the coin's vaults.
 */
export default function VaultCoinCard({ launch, vaults, kind }) {
  const { cap, price } = useLaunchUsd(launch)
  const headline = kind === 'buyback' ? sum(vaults, 'burned') : sum(vaults, 'totalStaked')

  return (
    <article className={styles.card}>
      <Link
        href={`/launchpad/${launch.token}#coin-vaults`}
        className={styles.card__link}
        aria-label={`${launch.name} ($${launch.symbol}) vaults`}
      />
      <Profile creator={launch.creator} variant="imageOnly" size={36} imageCard fingerprint={false} className={styles.card__creator} />

      <header className={styles.card__head}>
        <LaunchArt launch={launch} className={styles.card__art} />
        <span className={styles.card__heading}>
          <span className={styles.card__title}>
            <strong>{launch.name}</strong>
            <span>{launch.symbol}</span>
          </span>
          <span className={styles.card__meta}>
            <LaunchChains chains={vaults.map((vault) => ({ chainKey: vault.chainKey, status: 'launched' }))} size={16} />
            <FeeBadge vaults={vaults} />
          </span>
        </span>
      </header>

      <span className={styles.card__figure}>
        <span className={styles.card__figureLabel}>{kind === 'buyback' ? 'Burned by buybacks' : 'Staked'}</span>
        <strong>
          {formatAmount(headline)} {launch.symbol}
        </strong>
      </span>

      <ul className={styles.card__chains} aria-label={`${kind === 'buyback' ? 'Buyback' : 'Staking'} vaults by chain`}>
        {vaults.map((vault) => (
          <ChainLine key={vault.address} launch={launch} vault={vault} kind={kind} />
        ))}
      </ul>

      <dl className={styles.card__stats}>
        <div>
          <dt>Market cap</dt>
          <dd>{metricUsd(cap)}</dd>
        </div>
        <div>
          <dt>Price</dt>
          <dd>{formatTokenUsd(price)}</dd>
        </div>
      </dl>
    </article>
  )
}
