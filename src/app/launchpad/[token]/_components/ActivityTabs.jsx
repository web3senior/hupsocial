'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { formatUnits, zeroAddress } from 'viem'
import { ArrowUpRightIcon } from '@phosphor-icons/react'
import CopyButton from '@/components/ui/CopyButton'
import Profile from '@/components/launchpad/CoinProfile'
import { Identicon } from '@/components/ui/UniversalIdentity/Identicon'
import EmptyState from '@/components/ui/EmptyState'
import { formatTokenUsd } from '@/components/launchpad/LaunchCard'
import InfoHint from '@/components/ui/InfoHint'
import OptionPicker from '@/components/ui/OptionPicker'
import Pagination from '@/components/ui/Pagination'
import { useHolders } from '@/hooks/launchpad/useLaunches'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { formatAmount, formatBps, formatCount, formatEth, formatPair, formatPairPrice, shortAddress, timeAgo } from '@/lib/launchpad/format'
import { metricUsd } from '@/lib/launchpad/metrics'
import { atMarketRate, launchOpeningValue, launchPair } from '@/lib/launchpad/pairs'
import { chainsOf, launchTotalSupply, poolId, tokenIsCurrency0 } from '@/lib/launchpad/protocol'
import { entryMarketCap, positionValue, profitOf } from '@/lib/launchpad/position'
import styles from './ActivityTabs.module.scss'

const TABS = [
  { key: 'trades', label: 'Activity' },
  { key: 'holders', label: 'Holders' },
  { key: 'traders', label: 'Top traders' },
  { key: 'pools', label: 'Pools' },
  { key: 'token', label: 'Tokenomics' },
]

// The activity filters, as the dropdowns show them
const SIDE_FILTERS = [
  { value: 'all', label: 'All trades' },
  { value: 'buy', label: 'Buys' },
  { value: 'sell', label: 'Sells' },
]
const SIZE_FILTERS = [
  { value: 0, label: 'Any size' },
  { value: 10, label: 'Over $10' },
  { value: 100, label: 'Over $100' },
  { value: 1000, label: 'Over $1K' },
]
const TIME_FILTERS = [
  { value: 0, label: 'Any time' },
  { value: 3600, label: 'Past hour' },
  { value: 86_400, label: 'Past day' },
  { value: 604_800, label: 'Past week' },
]

const clock = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' })
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
// Today's trades by the clock, older ones by the date
const tradeTime = (value) => {
  const date = new Date(value)
  return date.toDateString() === new Date().toDateString() ? clock.format(date) : shortDate.format(date)
}
const tinyUsd = (value) => (value > 0 && value < 0.01 ? '<$0.01' : metricUsd(value))

const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })

const E18 = 10n ** 18n

// Rows per page in the activity, holders and top traders tables
const PAGE_SIZE = 15

/**
 * One page of a list held in full: the current page (kept in range when the list shrinks, as a
 * filter can make it), how many pages, the rows on it and the rank of its first row.
 */
function usePage(count) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE))
  const current = Math.min(page, pages)
  const start = (current - 1) * PAGE_SIZE
  return { page: current, pages, setPage, start, end: start + PAGE_SIZE }
}
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const absWei = (wei) => (wei < 0n ? -wei : wei)

/**
 * Money as the holders and traders tables state it: dollars to the cent at today's ETH price, or
 * ETH until that price loads. `signed` puts the sign in front; `compact` is for a small line.
 */
function useMoney() {
  const { data: prices } = usePairPrices()
  const ethUsd = prices?.[zeroAddress]
  const priced = ethUsd > 0
  const usd = (wei) => Number(formatUnits(absWei(BigInt(wei)), 18)) * ethUsd
  const money = (wei) => {
    if (!priced) return formatEth(absWei(BigInt(wei)))
    const value = usd(wei)
    return value > 0 && value < 0.01 ? '<$0.01' : dollars.format(value)
  }
  const signed = (wei) => `${BigInt(wei) < 0n ? '−' : '+'}${money(wei)}`
  const compact = (wei) => (priced ? metricUsd(usd(wei)) : formatEth(absWei(BigInt(wei))))
  return { priced, money, signed, compact }
}

