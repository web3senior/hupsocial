'use client'

import { Suspense, useState } from 'react'
import clsx from 'clsx'
import { Reveal } from 'cube-motion/react'
import { formatUnits, getAddress, isAddress, zeroAddress } from 'viem'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { ArrowSquareOutIcon, PlanetIcon } from '@phosphor-icons/react'
import EmptyState from '@/components/ui/EmptyState'
import InfoHint from '@/components/ui/InfoHint'
import PageTitle from '@/components/PageTitle'
import { GRADUATION_MARKET_CAP_ETH, LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { useChartTrades, useLaunch, useTransfers } from '@/hooks/launchpad/useLaunches'
import { useNow } from '@/hooks/launchpad/useNow'
import { useBalances, useMarkets, usePairPrices } from '@/hooks/launchpad/useMarkets'
import { formatTokenUsd } from '@/components/launchpad/LaunchCard'
import { useSendTx } from '@/hooks/launchpad/useSendTx'
import { recordLaunch } from '@/lib/launchpad/recordLaunch'
import { formatAmount, formatBps, formatEth, formatPairPrice, timeAgo } from '@/lib/launchpad/format'
import { graduationOf } from '@/lib/launchpad/graduation'
import { configuredFactory } from '@/lib/launchpad/market'
import { artifacts, chainsOf, deserializeParams, launchWindowOf, spreadBps, SUPPLY_LABEL } from '@/lib/launchpad/protocol'
import SwapCard from './SwapCard'
import BridgeCard from './BridgeCard'
import FeesCard from './FeesCard'
import CoinVaults from './CoinVaults'
import PriceChart, { ALL, COMPARE, saveChartView, useSavedChartView } from './PriceChart'
import CoinAbout from './CoinAbout'
import CoinTrust from './CoinTrust'
import CoinHeader from './CoinHeader'
import ActivityTabs from './ActivityTabs'
import VolumeSummary from './VolumeSummary'
import CoinCommunity from './CoinCommunity'
import OfficialTokenNotice from '@/components/launchpad/OfficialTokenNotice'
import TradeTicker from '@/components/launchpad/TradeTicker'
import styles from './CoinPage.module.scss'

export default function CoinPage({ token: rawToken }) {
  const token = isAddress(rawToken) ? getAddress(rawToken) : null
  const { data: launch, error, isLoading, mutate } = useLaunch(token)
  const { address } = useEvmWallet()
  const { data: markets, mutate: refreshMarkets } = useMarkets(launch)
  const { data: balances, mutate: refreshBalances } = useBalances(launch, address)
  const { data: chartTrades, mutate: refreshChart } = useChartTrades(launch?.token)
  const { data: transfers, mutate: refreshTransfers } = useTransfers(launch?.token, address)
  // One chain for the page: the chart, the ticket and the About card all read the same market.
  // All and Compare are the chart's alone; the ticket stays on the last chain picked. The chart's
  // view is saved, and opens on All until the viewer picks another.
  const [picked, setPicked] = useState(null)
  const savedView = useSavedChartView()

  if (!token) return <Shell><EmptyState icon={PlanetIcon}>That is not a coin address.</EmptyState></Shell>
  if (isLoading) return <Shell><div className={`${styles.skeleton} shimmer`} /></Shell>
  if (error || !launch) return <Shell><EmptyState icon={PlanetIcon}>No Hup coin at this address.</EmptyState></Shell>

  const refresh = () => Promise.all([mutate(), refreshMarkets(), refreshBalances(), refreshChart(), refreshTransfers()])
  // What the ticket's position reads: prices, the wallet's balances, its recorded trades and bridges
  const refreshPosition = () => Promise.all([refreshMarkets(), refreshBalances(), refreshChart(), refreshTransfers()])
  const live = LAUNCH_CHAIN_KEYS.filter((key) => markets?.[key]?.launched)
  const isOverview = (view) => view === ALL || view === COMPARE
  // A chain saved from another coin that this one does not trade on falls back to All
  // Compare was a second name for the all-chains view; a saved Compare opens as All
  const chartView = savedView === ALL || live.includes(savedView) ? savedView : ALL
  const chainKey = picked && live.includes(picked) ? picked : live.includes(savedView) ? savedView : (live[0] ?? null)
  const pickView = (next) => {
    saveChartView(next)
    if (!isOverview(next)) setPicked(next)
  }
  // The widest gap among the live chains: the one an arbitrageur would close first. Compared in
  // ETH, so a stock chain joins once its price is known.
  const byPrice = live.filter((key) => markets[key].price != null).sort((x, y) => (markets[x].price < markets[y].price ? -1 : markets[x].price > markets[y].price ? 1 : 0))
  const spread = byPrice.length > 1 ? spreadBps(markets[byPrice[0]].price, markets[byPrice.at(-1)].price) : null

  return (
    <Shell title={`$${launch.symbol}`}>
      <TradeTicker />

      {/* Community on the left, markets in the middle, and trading tools on the right. */}
      <div className={styles.workspace}>
        <div className={styles.workspace__community}>
          <Suspense fallback={null}><CoinCommunity launch={launch} /></Suspense>
        </div>
        <div className={styles.workspace__main}>
          <PriceChart
            launch={launch}
            trades={chartTrades}
            view={chartView}
            onViewChange={pickView}
            tokenInfo={<CoinHeader launch={launch} markets={markets} trades={chartTrades} chainKey={chainKey} />}
          />
          <VolumeSummary trades={chartTrades} chainKey={isOverview(chartView) ? null : chartView} />

          <section className={styles.markets} aria-labelledby="markets-title">
            <h2 id="markets-title" className={styles.markets__title}>Markets</h2>
            {/* The coin's own chains: it may list only some of the factory's */}
            {chainsOf(launch.params).map((key) => (
              <MarketCard key={key} chainKey={key} launch={launch} market={markets?.[key]} balance={balances?.[key]} account={address} onLaunched={refresh} />
            ))}
          </section>

          {spread != null && (
            // A div, not a p: the hint renders a block tooltip, which a paragraph cannot hold
            <div className={styles.spread}>
              Price gap between chains: <strong>{formatBps(spread)}</strong>{' '}
              <InfoHint label="Price gap">
                Each chain has its own market, so prices drift apart as people trade. Two 1% trading fees mean a gap under about 2% is not worth
                closing; above that, buying on the cheap side and selling on the dear one pulls them back together.
              </InfoHint>
            </div>
          )}

          <ActivityTabs launch={launch} markets={markets} chartTrades={chartTrades} />
          <FeesCard launch={launch} markets={markets} />
          <CoinVaults launch={launch} markets={markets} />
        </div>

        <aside className={styles.workspace__side}>
          <OfficialTokenNotice launch={launch} />
          <SwapCard launch={launch} markets={markets} balances={balances} trades={chartTrades} transfers={transfers} onRefresh={refreshPosition} chainKey={chainKey} onChainChange={pickView} onDone={refresh} />
          {chainKey && <CoinAbout launch={launch} trades={chartTrades} chainKey={chainKey} />}
          <CoinTrust launch={launch} markets={markets} />
          <BridgeCard launch={launch} markets={markets} balances={balances} onDone={refresh} />
        </aside>
      </div>
    </Shell>
  )
}

function Shell({ title = 'Coin', children }) {
  return (
    <>
      <PageTitle name={title} backHref="/launchpad" backLabel="Launchpad" containerWidth="xlarge" />
      <div className={styles.page}>
        <div className={`__container ${styles.page__container}`} data-width="full">
          {children}
        </div>
      </div>
    </>
  )
}

function MarketCard({ chainKey, launch, market, balance, account, onLaunched }) {
  const network = LAUNCH_CHAINS[chainKey]
  const row = launch.chains.find((chain) => chain.chainKey === chainKey)
  const { send, pending } = useSendTx()
  const isCreator = account && account.toLowerCase() === launch.creator.toLowerCase()
  const currentFactory = launch.factory?.toLowerCase() === configuredFactory()?.toLowerCase()
  // The factory takes each chain only inside the coin's launch window; after it, a missing chain stays out
  const now = useNow()
  const { closesAt } = launchWindowOf(launch.params)
  const windowClosed = now > closesAt
  const { data: prices } = usePairPrices()
  const ethUsd = prices?.[zeroAddress]

  // The second chain is launched with the stored params, so it lands at the same address
  const launchHere = async () => {
    const params = deserializeParams(launch.params)
    const receipt = await send({
      chainId: network.chain.id,
      label: `Launch ${launch.symbol} on ${network.name}`,
      address: launch.factory,
      abi: artifacts.factoryAbi,
      functionName: 'launch',
      args: [params, zeroAddress, 0n],
      value: 0n,
    }).catch(() => null)
    if (!receipt) return
    await recordLaunch({ token: launch.token, creator: launch.creator, params: launch.params }).catch((error) => console.error('[launch] record failed:', error.message))
    onLaunched()
  }

  return (
    <article className={clsx(styles.market, market && !market.launched && styles['market--waiting'])} style={{ '--chain-color': network.primaryColor }}>
      <div className={styles.market__head}>
        <img src={network.iconUrl} alt="" width={24} height={24} />
        <strong title={network.name}>{network.shortName}</strong>
        <a href={`${network.explorer}/token/${launch.token}`} target="_blank" rel="noopener noreferrer" aria-label={`${launch.symbol} on ${network.name}'s explorer`}>
          <ArrowSquareOutIcon size={16} aria-hidden="true" />
        </a>
      </div>

      {!market ? (
        <div className={`${styles.market__loading} shimmer`} />
      ) : market.error ? (
        <p className={styles.market__note}>Could not read this chain: {market.error}</p>
      ) : !market.launched ? (
        <>
          {windowClosed ? (
            <p className={styles.market__note}>Never launched here: the launch window closed {timeAgo(closesAt * 1000)}, so this chain stays out.</p>
          ) : (
            <p className={styles.market__note}>
              Not launched here yet. {row ? `${formatBps(row.shareBps)} of the supply is waiting for it. ` : ''}The launch window closes{' '}
              {timeAgo(closesAt * 1000)}.
            </p>
          )}
          {isCreator && !windowClosed &&
            // The app speaks the current factory's ABI; a coin from an earlier factory cannot finish its launch here
            (currentFactory ? (
              <button type="button" className={styles.market__launch} disabled={Boolean(pending)} onClick={launchHere}>
                {pending ? 'Launching…' : `Launch on ${network.name}`}
              </button>
            ) : (
              <p className={styles.market__note}>This coin is on an earlier factory, which Hup no longer launches on.</p>
            ))}
        </>
      ) : (
        <dl className={styles.market__stats}>
          <div>
            <dt>Paired with</dt>
            <dd title={market.pair.kind === 'stock' ? `${market.pair.company} stock` : undefined}>{market.pair.symbol}</dd>
          </div>
          <div>
            <dt>Price</dt>
            {/* In dollars, with the pair's own price on hover */}
            <dd title={formatPairPrice(market.pairPrice, market.pair)}>
              {market.price != null && ethUsd > 0 ? formatTokenUsd(Number(formatUnits(market.price, 18)) * ethUsd) : formatPairPrice(market.pairPrice, market.pair)}
            </dd>
          </div>
          <div>
            <dt>
              Supply <InfoHint label="Supply on this chain">Coins in circulation on this chain: its curve&rsquo;s share plus whatever has arrived over CCIP, less whatever has left.</InfoHint>
            </dt>
            <dd>{formatAmount(market.inUse)}</dd>
          </div>
          <GraduationRow market={market} />
          {balance && (
            <div>
              <dt>You hold</dt>
              <dd>{formatAmount(balance.balance)}</dd>
            </div>
          )}
        </dl>
      )}
    </article>
  )
}

/** How far this chain's market cap has come toward graduation. */
function GraduationRow({ market }) {
  // Measured in ETH: a stock chain waits for its price rather than reading as zero
  if (market.price == null) return null
  const { cap, progress, graduated } = graduationOf(market.price)
  return (
    <div className={styles.market__graduation}>
      <dt>
        {graduated ? 'Graduated' : 'Graduation'}{' '}
        <InfoHint label="Graduation">
          A coin graduates once its market cap (price times its {SUPPLY_LABEL} supply) reaches {GRADUATION_MARKET_CAP_ETH} ETH. It is a milestone, not a
          move: the market is already a Uniswap pool, so nothing migrates.
        </InfoHint>
      </dt>
      <dd title={graduated ? formatEth(cap) : `${formatEth(cap)} of ${GRADUATION_MARKET_CAP_ETH} ETH`}>
        <Reveal as="span" className={styles.market__progress} aria-hidden="true">
          <span className={styles.market__progressFill} style={{ width: `${progress * 100}%` }} />
        </Reveal>
        {graduated ? 'Done' : `${Math.floor(progress * 100)}%`}
      </dd>
    </div>
  )
}

