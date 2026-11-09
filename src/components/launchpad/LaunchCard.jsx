'use client'

import Link from 'next/link'
import clsx from 'clsx'
import { formatUnits, zeroAddress } from 'viem'
import PriceSparkline from '@/components/ui/PriceSparkline'
import Profile from '@/components/Profile'
import { LAUNCH_CHAINS, NETWORK_SHOWCASE } from '@/config/launchpadChains'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { graduationOf } from '@/lib/launchpad/graduation'
import CopyButton from '@/components/ui/CopyButton'
import { formatCount, formatTiny, shortAddress } from '@/lib/launchpad/format'
import { marketCapUsd, metricUsd, volumeUsd } from '@/lib/launchpad/metrics'
import { launchPair } from '@/lib/launchpad/pairs'
import { launchTotalSupply } from '@/lib/launchpad/protocol'
import styles from './LaunchCard.module.scss'

const signedPercent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' })

// Last traded price where there is one, the opening price where there is not
export const launchPriceWei = (launch) =>
  launch.lastPriceWei ? BigInt(launch.lastPriceWei) : (BigInt(launch.openingValueWei) * 10n ** 18n) / launchTotalSupply(launch)

const openingPriceWei = (launch) => (BigInt(launch.openingValueWei) * 10n ** 18n) / launchTotalSupply(launch)

/**
 * The list's weekly graph (lib/launchpad/launches.js sparklinesFor): the last price before the week,
 * or the opening price for a coin without one, then the hourly closes. `change` is null for a coin
 * nobody has traded, whose line is only its opening price.
 */
export function launchTrend(launch) {
  const spark = launch.sparkline
  const start = spark?.beforeWei ?? String(openingPriceWei(launch))
  const prices = [start, ...(spark?.closes ?? []).map((close) => close.priceWei)].map((wei) => Number(formatUnits(BigInt(wei), 18)))
  if (prices.length < 2) prices.push(prices[0])
  const traded = Boolean(spark?.beforeWei || spark?.closes?.length)
  const first = prices[0]
  const last = prices.at(-1)
  const change = traded && first > 0 ? last / first - 1 : null
  const direction = change == null || change === 0 ? 'flat' : change > 0 ? 'up' : 'down'
  return { points: prices.map((p) => ({ p })), change, direction }
}

const tokenUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumSignificantDigits: 4 })
/** A coin's price in dollars; a tiny one counts its zeros ($0.0₅1158), so it fits a tile. */
export const formatTokenUsd = (value) => {
  if (value == null || !Number.isFinite(value)) return 'Unavailable'
  const tiny = formatTiny(value)
  return tiny ? `$${tiny}` : tokenUsd.format(value)
}

/**
 * A coin's figures in USD: market cap (worldwide supply) and price at the last trade, or at the
 * opening price before the first, and its 24h volume. Null while the ETH price is unknown.
 */
export function useLaunchUsd(launch) {
  const { data: prices } = usePairPrices()
  const ethUsd = prices?.[zeroAddress]
  const priceWei = launchPriceWei(launch)
  return {
    cap: marketCapUsd({ ...launch, lastPriceWei: String(priceWei) }, ethUsd),
    price: ethUsd > 0 ? Number(formatUnits(priceWei, 18)) * ethUsd : null,
    volume: volumeUsd(launch, ethUsd),
  }
}

/** Only show chains where the coin has launched. */
export function LaunchChains({ chains, size = 18, className }) {
  const launchedChains = chains
    .filter((chain) => chain.status === 'launched')
    .map((chain) => ({
      ...chain,
      network: LAUNCH_CHAINS[chain.chainKey] || NETWORK_SHOWCASE.find((item) => item.key === chain.chainKey),
    }))
    .filter((chain) => chain.network)

  if (!launchedChains.length) return null

  return (
    <ul className={clsx(styles.chains, className)} aria-label="Chains">
      {launchedChains.map((chain) => (
        <li key={chain.chainId ?? chain.chainKey} className={styles.chains__chain}>
          <img src={chain.network.iconUrl} alt={chain.network.name} title={chain.network.name} width={size} height={size} />
        </li>
      ))}
    </ul>
  )
}