/** A share of the worldwide supply, to one decimal. */
const shareOf = (amount, total) => {
  const share = Number((BigInt(amount) * 1_000_000n) / total) / 10_000
  if (share === 0) return '0%'
  return share < 0.1 ? '<0.1%' : `${share.toFixed(1)}%`
}

/**
 * A wallet with its tags: its fingerprint, small, then its name (or short address), the coin's
 * creator tag and the chains it holds on. The fingerprint, not a profile picture, so lookalike
 * names are told apart at a glance.
 */
function Wallet({ address, creator, balances, children }) {
  return (
    <span className={styles.wallet}>
      <span className={styles.wallet__line}>
        <Identicon address={address} size={16} className={styles.fingerprint} />
        <Profile address={address} size={0} className={styles.wallet__name} />
        {creator && <span className={styles.badge}>Creator</span>}
        {balances && (
          <span className={styles.chainIcons}>
            {Object.entries(balances)
              .filter(([, balance]) => BigInt(balance) > 0n)
              .map(([key, balance]) => (
                <img
                  key={key}
                  src={LAUNCH_CHAINS[key].iconUrl}
                  alt={LAUNCH_CHAINS[key].name}
                  title={`${formatAmount(balance)} on ${LAUNCH_CHAINS[key].name}`}
                  width={14}
                  height={14}
                />
              ))}
          </span>
        )}
      </span>
      {children}
    </span>
  )
}

const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

/** An address with its copy button, linked to one chain's explorer when there is one. */
function Address({ value, explorer, kind = 'address' }) {
  if (!value) return '—'
  return (
    <span className={styles.address}>
      {explorer ? (
        <a href={`${explorer}/${kind}/${value}`} target="_blank" rel="noopener noreferrer" title={value}>
          {shortAddress(value)}
        </a>
      ) : (
        <code title={value}>{shortAddress(value)}</code>
      )}
      <CopyButton value={value} title="Copy address" />
    </span>
  )
}

