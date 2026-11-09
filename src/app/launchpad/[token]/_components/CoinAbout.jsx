'use client'

import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { CaretDownIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { formatUnits } from 'viem'
import CopyButton from '@/components/ui/CopyButton'
import InfoHint from '@/components/ui/InfoHint'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { formatBps, formatCount, formatEth, shortAddress } from '@/lib/launchpad/format'
import { useNow } from '@/hooks/launchpad/useNow'
import { launchTotalSupply, SUPPLY_LABEL } from '@/lib/launchpad/protocol'
import styles from './CoinAbout.module.scss'

const WINDOWS = [
  { key: '5m', label: '5M', seconds: 300, title: 'The last five minutes' },
  { key: '1h', label: '1H', seconds: 3600, title: 'The last hour' },
  { key: '4h', label: '4H', seconds: 14_400, title: 'The last four hours' },
  { key: '1d', label: '1D', seconds: 86_400, title: 'The last day' },
]

const percent = new Intl.NumberFormat('en', { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2 })
const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })

const plural = (count, word) => (count === 1 ? word : `${word}s`)

/** Left-hand share of a two-sided total, as a percentage, or null when nothing happened. */
const shareOf = (left, right) => {
  if (typeof left === 'bigint') {
    const total = left + right
    return total > 0n ? Number((left * 10_000n) / total) / 100 : null
  }
  const total = left + right
  return total > 0 ? (left / total) * 100 : null
}

const Split = ({ leftValue, leftLabel, rightValue, rightLabel, share }) => (
  <div className={styles.about__split}>
    <p className={styles.about__splitRow}>
      <span className={styles['about__figure--buy']}>
        <b>{leftValue}</b> {leftLabel}
      </span>
      <span className={styles['about__figure--sell']}>
        <b>{rightValue}</b> {rightLabel}
      </span>
    </p>
    <span className={styles.about__bar} data-empty={share === null ? '' : undefined} style={{ '--split': `${share ?? 50}%` }} aria-hidden="true">
      <span className={styles['about__bar--buy']} />
      <span className={styles['about__bar--sell']} />
    </span>
  </div>
)

/**
 * Coin About
 * The About card for one chain's market: how its price moved over four windows, which side
 * the chosen window belonged to, and the facts somebody deciding whether to buy asks for. Counted
 * here from the coin's trade history, since every chain is its own market.
 *
 * @param {Object} props
 * @param {Object} props.launch The launch row.
 * @param {Array} props.trades Chart trades, oldest first: { chainKey, trader, side, ethWei, priceWei, at }.
 * @param {string} props.chainKey The chain the page is showing.
 */
