'use client'

import { useMemo, useRef, useState } from 'react'
import { useConfig } from 'wagmi'
import { getConnection, switchChain, watchAsset } from 'wagmi/actions'
import clsx from 'clsx'
import { CheckIcon, CopyIcon } from '@phosphor-icons/react'
import { toast } from '@/components/NextToast'
import { WalletConnectDialog } from '@/components/ConnectWallet'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { formatUnits, zeroAddress } from 'viem'
import { LaunchArt, formatTokenUsd } from '@/components/launchpad/LaunchCard'
import Profile from '@/components/launchpad/CoinProfile'
import FollowedHolders from '@/components/launchpad/FollowedHolders'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { useHolders } from '@/hooks/launchpad/useLaunches'
import CoinFollow from '@/components/launchpad/CoinFollow'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { useNow } from '@/hooks/launchpad/useNow'
import { formatCount, formatEth, formatPairPrice, shortAddress } from '@/lib/launchpad/format'
import { metricUsd } from '@/lib/launchpad/metrics'
import { launchTotalSupply } from '@/lib/launchpad/protocol'
import { launchPair } from '@/lib/launchpad/pairs'
import { poolPairAmount } from './ActivityTabs'
import styles from './CoinHeader.module.scss'

const DAY_S = 86_400
// A real but sub-cent figure reads as such, not as $0.00
const dollars = (value) => (value > 0 && value < 0.01 ? '<$0.01' : metricUsd(value))
const percent = new Intl.NumberFormat('en', { maximumFractionDigits: 1, minimumFractionDigits: 1 })

/**
 * Coin Header
 * The trade-page header: the coin itself with no card around it, its facts
 * on one ruled line, then its figures on one open row. Every chain is its own market, so prices are the
 * page's chosen chain, as are volume and buy share; supply and holder totals span every chain.
 *
 * @param {Object} props
 * @param {Object} props.launch The launch row.
 * @param {Object} props.markets Live reads per chain (lib/market.js).
 * @param {Array} props.trades Chart trades, oldest first.
 * @param {string|null} props.chainKey The chain the page is showing.
 */