function TradesTable({ launch, trades, supplyTokens }) {
  const { data: prices } = usePairPrices()
  const ethUsd = prices?.[zeroAddress]
  // Dollars at today's ETH price, the ETH amount beneath; ETH alone until that price loads
  const usd = (wei) => Number(formatUnits(BigInt(wei), 18)) * ethUsd
  // What a trade paid or received, in the asset its chain trades the coin against
  const paid = (trade) => (trade.quoteAmount ? formatPair(trade.quoteAmount, launchPair(launch, trade.chainKey)) : formatEth(trade.ethWei))
  const { page, pages, setPage, start, end } = usePage(trades.length)
  if (!trades.length) return <EmptyState size="sm">No trades match.</EmptyState>
  return (
    <>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Trade</th>
              <th scope="col" className={styles.num} title={ethUsd > 0 ? 'In dollars at today’s ETH price' : undefined}>
                Value
              </th>
              <th scope="col" className={styles.num}>
                {launch.symbol}
              </th>
              <th scope="col" className={styles.num}>
                Price
              </th>
              <th scope="col">Trader</th>
              <th scope="col" className={styles.end}>
                <span className={styles.hidden}>Chain and transaction</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {trades.slice(start, end).map((trade) => {
              const network = LAUNCH_CHAINS[trade.chainKey]
              const sell = trade.side === 'sell'
              const price = BigInt(trade.priceWei)
              return (
                <tr key={`${trade.txHash}-${trade.tradedAt}`}>
                  <td className={styles.muted} title={day.format(new Date(trade.tradedAt))}>
                    {tradeTime(trade.tradedAt)}
                  </td>
                  <td className={clsx(sell ? styles.sell : styles.buy)}>{sell ? 'Sell' : 'Buy'}</td>
                  <td className={clsx(styles.num, styles.tradeTotal)}>
                    {/* Every row reads the same way: dollars on top, and beneath them what was really
                        paid, in the chain's own pair (BNB, MON, a stock's shares) or in ETH. A pair
                        trade's ETH figure is only a conversion, so it is not shown as the payment. */}
                    {ethUsd > 0 ? (
                      <span className={styles.stack}>
                        {tinyUsd(usd(trade.ethWei))}
                        <small>{paid(trade)}</small>
                      </span>
                    ) : (
                      paid(trade)
                    )}
                  </td>
                  <td className={styles.num}>{formatAmount(trade.tokenWei)}</td>
                  <td className={styles.num} title={ethUsd > 0 ? `${formatTokenUsd(usd(price))} per ${launch.symbol}` : formatEth(price)}>
                    {ethUsd > 0 ? `${metricUsd(usd(price * supplyTokens))} FDV` : `${formatEth(price * supplyTokens)} FDV`}
                  </td>
                  <td>
                    <Profile address={trade.trader} size={20} className={styles.trader} />
                  </td>
                  <td className={styles.end}>
                    {network && (
                      <span className={styles.chainTx}>
                        <img src={network.iconUrl} alt={network.shortName} title={network.shortName} width={14} height={14} />
                        <a
                          href={`${network.explorer}/tx/${trade.txHash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open transaction on ${network.shortName}`}
                          className={styles.tx}
                        >
                          <ArrowUpRightIcon size={13} aria-hidden="true" />
                        </a>
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pages={pages} onChange={setPage} label="Trade pages" />
    </>
  )
}

/**
 * Everyone who traded, ranked by realized profit: what they bought and sold (dollars, with coins and
 * trade counts beneath), realized profit at their average cost with the open position's unrealized
 * profit beneath, and what they hold now. Read from every recorded trade (the chart's list), so a
 * trader is counted in full. Holdings come from the holder list where the wallet is in it, and are
 * estimated from net trades per chain where it is not.
 */
function TopTradersTable({ launch, markets, trades, holders }) {
  const { priced, money, signed, compact } = useMoney()
  const rows = useMemo(() => {
    const held = new Map((holders?.holders ?? []).map((holder) => [holder.holder.toLowerCase(), holder]))
    const byTrader = new Map()
    for (const trade of trades) {
      if (!trade.trader) continue
      const key = trade.trader.toLowerCase()
      const row = byTrader.get(key) ?? {
        trader: trade.trader,
        buys: 0,
        sells: 0,
        bought: 0n,
        sold: 0n,
        coinsBought: 0n,
        coinsSold: 0n,
        net: {},
      }
      const coins = BigInt(trade.tokenWei ?? 0)
      const chain = trade.chainKey
      if (trade.side === 'buy') {
        row.buys += 1
        row.bought += BigInt(trade.ethWei)
        row.coinsBought += coins
        if (chain) row.net[chain] = (row.net[chain] ?? 0n) + coins
      } else {
        row.sells += 1
        row.sold += BigInt(trade.ethWei)
        row.coinsSold += coins
        if (chain) row.net[chain] = (row.net[chain] ?? 0n) - coins
      }
      byTrader.set(key, row)
    }
    const supply = launchTotalSupply(launch)
    return [...byTrader.values()]
      .map((row) => {
        const holder = held.get(row.trader.toLowerCase())
        const balances = holder
          ? holder.balances
          : Object.fromEntries(Object.entries(row.net).map(([key, coins]) => [key, coins > 0n ? coins : 0n]))
        const holding = Object.values(balances).reduce((sum, coins) => sum + BigInt(coins), 0n)
        // Average cost: coins sold beyond those bought here came in by transfer, with no cost behind them
        const average = row.coinsBought > 0n ? (row.bought * E18) / row.coinsBought : 0n
        const soldWithBasis = row.coinsSold < row.coinsBought ? row.coinsSold : row.coinsBought
        const openBasis = row.coinsBought > row.coinsSold ? row.coinsBought - row.coinsSold : 0n
        const heldWithBasis = holding < openBasis ? holding : openBasis
        const value = positionValue(balances, markets)
        return {
          ...row,
          holding,
          estimated: !holder,
          value,
          realized: row.sold - (soldWithBasis * average) / E18,
          unrealized: value - (heldWithBasis * average) / E18,
          entryCap: entryMarketCap(row, supply),
        }
      })
      .sort((a, b) => (a.realized === b.realized ? 0 : a.realized > b.realized ? -1 : 1))
  }, [trades, holders, markets, launch])
  const { page, pages, setPage, start, end } = usePage(rows.length)

  if (!rows.length) return <EmptyState size="sm">No trades yet.</EmptyState>
  const creator = launch.creator.toLowerCase()
  const inDollars = priced ? 'In dollars at today’s ETH price' : undefined
  return (
    <>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col" className={styles.rank}>
                #
              </th>
              <th scope="col">Wallet</th>
              <th scope="col" className={styles.num} title={inDollars}>
                Bought
              </th>
              <th scope="col" className={styles.num} title={inDollars}>
                Sold
              </th>
              <th
                scope="col"
                className={styles.num}
                title="Sells less the average cost of the coins sold; the open position's gain beneath"
              >
                Realized ↓
              </th>
              <th scope="col" className={styles.num}>
                Holding
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, end).map((row, i) => (
              <tr key={row.trader}>
                <td className={styles.rank}>{start + i + 1}</td>
                <td>
                  <Wallet address={row.trader} creator={row.trader.toLowerCase() === creator}>
                    {row.entryCap != null && <small>{compact(row.entryCap)} avg FDV</small>}
                  </Wallet>
                </td>
                <td className={styles.num}>
                  <span className={styles.stack}>
                    <span className={styles.figure}>{money(row.bought)}</span>
                    <small>
                      {formatAmount(row.coinsBought)} · {formatCount(row.buys)} {row.buys === 1 ? 'buy' : 'buys'}
                    </small>
                  </span>
                </td>
                <td className={styles.num}>
                  <span className={styles.stack}>
                    <span className={styles.figure}>{money(row.sold)}</span>
                    <small>
                      {formatAmount(row.coinsSold)} · {formatCount(row.sells)} {row.sells === 1 ? 'sell' : 'sells'}
                    </small>
                  </span>
                </td>
                <td className={styles.num}>
                  <span className={styles.stack}>
                    <span className={clsx(styles.figure, row.realized >= 0n ? styles.up : styles.sell)}>{signed(row.realized)}</span>
                    {row.holding > 0n && <small>Unrealized: {signed(row.unrealized)}</small>}
                  </span>
                </td>
                <td className={styles.num}>
                  <span
                    className={styles.stack}
                    title={row.estimated ? 'Estimated from this wallet’s trades: it is outside the top holders read here' : undefined}
                  >
                    <span className={styles.figure}>{formatAmount(row.holding)}</span>
                    <small>{money(row.value)}</small>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pages={pages} onChange={setPage} label="Trader pages" />
    </>
  )
}

const tickAt = (price) => Math.floor(Math.log(price) / Math.log(1.0001))

/**
 * The pair on the pool's side (ETH or a stock), in its base units, from the pool's own state. The
 * launch position is one range beside the opening price on the token's side (HupLaunchpad._curveRange)
 * and buys push the price into it. With the pair as currency0 the range ends at the tick below the
 * opening one and holds L·(1/√P − 1/√Pupper); with the token first it starts at the tick above and
 * holds L·(√P − √Plower). Floats are fine: this is a display figure.
 */
export function poolPairAmount(launch, chainKey, market) {
  const supply = Number(launchTotalSupply(launch))
  const opening = Number(launchOpeningValue(launch, chainKey))
  const sqrtNow = Number(market.sqrtPriceX96) / 2 ** 96
  const liquidity = Number(market.liquidity)
  if (!(sqrtNow > 0)) return 0n
  if (!tokenIsCurrency0(launch.token, market.pair.address)) {
    // Raw price is tokens per pair unit
    const sqrtUpper = 1.0001 ** ((Math.floor(tickAt(supply / opening) / 200) * 200) / 2)
    if (sqrtNow >= sqrtUpper) return 0n
    return BigInt(Math.max(0, Math.round(liquidity * (1 / sqrtNow - 1 / sqrtUpper))))
  }
  // Raw price is pair units per token
  const sqrtLower = 1.0001 ** ((Math.floor(tickAt(opening / supply) / 200) * 200 + 200) / 2)
  if (sqrtNow <= sqrtLower) return 0n
  return BigInt(Math.max(0, Math.round(liquidity * (sqrtNow - sqrtLower))))
}

function ChainName({ network }) {
  return (
    <span className={styles.chainName} style={{ '--chain-color': network.primaryColor }}>
      <img src={network.iconUrl} alt="" width={16} height={16} />
      {network.name}
    </span>
  )
}

function PoolsTable({ launch, markets }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Chain</th>
            <th scope="col">Venue</th>
            <th scope="col" className={styles.num}>
              Price
            </th>
            <th scope="col" className={styles.num}>
              Liquidity
            </th>
            <th scope="col" className={styles.num}>
              {launch.symbol} in pool
            </th>
            <th scope="col" className={styles.num}>
              Chain supply
            </th>
            <th scope="col" className={styles.end}>
              State
            </th>
          </tr>
        </thead>
        <tbody>
          {chainsOf(launch.params).map((key) => {
            const network = LAUNCH_CHAINS[key]
            const market = markets?.[key]
            const live = Boolean(market?.launched)
            const id = poolId(launch.token, market?.pair?.address, launch.factory)
            // Both sides in ETH, a stock side at this market's own rate; unknown until its price loads
            const pairSide = live ? atMarketRate(poolPairAmount(launch, key, market), market) : null
            const tokenValue = live && market.price != null ? (market.poolTokens * market.price) / 10n ** 18n : null
            const priced = pairSide != null && tokenValue != null
            return (
              <tr key={key}>
                <td>
                  <ChainName network={network} />
                </td>
                <td>
                  <span className={styles.address}>
                    <span title={id}>uniswap-v4{market?.pair ? ` · ${market.pair.symbol}` : ''}</span>
                    <CopyButton value={id} title="Copy pool id" />
                  </span>
                </td>
                <td className={styles.num}>{live ? formatPairPrice(market.pairPrice, market.pair) : '—'}</td>
                <td className={styles.num}>{priced ? formatEth(pairSide + tokenValue) : '—'}</td>
                <td className={styles.num}>
                  {live ? (
                    <span className={styles.stack}>
                      {formatAmount(market.poolTokens)}
                      {tokenValue != null && <small>{formatEth(tokenValue)}</small>}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={styles.num}>{live ? formatAmount(market.inUse) : '—'}</td>
                <td className={clsx(styles.end, !live && styles.muted)}>
                  {!market ? '…' : market.error ? 'unreadable' : live ? 'live' : 'waiting'}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/**
 * The holders: a summary strip (how many, how much the top ten and the creator hold), then each
 * wallet ranked by size with its share, coins, value in dollars (ETH beneath) and profit in dollars
 * (ETH and return beneath). The pools' coins lead, unranked, as Liquidity.
 */
function HoldersTable({ launch, markets }) {
  const { priced, money, signed } = useMoney()
  const pooled = chainsOf(launch.params)
    .filter((key) => markets?.[key]?.launched)
    .reduce((sum, key) => sum + BigInt(markets[key].poolTokens ?? 0), 0n)
  // The Liquidity row takes one of page 1's rows, so every page is PAGE_SIZE rows tall and the table
  // never jumps between pages: page 1 holds the pools and 14 wallets, the rest 15 wallets each
  const lead = pooled > 0n ? 1 : 0
  // Paged on the server: the ranking can run to thousands of wallets
  const [page, setPage] = useState(1)
  const offset = page === 1 ? 0 : (page - 1) * PAGE_SIZE - lead
  const { data } = useHolders(launch.token, { limit: page === 1 ? PAGE_SIZE - lead : PAGE_SIZE, offset })
  if (!data) return <EmptyState size="sm">Reading holders…</EmptyState>
  if (!data.count) return <EmptyState size="sm">Nobody holds this yet.</EmptyState>
  const pages = Math.max(1, Math.ceil((data.count + lead) / PAGE_SIZE))
  const start = data.offset ?? offset
  const total = launchTotalSupply(launch)
  const creator = launch.creator.toLowerCase()
  const topTen = BigInt(data.topTenBalance ?? 0)
  const inDollars = priced ? 'In dollars at today’s ETH price, with ETH beneath' : undefined

  return (
    <>
      <ul className={styles.summary} aria-label="Holder summary">
        <li>
          {formatCount(data.count)} {data.count === 1 ? 'holder' : 'holders'}
        </li>
        <li>Top 10 hold {shareOf(topTen, total)}</li>
        <li>Creator holds {shareOf(data.creatorBalance ?? 0, total)}</li>
      </ul>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col" className={styles.rank}>
                #
              </th>
              <th scope="col">Wallet</th>
              <th scope="col" className={styles.num}>
                % supply
              </th>
              <th scope="col" className={styles.num}>
                Tokens
              </th>
              <th scope="col" className={styles.num} title={inDollars}>
                Value
              </th>
              <th scope="col" className={styles.num} title={inDollars}>
                Profit
              </th>
            </tr>
          </thead>
          <tbody>
            {start === 0 && pooled > 0n && (
              <tr className={styles.liquidity}>
                <td className={styles.rank}>1</td>
                <td>
                  {/* Same structure as a holder's row so the table keeps its height from page to page */}
                  <span className={styles.wallet}>
                    <span className={styles.wallet__line}>
                      <span className={styles.wallet__name}>Uniswap v4 pools</span>
                      <span className={styles.badge}>Liquidity</span>
                    </span>
                  </span>
                </td>
                <td className={styles.num}>
                  <span className={styles.figure}>{shareOf(pooled, total)}</span>
                </td>
                <td className={styles.num}>{formatAmount(pooled)}</td>
                <td className={styles.num}>
                  <span className={styles.stack}>
                    <span className={styles.figure}>–</span>
                    {priced && <small>–</small>}
                  </span>
                </td>
                <td className={styles.num}>
                  <span className={styles.stack}>
                    <span className={styles.figure}>–</span>
                    {priced && <small>–</small>}
                  </span>
                </td>
              </tr>
            )}
            {data.holders.map((holder, i) => {
              // Each chain's coins at that chain's own price: every chain is its own market
              const value = positionValue(holder.balances, markets)
              // No trades here means no basis to measure against, not a profit of zero
              const result = profitOf(value, BigInt(holder.ethIn), BigInt(holder.ethOut))
              const profit = result?.profit ?? null
              return (
                <tr key={holder.holder}>
                  {/* Counted after the pools' row, which is #1 */}
                  <td className={styles.rank}>{start + i + 1 + lead}</td>
                  <td>
                    <Wallet address={holder.holder} creator={holder.holder.toLowerCase() === creator} balances={holder.balances} />
                  </td>
                  <td className={styles.num}>
                    <span className={styles.figure}>{shareOf(holder.total, total)}</span>
                  </td>
                  <td className={styles.num}>{formatAmount(holder.total)}</td>
                  <td className={styles.num}>
                    <span className={styles.stack}>
                      <span className={styles.figure}>{money(value)}</span>
                      {priced && <small>{formatEth(value)}</small>}
                    </span>
                  </td>
                  <td className={styles.num}>
                    {profit == null ? (
                      <span className={styles.muted} title="No trades recorded here to measure a cost basis against">
                        –
                      </span>
                    ) : (
                      <span className={styles.stack}>
                        <span className={clsx(styles.figure, profit >= 0n ? styles.up : styles.sell)}>{signed(profit)}</span>
                        {(priced || result.roi != null) && (
                          <small>
                            {[
                              priced && `${profit < 0n ? '−' : '+'}${formatEth(absWei(profit))}`,
                              result.roi != null && percent.format(result.roi),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pages={pages} onChange={setPage} label="Holder pages" />
    </>
  )
}

function TokenFacts({ launch, supplyTokens }) {
  // Explorer links go to the first chain; the addresses are the same on every EVM chain
  const explorer = LAUNCH_CHAINS[launch.chains[0]?.chainKey]?.explorer
  const facts = [
    ['Contract', <Address key="token" value={launch.token} explorer={explorer} kind="token" />],
    ['Name', `${launch.name} ($${launch.symbol})`],
    ['Supply', `${formatCount(Number(supplyTokens))} in use across every chain`],
    ['Creator', <Profile key="creator" address={launch.creator} size={20} />],
    ['Created', day.format(new Date(launch.createdAt))],
    ['Factory', <Address key="factory" value={launch.factory} explorer={explorer} />],
    ['CCIP pool', <Address key="pool" value={launch.ccipPool} explorer={explorer} />],
    [
      'Market share',
      launch.chains
        .map((chain) => `${LAUNCH_CHAINS[chain.chainKey]?.shortName ?? chain.chainKey} ${formatBps(chain.shareBps)}`)
        .join(' · '),
    ],
  ]
  return (
    <dl className={styles.facts}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Activity Tabs
 * Under the chart: the latest trades across every chain, who holds the coin (replayed from its
 * Transfer events, lib/holders.js), each chain's pool, and the token's own contracts.
 */
export default function ActivityTabs({ launch, markets, chartTrades = [] }) {
  const [tab, setTab] = useState('trades')
  const [side, setSide] = useState('all')
  const [size, setSize] = useState(0)
  const [within, setWithin] = useState(0)
  const { data: pairPrices } = usePairPrices()
  const sectionRef = useRef(null)
  // A #tokenomics link opens the Tokenomics tab and brings it into view
  useEffect(() => {
    const follow = () => {
      if (window.location.hash !== '#tokenomics') return
      setTab('token')
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    follow()
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])
  const allTrades = launch.trades ?? []
  const ethUsd = pairPrices?.[zeroAddress]
  const nowMs = Date.now()
  const trades = allTrades.filter(
    (trade) =>
      (side === 'all' || trade.side === side) &&
      (!size || !(ethUsd > 0) || Number(formatUnits(BigInt(trade.ethWei), 18)) * ethUsd >= size) &&
      (!within || nowMs - new Date(trade.tradedAt).getTime() <= within * 1000)
  )
  const supplyTokens = launchTotalSupply(launch) / 10n ** 18n
  // Fetched from the start, not on opening the tab: the count sits in the tab, and each poll keeps
  // the server's replay caught up
  const { data: holders } = useHolders(launch.token)
  const coinChains = chainsOf(launch.params)
  const live = coinChains.filter((key) => markets?.[key]?.launched).length

  return (
    <section ref={sectionRef} id="tokenomics" className={styles.activity}>
      <header className={styles.activity__head}>
        <div className={styles.activity__tabs} role="tablist" aria-label="Coin activity">
          {TABS.map(({ key, label }) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
              {key === 'holders' && holders ? `${formatCount(holders.count)} ${holders.count === 1 ? 'holder' : 'holders'}` : label}
            </button>
          ))}
        </div>
        {tab === 'trades' && (
          <div className={styles.activity__filters}>
            <OptionPicker
              value={side}
              onChange={setSide}
              options={SIDE_FILTERS}
              ariaLabel="Trade side"
              triggerClassName={styles.activity__filter}
              panelClassName={styles.activity__menu}
            />
            <OptionPicker
              value={size}
              onChange={setSize}
              options={SIZE_FILTERS}
              ariaLabel="Trade size"
              triggerClassName={styles.activity__filter}
              panelClassName={styles.activity__menu}
            />
            <OptionPicker
              value={within}
              onChange={setWithin}
              options={TIME_FILTERS}
              ariaLabel="Trade time"
              triggerClassName={styles.activity__filter}
              panelClassName={styles.activity__menu}
            />
            <p className={styles.activity__count}>
              {formatCount(launch.tradeCount)} {launch.tradeCount === 1 ? 'trade' : 'trades'} since launch · all chains
              {launch.tradeCount > allTrades.length && (
                <InfoHint label="trades shown">The latest {allTrades.length} are listed here; the chart above draws every one.</InfoHint>
              )}
            </p>
          </div>
        )}
        {tab === 'holders' && holders && (
          <p className={styles.activity__count}>
            {formatCount(holders.count)} {holders.count === 1 ? 'holder' : 'holders'} · all chains · Recent holdings appear after chain
            finality.
            <InfoHint label="how holders are counted">
              Replayed from the coin&rsquo;s Transfer events on every chain, up to each chain&rsquo;s safe block, so the newest minutes may
              not show yet. Pools and the launch contracts are left out. Profit needs trades recorded here; coins that arrived by transfer
              or over CCIP have no cost basis.
            </InfoHint>
          </p>
        )}
        {tab === 'pools' && (
          <p className={styles.activity__count}>
            {live}/{coinChains.length} pools answering
          </p>
        )}
      </header>

      <div className={styles.activity__body} tabIndex={0} aria-label="Coin activity details">
        {tab === 'trades' && <TradesTable launch={launch} trades={trades} supplyTokens={supplyTokens} />}
        {tab === 'holders' && <HoldersTable launch={launch} markets={markets} />}
        {tab === 'traders' && <TopTradersTable launch={launch} markets={markets} trades={chartTrades} holders={holders} />}
        {tab === 'pools' && <PoolsTable launch={launch} markets={markets} />}
        {tab === 'token' && <TokenFacts launch={launch} supplyTokens={supplyTokens} />}
      </div>
    </section>
  )
}