export default function CoinAbout({ launch, trades = [], chainKey }) {
  const [period, setPeriod] = useState('1d')
  const [detailed, setDetailed] = useState(false)
  const network = LAUNCH_CHAINS[chainKey]
  const totalSupply = launchTotalSupply(launch)
  const openingPrice = (BigInt(launch.openingValueWei) * 10n ** 18n) / totalSupply

  const now = useNow()
  const windows = useMemo(() => {
    const here = trades.filter((trade) => trade.chainKey === chainKey)
    const last = here.length ? BigInt(here[here.length - 1].priceWei) : openingPrice
    return Object.fromEntries(
      WINDOWS.map(({ key, seconds }) => {
        const since = now - seconds
        const before = here.filter((trade) => trade.at < since)
        const inside = here.filter((trade) => trade.at >= since)
        // The window opens at the last price before it, or the opening price if it reaches back past the first trade
        const open = before.length ? BigInt(before[before.length - 1].priceWei) : openingPrice
        const buys = inside.filter((trade) => trade.side === 'buy')
        const sells = inside.filter((trade) => trade.side === 'sell')
        const sum = (list) => list.reduce((total, trade) => total + BigInt(trade.ethWei), 0n)
        return [
          key,
          {
            move: open > 0n ? Number(((last - open) * 1_000_000n) / open) / 1_000_000 : null,
            buys: buys.length,
            sells: sells.length,
            bought: sum(buys),
            sold: sum(sells),
            buyers: new Set(buys.map((trade) => trade.trader)).size,
            sellers: new Set(sells.map((trade) => trade.trader)).size,
          },
        ]
      }),
    )
  }, [now, trades, chainKey, openingPrice])

  const stats = windows[period]
  const row = launch.chains.find((chain) => chain.chainKey === chainKey)

  return (
    <section className={styles.about}>
      <h2 className={styles.about__title}>
        About ${launch.symbol}
        {network && (
          <span className={styles.about__on}>
            <img src={network.iconUrl} alt="" width={14} height={14} />
            {network.shortName}
          </span>
        )}
      </h2>

      <div className={styles.about__windows} role="group" aria-label="Time window">
        {WINDOWS.map((option) => {
          const move = windows[option.key]?.move ?? null
          const active = option.key === period
          return (
            <button
              key={option.key}
              type="button"
              title={option.title}
              aria-pressed={active}
              className={clsx(styles.about__window, active && styles['about__window--active'])}
              onClick={() => setPeriod(option.key)}
            >
              <span className={styles.about__windowLabel}>{option.label}</span>
              <em className={clsx(styles.about__windowMove, move ? styles[move > 0 ? 'about__windowMove--up' : 'about__windowMove--down'] : null)}>
                {move === null ? '—' : percent.format(move)}
              </em>
            </button>
          )
        })}
      </div>

      <Split
        leftValue={formatCount(stats.buys)}
        leftLabel={plural(stats.buys, 'buy')}
        rightValue={formatCount(stats.sells)}
        rightLabel={plural(stats.sells, 'sell')}
        share={shareOf(stats.buys, stats.sells)}
      />
      <Split leftValue={formatEth(stats.bought)} leftLabel="bought" rightValue={formatEth(stats.sold)} rightLabel="sold" share={shareOf(stats.bought, stats.sold)} />
      <Split
        leftValue={formatCount(stats.buyers)}
        leftLabel={plural(stats.buyers, 'buyer')}
        rightValue={formatCount(stats.sellers)}
        rightLabel={plural(stats.sellers, 'seller')}
        share={shareOf(stats.buyers, stats.sellers)}
      />

      <div className={styles.about__links}>
        <a className={styles.about__search} href={`https://x.com/search?q=${encodeURIComponent(launch.token)}`} target="_blank" rel="noopener noreferrer nofollow">
          <MagnifyingGlassIcon size={13} weight="bold" aria-hidden="true" />
          Search on X
        </a>
      </div>

      <button type="button" className={styles.about__toggle} aria-expanded={detailed} onClick={() => setDetailed((open) => !open)}>
        {detailed ? 'View less' : 'View more'}
        <CaretDownIcon size={13} weight="bold" aria-hidden="true" />
      </button>

      {detailed && (
        <dl className={styles.about__facts}>
          <div>
            <dt>Launchpad</dt>
            <dd>Hup</dd>
          </div>
          <div>
            <dt>
              Supply
              <InfoHint label="supply">
                {SUPPLY_LABEL} in use across every chain. Each chain minted its share onto its market at launch; CCIP burns on one chain and mints the same
                amount on another.
              </InfoHint>
            </dt>
            <dd>
              {formatCount(Number(formatUnits(totalSupply, 18)))}
            </dd>
          </div>
          {row && (
            <div>
              <dt>Market share here</dt>
              <dd>{formatBps(row.shareBps)}</dd>
            </div>
          )}
          <div>
            <dt>Created</dt>
            <dd>{day.format(new Date(launch.createdAt))}</dd>
          </div>
          <div>
            <dt>Creator</dt>
            <dd>{shortAddress(launch.creator)}</dd>
          </div>
          <div>
            <dt>Contract</dt>
            <dd className={styles.about__contract}>
              {network ? (
                <a href={`${network.explorer}/token/${launch.token}`} target="_blank" rel="noopener noreferrer" title={launch.token}>
                  {shortAddress(launch.token)}
                </a>
              ) : (
                shortAddress(launch.token)
              )}
              <CopyButton value={launch.token} title="Copy address" />
            </dd>
          </div>
        </dl>
      )}
    </section>
  )
}