/** What a coin trades against on its launched chains: "ETH", or "ETH · NVDA". */
export function LaunchPairs({ launch, className }) {
  const symbols = [
    ...new Set(
      launch.chains
        .filter((chain) => chain.status === 'launched' && LAUNCH_CHAINS[chain.chainKey])
        .map((chain) => launchPair(launch, chain.chainKey)?.symbol)
        .filter(Boolean),
    ),
  ]
  if (!symbols.length) return null
  return <span className={clsx(styles.pairs, className)}>{symbols.join(' · ')}</span>
}

/** The art, or the ticker's first letters while there is none. */
export function LaunchArt({ launch, className }) {
  return (
    <span className={clsx(styles.art, className)} aria-hidden="true">
      {launch.imageUrl ? <img src={launch.imageUrl} alt="" loading="lazy" /> : <span>{launch.symbol.slice(0, 2)}</span>}
    </span>
  )
}

/** The week's graph, coloured by its direction; the signed change beside it says the same in text. */
export function LaunchSparkline({ launch, height = 72, className }) {
  const { points, change, direction } = launchTrend(launch)
  return (
    <PriceSparkline
      points={points}
      direction={direction}
      height={height}
      className={className}
      label={change == null ? 'No trades yet' : `Price over 7 days, ${signedPercent.format(change)}`}
      title="Price over the last 7 days"
    />
  )
}

export const formatChange = (change) => (change == null ? null : signedPercent.format(change))

/**
 * One coin in the grid: art and name with its creator and pair, the week's graph, and its market
 * cap with the week's change. A Graduated badge once its market cap reaches the milestone; the
 * directory has no live market reads, so the badge goes by the last recorded trade's price
 * (lib/launchpad/graduation.js).
 */
export default function LaunchCard({ launch }) {
  const { graduated } = graduationOf(launch.lastPriceWei)
  const { cap, price, volume } = useLaunchUsd(launch)
  const { direction, change } = launchTrend(launch)
  return (
    <article className={styles.card}>
      {/* The whole card opens the coin; the creator's face sits above it and opens their card */}
      <Link href={`/launchpad/${launch.token}`} className={styles.card__link} aria-label={`${launch.name} ($${launch.symbol})`} />
      <Profile creator={launch.creator} variant="imageOnly" size={36} imageCard fingerprint={false} className={styles.card__creator} />

      <header className={styles.card__head}>
        <LaunchArt launch={launch} className={styles.card__art} />
        <span className={styles.card__heading}>
          <span className={styles.card__title}>
            <strong>{launch.name}</strong>
            <span>{launch.symbol}</span>
            {graduated && <span className={styles.card__graduated}>Graduated</span>}
          </span>
          <span className={styles.card__meta}>
            <LaunchChains chains={launch.chains} size={16} />
            <LaunchPairs launch={launch} />
          </span>
          {/* The same address on every chain (CREATE3), so one copy serves them all */}
          <span className={styles.card__contract}>
            <code title={launch.token}>{shortAddress(launch.token, 4)}</code>
            <CopyButton value={launch.token} title="Copy contract address" copiedTitle="Address copied" size={13} className={styles.card__copy} />
          </span>
        </span>
      </header>

      <LaunchSparkline launch={launch} className={styles.card__graph} />

      <span className={styles.card__cap}>
        <span className={styles.card__capLabel}>
          Market cap
          {change != null && <span className={styles[`card__change--${direction}`]}>{formatChange(change)}</span>}
        </span>
        <strong>{metricUsd(cap)}</strong>
      </span>

      <dl className={styles.card__stats}>
        <div>
          <dt>Price</dt>
          <dd>{formatTokenUsd(price)}</dd>
        </div>
        <div>
          <dt>Vol 24h</dt>
          <dd>{metricUsd(volume)}</dd>
        </div>
        <div>
          <dt>Traders 24h</dt>
          <dd>{formatCount(launch.traders24h)}</dd>
        </div>
      </dl>
    </article>
  )
}