export default function CoinHeader({ launch, markets, trades = [], chainKey }) {
  const [copied, setCopied] = useState(false)
  const [adding, setAdding] = useState(false)
  const addingRef = useRef(false)
  const connectRef = useRef(null)
  const config = useConfig()
  const { isConnected } = useEvmWallet()
  const { data: holders } = useHolders(launch.token)
  const now = useNow()
  const network = chainKey ? LAUNCH_CHAINS[chainKey] : null
  const market = chainKey ? markets?.[chainKey] : null
  // What this chain's market trades against: ETH or a listed stock, chosen per chain at launch
  const pair = chainKey ? launchPair(launch, chainKey) : null
  const totalSupply = launchTotalSupply(launch)
  const { data: prices } = usePairPrices()
  const ethUsd = prices?.[zeroAddress]
  // Wei of ETH in dollars, or null while the ETH price is unknown (the tile then shows ETH)
  const usd = (wei) => (ethUsd > 0 && wei != null ? Number(formatUnits(BigInt(wei), 18)) * ethUsd : null)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(launch.token)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      toast('Could not copy the address', 'error')
    }
  }

  const addToWallet = async () => {
    if (!isConnected) return connectRef.current?.open()
    if (!network || !market?.launched || addingRef.current) return
    addingRef.current = true
    setAdding(true)
    try {
      const connection = getConnection(config)
      const connector = connection.connector
      if (connection.chainId !== network.chain.id) await switchChain(config, { chainId: network.chain.id, connector })
      const added = await watchAsset(config, {
        connector,
        type: 'ERC20',
        options: {
          address: launch.token,
          symbol: launch.symbol,
          decimals: 18,
          ...(launch.imageUrl ? { image: launch.imageUrl } : {}),
        },
      })
      if (added) toast(`${launch.symbol} added on ${network.shortName}`, 'success')
    } catch (error) {
      const code = error.code ?? error.cause?.code
      const message = error.shortMessage || error.message || ''
      if (code === 4001 || /reject|denied|cancel/i.test(message)) return
      toast(code === 4200 || code === -32601 || /not supported|unsupported|not implemented|method not found/i.test(message)
        ? 'This wallet does not support adding tokens from the app.'
        : message || 'Could not add the token to your wallet.', 'error')
    } finally {
      addingRef.current = false
      setAdding(false)
    }
  }

  // Market cap at each chain's own price over its own coins in use, summed: the honest total
  // when every chain prices the coin separately
  const marketCap = LAUNCH_CHAIN_KEYS.reduce((sum, key) => {
    const live = markets?.[key]
    // A stock chain counts once its price is known (hooks/launchpad/useMarkets.js)
    return live?.launched && live.price != null ? sum + (live.inUse * live.price) / 10n ** 18n : sum
  }, 0n)

  const day = useMemo(() => {
    const since = now - DAY_S
    const here = trades.filter((trade) => trade.chainKey === chainKey)
    const recent = here.filter((trade) => trade.at >= since)
    const volume = recent.reduce((sum, trade) => sum + BigInt(trade.ethWei), 0n)
    const buys = recent.filter((trade) => trade.side === 'buy').reduce((sum, trade) => sum + BigInt(trade.ethWei), 0n)
    // This chain's move: its last price now against its last price a day ago (or its opening)
    const before = here.filter((trade) => trade.at < since)
    const opening = (BigInt(launch.openingValueWei) * 10n ** 18n) / totalSupply
    const then = before.length ? BigInt(before[before.length - 1].priceWei) : opening
    const latest = market?.price ?? (here.length ? BigInt(here[here.length - 1].priceWei) : opening)
    return {
      volume,
      buyShare: volume > 0n ? Number((buys * 1000n) / volume) / 10 : null,
      change: then > 0n ? Number(((latest - then) * 100_000n) / then) / 1000 : null,
    }
  }, [now, trades, chainKey, market?.price, launch.openingValueWei, totalSupply])

  // Fully diluted: the shown chain's price over the whole worldwide supply
  const fdv = market?.launched && market.price != null ? (market.price * totalSupply) / 10n ** 18n : null
  // Liquidity is what traders have put into the pools: the pair side of each launch position, in
  // dollars. The coin side is the supply itself, so counting it would only restate the market cap.
  const liquidity = LAUNCH_CHAIN_KEYS.reduce((sum, key) => {
    const live = markets?.[key]
    const pairUsd = live?.pair ? prices?.[live.pair.address] : null
    if (!live?.launched || !live.pair || live.sqrtPriceX96 == null || !(pairUsd > 0)) return sum
    return sum + Number(formatUnits(poolPairAmount(launch, key, live), live.pair.decimals)) * pairUsd
  }, 0)

  return (
    <>
      <header className={styles.header}>
        <LaunchArt launch={launch} className={styles.header__image} />

        <div className={styles.header__identity}>
          <h1>{launch.name}</h1>

          <div className={styles.header__meta}>
            <span className={styles.header__symbol}>${launch.symbol}</span>

            <button type="button" className={styles.header__address} onClick={copy} title={launch.token}>
              {shortAddress(launch.token)}
              {copied ? <CheckIcon size={13} weight="bold" /> : <CopyIcon size={13} />}
            </button>

            <button
              type="button"
              className={styles.header__wallet}
              disabled={!market?.launched || adding}
              aria-busy={adding}
              onClick={addToWallet}
              title={network ? `Add ${launch.symbol} on ${network.shortName} to your wallet` : 'Choose a live chain'}
            >
              {adding ? 'Adding…' : 'Add to wallet'}
            </button>

            <span className={styles.header__rule} aria-hidden="true" />

            <span className={styles.badge} title="Trades in a Uniswap v4 pool on every chain from its first block">
              <img src="/launchpad/uniswap.svg" alt="" width={16} height={16} />
              Uniswap v4
            </span>

            <span className={styles.badge} title="Moves between chains over Chainlink CCIP">
              <img src="/launchpad/chainlink.svg" alt="" width={16} height={16} />
              Chainlink CCIP
            </span>

            {pair && network && (
              <span
                className={styles.badge}
                title={
                  pair.kind === 'eth'
                    ? `Paired with ETH on ${network.name}. Prices and volume are quoted in ETH.`
                    : pair.kind === 'native'
                    ? `Paired with ${pair.symbol} on ${network.name}. Trades settle in ${pair.symbol}; prices are shown in ETH at today's ${pair.symbol} price.`
                    : `Paired with ${pair.symbol}${pair.company ? ` (${pair.company})` : ''} on ${network.name}. Trades settle in ${pair.symbol}; prices are shown in ETH at today's ${pair.symbol} price.`
                }
              >
                {pair.kind === 'eth' ? (
                  <img src="/networks/ethereum.svg" alt="" width={16} height={16} />
                ) : pair.kind === 'native' ? (
                  <img src={network.iconUrl} alt="" width={16} height={16} />
                ) : (
                  <span className={styles.badge__mark} aria-hidden="true">{pair.symbol.slice(0, 1)}</span>
                )}
                {pair.symbol}
              </span>
            )}


            <span className={styles.header__rule} aria-hidden="true" />

            <Profile address={launch.creator} size={22} className={styles.header__creator} />
          </div>

          {launch.description && <p className={styles.header__description}>{launch.description}</p>}
          <FollowedHolders token={launch.token} />
        </div>

        {/* On the card's right, apart from the name and the creator: it follows the coin */}
        <div className={styles.header__aside}>
          <CoinFollow key={launch.token} token={launch.token} variant="header" />
        </div>
      </header>

      {/* One open row of figures in dollars; the ETH amount is on hover */}
      <dl className={styles.stats}>
        <div title={fdv != null ? formatEth(fdv) : formatEth(marketCap)}>
          <dt>FDV</dt>
          <dd><b>{fdv == null ? '—' : ethUsd > 0 ? metricUsd(usd(fdv)) : formatEth(fdv)}</b></dd>
        </div>

        <div title={market?.launched ? formatPairPrice(market.pairPrice, market.pair) : undefined}>
          <dt>Price{network ? ` · ${network.shortName}` : ''}</dt>
          <dd>
            <b>{!market?.launched ? '—' : market.price != null && ethUsd > 0 ? formatTokenUsd(usd(market.price)) : formatPairPrice(market.pairPrice, market.pair)}</b>
            {day.change !== null && (
              <em className={clsx(day.change >= 0 ? styles['stats__delta--up'] : styles['stats__delta--down'])}>
                {day.change >= 0 ? '+' : '−'}{percent.format(Math.abs(day.change))}%
              </em>
            )}
          </dd>
        </div>

        <div title={formatEth(day.volume)}>
          <dt>24H volume{network ? ` · ${network.shortName}` : ''}</dt>
          <dd>
            <b>{ethUsd > 0 ? dollars(usd(day.volume)) : formatEth(day.volume)}</b>
            {day.buyShare !== null && <em className={clsx(day.buyShare >= 50 ? styles['stats__delta--up'] : styles['stats__delta--down'])}>{day.buyShare}% buys</em>}
          </dd>
        </div>

        <div title="What traders have put into the pools, on every chain">
          <dt>Liquidity</dt>
          <dd><b>{prices ? dollars(liquidity) : '—'}</b></dd>
        </div>

        <div>
          <dt>Holders</dt>
          <dd><b>{holders ? formatCount(holders.count) : '—'}</b></dd>
        </div>
      </dl>
      <WalletConnectDialog ref={connectRef} />
    </>
  )
}
