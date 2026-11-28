'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useConnection, useReadContract, useReadContracts, useSwitchChain, useWriteContract } from 'wagmi'
import { waitForTransactionReceipt } from 'wagmi/actions'
import { formatEther, hexToString, parseEther } from 'viem'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { CaretRightIcon, ChartBarIcon, ChartLineIcon, TriangleIcon, WarningIcon } from '@phosphor-icons/react'
import { CONTRACTS, config } from '@/config/wagmi'
import { coinInfo } from '@/config/updownCoins'
import updownAbi from '@/abis/HupUpDown.json'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Share from '@/components/ui/Share'
import EmptyState from '@/components/ui/EmptyState'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { openConnect } from '@/lib/connectDialog'
import { shortTxError } from '@/lib/utils'
import UpDownChart, { formatUsd } from './UpDownChart'
import BetBubbles from './BetBubbles'
import CoinLogo from './CoinLogo'
import CountdownDigit from './CountdownDigit'
import { countdownParts, remainingText, roundRangeText, roundStartText } from './roundTime'
import RollingPrice from './RollingPrice'
import RoundStrip from './RoundStrip'
import MarketsList, { lengthLabel } from './MarketsList'
import MarketTabs from './MarketTabs'
import MarketRules from './MarketRules'
import useMarketBets from './useMarketBets'
import Amount, { lyxText, moneyText, shortMoney, useLyxUsd } from './Amount'
import { BiggestWins, WinnersTicker, useWins } from './Winners'
import styles from './UpDownBoard.module.scss'

const CHAIN_ID = 42
const ADDRESS = CONTRACTS[`chain${CHAIN_ID}`]?.updown || null
// Quick amounts: dollars while the LYX price is known, LYX when it isn't
const PRESETS = ['1', '5', '10', '50']
// One-tap stakes: dollars, bought in LYX at the live price (LYX amounts when the price is unknown)
const ONE_TAP = [5, 25, 100]
const TRADE_MODE_KEY = 'hup:updown:tradeMode'
// Four hours of 5 minute rounds; getRounds serves up to 100 in one call
const PAST_ROUNDS = 48
const MY_ROUNDS = 50
// Matches HupUpDown.RoundStatus
const STATUS = { pending: 0, live: 1, settled: 2, refunding: 3 }
const REFRESH_MS = 4_000
// The keeper keeps two hours of samples and the API serves one; the candles show that hour
const PRICE_LOOKBACK_MS = 60 * 60 * 1000
const EMPTY_POINTS = []

const dayLong = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' })
// Contract prices are 8-decimal USD
const fromRaw = (raw) => (raw ? Number(raw) / 1e8 : null)
// `size` makes viem strip trailing zero bytes; trim() on the hex would strip zero nibbles and
// eat the end of a symbol like XRP (0x585250)
const symbolOf = (bytes32) => hexToString(bytes32, { size: 32 })
// What the price did, whether or not anyone bet: Up or Down from the two posted prices, void only
// when one is missing. A round that refunded its bets (an empty side) still has a price result.
const resultOf = (round) => (round.openPrice > 0n && round.closePrice > 0n ? (round.closePrice >= round.openPrice ? 'up' : 'down') : 'void')
const refundedOf = (round) => Number(round.status) === STATUS.refunding

/** Wall clock in ms, ticking each second. Null until mounted so the server and client render alike. */
function useNow() {
  const [now, setNow] = useState(null)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 1_000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [])
  return now
}

/** The keeper's 2s agreed prices for one coin: the last hour first, then only what's new. */
function useLivePrices(symbol) {
  // Tagged with their coin, so switching coins shows nothing stale while the new feed loads
  const [feed, setFeed] = useState({ symbol: null, points: [] })
  useEffect(() => {
    if (!symbol) return undefined
    let stopped = false
    let list = []
    let since = Date.now() - PRICE_LOOKBACK_MS
    const tick = async () => {
      try {
        const response = await fetch(`/api/v1/updown/prices?symbol=${symbol}&since=${since}`, { cache: 'no-store' })
        const json = await response.json()
        if (stopped || !response.ok || !json.points?.length) return
        const horizon = Date.now() - PRICE_LOOKBACK_MS
        list = [...list, ...json.points].filter(([at]) => at > horizon)
        since = list[list.length - 1][0]
        setFeed({ symbol, points: list })
      } catch {
        // The next tick tries again
      }
    }
    tick()
    const id = setInterval(tick, 2_000)
    return () => {
      stopped = true
      clearInterval(id)
    }
  }, [symbol])
  return feed.symbol === symbol ? feed.points : EMPTY_POINTS
}

/**
 * Up or Down: pick a coin, call the next round, stake LYX. The round card on the left (price to
 * beat, live price, chart, round strip) with the market tabs under it; the trade card on the right,
 * which turns into the outcome when a past round is open, above the list of markets. Everything
 * that decides money is read from HupUpDown onchain; the chart alone comes from the keeper's feed.
 */
/**
 * @param {Object} props
 * @param {number|null} [props.initialMarketId] The market in the URL (/predict/updown/<id>).
 * @param {'up'|'down'|null} [props.initialSide] A side picked on the markets grid (?side=).
 */
export default function UpDownBoard({ initialMarketId = null, initialSide = null }) {
  const router = useRouter()
  const now = useNow()
  const { address, chain: walletChain } = useConnection()
  const switchChain = useSwitchChain({ config })
  const { writeContractAsync } = useWriteContract()

  const [marketId, setMarketId] = useState(initialMarketId)
  const [viewEpoch, setViewEpoch] = useState(null)
  const [chartType, setChartType] = useState('line')
  const [side, setSide] = useState(initialSide === 'up' || initialSide === 'down' ? initialSide : null)
  const [amount, setAmount] = useState('5')
  // 'custom' (amount field and a Bet button) or 'tap' (preset tiles that bet in one tap)
  const [tradeMode, setTradeMode] = useState('custom')
  const [tapped, setTapped] = useState(null)
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        if (localStorage.getItem(TRADE_MODE_KEY) === 'tap') setTradeMode('tap')
      } catch {
        // Storage blocked: start on Custom
      }
    }, 0)
    return () => clearTimeout(id)
  }, [])
  const chooseTradeMode = (mode) => {
    setTradeMode(mode)
    try {
      localStorage.setItem(TRADE_MODE_KEY, mode)
    } catch {
      // Storage blocked: the choice lasts this visit only
    }
  }
  const [busy, setBusy] = useState(null)
  // 'wallet' while the wallet asks for a signature, 'chain' while the transaction confirms. Shown
  // as words on the button: the shared spinner draws in the primary colour and would vanish on it
  const [busyStep, setBusyStep] = useState(null)
  const busyText = (doing) => (busyStep === 'wallet' ? 'Confirm in your wallet…' : `${doing}…`)

  // --- Markets (rarely change: read once a minute) ---
  const { data: setup } = useReadContracts({
    contracts: [
      { address: ADDRESS, abi: updownAbi, functionName: 'marketCount', chainId: CHAIN_ID },
      { address: ADDRESS, abi: updownAbi, functionName: 'betLockSeconds', chainId: CHAIN_ID },
      { address: ADDRESS, abi: updownAbi, functionName: 'postWindow', chainId: CHAIN_ID },
    ],
    query: { enabled: Boolean(ADDRESS), staleTime: 60_000 },
  })
  const marketCount = Number(setup?.[0]?.result ?? 0n)
  const betLock = Number(setup?.[1]?.result ?? 10n)
  const postWindow = Number(setup?.[2]?.result ?? 300n)

  const { data: marketReads } = useReadContracts({
    contracts: Array.from({ length: marketCount }, (_, i) => ({
      address: ADDRESS,
      abi: updownAbi,
      functionName: 'getMarket',
      args: [BigInt(i + 1)],
      chainId: CHAIN_ID,
    })),
    query: { enabled: marketCount > 0, staleTime: 60_000 },
  })

  const markets = useMemo(() => {
    const list = (marketReads || [])
      .map((read, i) => (read.status === 'success' ? { id: i + 1, ...read.result, symbol: symbolOf(read.result.symbol), duration: Number(read.result.duration) } : null))
      .filter((market) => market?.active)
    // A coin listed at one length is just "BTC"; at several, each tab names its length
    const counts = list.reduce((acc, market) => ({ ...acc, [market.symbol]: (acc[market.symbol] || 0) + 1 }), {})
    return list.map((market) => ({ ...market, label: counts[market.symbol] > 1 ? `${market.symbol} ${lengthLabel(market.duration)}` : market.symbol }))
  }, [marketReads])

  const market = markets.find((item) => item.id === marketId) || markets[0] || null
  const duration = market?.duration || 300
  const nowS = now ? Math.floor(now / 1000) : 0
  const currentEpoch = now ? Math.floor(nowS / duration) : 0
  const nextEpoch = currentEpoch + 1
  const liveStart = currentEpoch * duration
  const liveEnd = liveStart + duration
  const bettingOpen = Boolean(now) && nowS + betLock < liveEnd

  // Every market's next round, for the odds in the markets list (each market has its own clock)
  const { data: nextReads } = useReadContracts({
    contracts: now
      ? markets.map((item) => ({
          address: ADDRESS,
          abi: updownAbi,
          functionName: 'getRound',
          args: [BigInt(item.id), BigInt(Math.floor(nowS / item.duration) + 1)],
          chainId: CHAIN_ID,
        }))
      : [],
    query: { enabled: Boolean(now && markets.length), refetchInterval: REFRESH_MS * 2 },
  })
  const nextRounds = useMemo(() => Object.fromEntries(markets.map((item, i) => [item.id, nextReads?.[i]?.result]).filter(([, round]) => round)), [markets, nextReads])

  // --- Rounds and positions (every few seconds) ---
  const roundArgs = market && now ? BigInt(market.id) : null
  const { data: roundReads, refetch: refetchRounds } = useReadContracts({
    contracts: roundArgs
      ? [
          { address: ADDRESS, abi: updownAbi, functionName: 'getRound', args: [roundArgs, BigInt(currentEpoch)], chainId: CHAIN_ID },
          { address: ADDRESS, abi: updownAbi, functionName: 'getRound', args: [roundArgs, BigInt(nextEpoch)], chainId: CHAIN_ID },
          { address: ADDRESS, abi: updownAbi, functionName: 'getRounds', args: [roundArgs, BigInt(currentEpoch - PAST_ROUNDS), BigInt(PAST_ROUNDS)], chainId: CHAIN_ID },
          ...(address
            ? [
                { address: ADDRESS, abi: updownAbi, functionName: 'getPosition', args: [roundArgs, BigInt(currentEpoch), address], chainId: CHAIN_ID },
                { address: ADDRESS, abi: updownAbi, functionName: 'getPosition', args: [roundArgs, BigInt(nextEpoch), address], chainId: CHAIN_ID },
                { address: ADDRESS, abi: updownAbi, functionName: 'userEpochCount', args: [roundArgs, address], chainId: CHAIN_ID },
              ]
            : []),
        ]
      : [],
    query: { enabled: Boolean(roundArgs), refetchInterval: REFRESH_MS },
  })

  const live = roundReads?.[0]?.result
  const next = roundReads?.[1]?.result
  const past = useMemo(() => roundReads?.[2]?.result || [], [roundReads])
  const liveStake = roundReads?.[3]?.result
  const nextStake = roundReads?.[4]?.result
  const myRoundCount = Number(roundReads?.[5]?.result ?? 0n)

  const { data: myEpochs } = useReadContract({
    address: ADDRESS,
    abi: updownAbi,
    functionName: 'getUserEpochs',
    args: roundArgs && address ? [roundArgs, address, BigInt(Math.max(0, myRoundCount - MY_ROUNDS)), BigInt(MY_ROUNDS)] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: Boolean(roundArgs && address && myRoundCount > 0) },
  })
  const { data: owed, refetch: refetchOwed } = useReadContract({
    address: ADDRESS,
    abi: updownAbi,
    functionName: 'claimable',
    args: roundArgs && address && myEpochs?.length ? [roundArgs, address, myEpochs] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: Boolean(roundArgs && address && myEpochs?.length), refetchInterval: REFRESH_MS * 2 },
  })

  // --- A past round, when one is open ---
  const viewRound = viewEpoch === null ? null : past.find((round) => Number(round.epoch) === viewEpoch) || null
  const { data: viewReads, refetch: refetchView } = useReadContracts({
    contracts:
      roundArgs && address && viewEpoch !== null
        ? [
            { address: ADDRESS, abi: updownAbi, functionName: 'getPosition', args: [roundArgs, BigInt(viewEpoch), address], chainId: CHAIN_ID },
            { address: ADDRESS, abi: updownAbi, functionName: 'claimable', args: [roundArgs, address, [BigInt(viewEpoch)]], chainId: CHAIN_ID },
          ]
        : [],
    query: { enabled: Boolean(roundArgs && address && viewEpoch !== null) },
  })
  const viewStake = viewReads?.[0]?.result
  const viewOwed = viewReads?.[1]?.result ?? 0n

  // The round on screen ends: stay on it, so the viewer sees it resolve, and let them tap through to
  // the live one. Only a natural roll-over pins (not a coin switch), and never mid-transaction.
  const [seenEpoch, setSeenEpoch] = useState(null)
  if (now && currentEpoch !== seenEpoch) {
    if (seenEpoch !== null && currentEpoch === seenEpoch + 1 && viewEpoch === null && !busy) setViewEpoch(seenEpoch)
    setSeenEpoch(currentEpoch)
  }

  // --- Prices and bets ---
  const points = useLivePrices(market?.symbol)
  const lyxUsd = useLyxUsd()
  const bets = useMarketBets({ address: ADDRESS, chainId: CHAIN_ID, marketId: market?.id ?? null })
  const wins = useWins(bets, past)

  // "You won" the moment one of the viewer's rounds settles while the page is open. The wins already
  // there on arrival (or on switching coin or wallet) are noted silently, so old wins never pop up.
  const announced = useRef({ scope: null, keys: new Set() })
  useEffect(() => {
    const scope = `${market?.id}-${address}`
    const mine = address ? wins.filter((win) => win.account.toLowerCase() === address.toLowerCase()) : []
    if (announced.current.scope !== scope) {
      announced.current = { scope, keys: new Set(mine.map((win) => win.key)) }
      return
    }
    for (const win of mine) {
      if (announced.current.keys.has(win.key)) continue
      announced.current.keys.add(win.key)
      toast(`🎉 You won ${moneyText(win.profit, lyxUsd, '+')} on ${market?.symbol} ${win.up ? 'Up' : 'Down'}. Claim it in the trade card.`, 'success')
    }
  }, [wins, address, market?.id, market?.symbol, lyxUsd])
  const target = fromRaw(viewRound ? viewRound.openPrice : live?.openPrice)
  const current = points.length ? points[points.length - 1][1] : null
  const finalPrice = viewRound ? fromRaw(viewRound.closePrice) : null
  const shownPrice = viewRound ? finalPrice : current
  const delta = target !== null && shownPrice !== null ? shownPrice - target : null

  // --- Next round payout preview ---
  // People think in dollars, so the amount is typed in dollars and turned into LYX at the live price
  // when the bet is sent. Without a price the field falls back to plain LYX so betting never stops.
  const usdEntry = Boolean(lyxUsd)
  let stakeWei = null
  try {
    const typed = Number(amount)
    stakeWei = typed > 0 ? parseEther(usdEntry ? (typed / lyxUsd).toFixed(6) : amount) : null
  } catch {
    stakeWei = null
  }
  const feeBps = Number(next?.feeBps ?? 100n)
  const payout = (isUp, stake = stakeWei ?? parseEther('1')) => {
    // Nobody on the other side yet: if it stays that way the round refunds, so there's no multiple
    if (!next || (isUp ? next.downPool : next.upPool) === 0n) return null
    const sidePool = (isUp ? next.upPool : next.downPool) + stake
    const pot = next.upPool + next.downPool + stake
    return (Number(pot) * (1 - feeBps / 10_000)) / Number(sidePool)
  }
  const tooSmall = Boolean(market && stakeWei !== null && stakeWei < market.minBet)

  // One-tap tiles: each its own stake in LYX, and what it wins on the picked side right now
  const oneTap = ONE_TAP.map((value) => {
    const wei = lyxUsd ? parseEther((value / lyxUsd).toFixed(6)) : parseEther(String(value))
    const multiple = side === null ? null : payout(side === 'up', wei)
    return {
      value,
      wei,
      label: lyxUsd ? `$${value}` : `${value} LYX`,
      win: multiple ? shortMoney(parseEther((Number(formatEther(wei)) * multiple).toFixed(6)), lyxUsd) : null,
      tooSmall: Boolean(market && wei < market.minBet),
    }
  })

  // --- Actions ---
  const ensureWallet = async () => {
    if (!address) {
      if (!openConnect()) toast('Please connect wallet', 'error')
      return false
    }
    if (walletChain?.id !== CHAIN_ID) await switchChain.mutateAsync({ chainId: CHAIN_ID })
    return true
  }

  const send = async (label, request, success) => {
    setBusy(label)
    setBusyStep('wallet')
    try {
      if (!(await ensureWallet())) return
      const hash = await writeContractAsync({ address: ADDRESS, abi: updownAbi, chainId: CHAIN_ID, ...request })
      setBusyStep('chain')
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: CHAIN_ID })
      if (receipt.status !== 'success') throw new Error('Transaction reverted')
      toast(success, 'success')
      refetchRounds()
      refetchOwed()
      refetchView()
    } catch (error) {
      toast(shortTxError(error, `${label} failed`), 'error')
    } finally {
      setBusy(null)
      setBusyStep(null)
    }
  }

  const placeBet = (value = stakeWei) => {
    if (side === null || !value || !market) return
    send('Bet', { functionName: 'placeBet', args: [address, BigInt(market.id), BigInt(nextEpoch), side === 'up'], value }, `Bet placed on ${side === 'up' ? 'Up' : 'Down'}`)
  }

  // A tile is the whole bet: tapping it sends straight to the wallet
  const tapBet = (tile) => {
    setTapped(tile.value)
    placeBet(tile.wei)
  }

  const claim = (epochs, total) => {
    if (!market || !epochs?.length) return
    send('Claim', { functionName: 'claim', args: [address, BigInt(market.id), epochs] }, `Claimed ${moneyText(total, lyxUsd)}`)
  }

  // Each market has its own address; switching updates it without a reload, so links and back work
  const selectMarket = (id) => {
    setMarketId(id)
    setViewEpoch(null)
    setSide(null)
    router.replace(`/predict/updown/${id}`, { scroll: false })
  }

  // --- Render ---
  // Deployed, read, and nothing open yet (no markets, or betting turned off on all of them)
  const noMarkets = setup?.[0]?.status === 'success' && (marketCount === 0 || (marketReads && !markets.length))
  if (!ADDRESS || noMarkets) {
    return <EmptyState align="center">Up or Down opens soon.</EmptyState>
  }
  if (!market || !now) {
    return (
      <div className={styles.updown__loading}>
        <Spinner size={28} />
      </div>
    )
  }

  const coin = coinInfo(market.symbol)
  const mine = (stake) => (stake ? stake.up + stake.down : 0n)
  const results = past
    // Every finished round with both prices, like an exchange history, plus any with bets but no price
    .filter((round) => resultOf(round) !== 'void' || round.upPool + round.downPool > 0n)
    .map((round) => ({ epoch: Number(round.epoch), startsAt: Number(round.startsAt), result: resultOf(round) }))
    .reverse()
  // How far the live round has run, 0 to 1, for the thin bar under the prices
  const progress = Math.min(1, Math.max(0, (nowS - liveStart) / duration))
  const potWei = next ? next.upPool + next.downPool : 0n
  const shownStart = viewRound ? Number(viewRound.startsAt) : liveStart
  const shownEnd = shownStart + duration
  const resolving = Boolean(
    viewRound &&
      viewRound.closePrice === 0n &&
      Number(viewRound.status) !== STATUS.settled &&
      Number(viewRound.status) !== STATUS.refunding &&
      nowS < Number(viewRound.endsAt) + postWindow
  )
  const outcome = viewRound ? (resolving ? 'pending' : resultOf(viewRound)) : null
  // The keeper posts within seconds of a round change; a minute without a price to beat means it's
  // down or stuck, and the round will refund unless a price lands inside the post window
  // A market added mid-round opens with the next round: until then the current one never had a price
  const beforeFirstRound = Boolean(market) && currentEpoch < Number(market.firstEpoch)
  const pricesDelayed = !viewRound && !beforeFirstRound && Boolean(live) && live.openPrice === 0n && nowS - liveStart > 60
  const explorerUrl = config.chains.find((item) => item.id === CHAIN_ID)?.blockExplorers?.default?.url?.replace(/\/$/, '')

  // What the viewer got from the open past round
  let viewResult = null
  if (viewRound && viewStake && !resolving) {
    const stake = viewStake.up + viewStake.down
    if (stake === 0n) viewResult = "You didn't bet on this round."
    else if (refundedOf(viewRound)) viewResult = `Refunded ${moneyText(stake, lyxUsd)}`
    else {
      const winning = outcome === 'up' ? viewStake.up : viewStake.down
      const pot = viewRound.upPool + viewRound.downPool
      const winPool = outcome === 'up' ? viewRound.upPool : viewRound.downPool
      const paid = winning > 0n ? (winning * (pot - (pot * viewRound.feeBps) / 10_000n)) / winPool : 0n
      viewResult = paid > 0n ? `You won ${moneyText(paid, lyxUsd)}` : `You lost ${moneyText(stake, lyxUsd)}`
    }
  }

  return (
    <section className={styles.updown}>
      {/* Scrolls away under the app header the moment the market header sticks */}
      <header className={styles.updown__top} style={{ '--coin-color': coin.color }}>
        <div className={styles.updown__market}>
          <CoinLogo symbol={market.symbol} size={64} />
          <div className={styles.updown__titles}>
            <h1 className={styles.updown__title}>
              {coin.name} Up or Down {lengthLabel(duration)}
            </h1>
            <p className={styles.updown__subtitle}>
              {duration >= 86_400 ? roundRangeText(shownStart, shownEnd, duration) : `${dayLong.format(shownStart * 1000)}, ${roundRangeText(shownStart, shownEnd, duration)}`}
            </p>
          </div>
        </div>
        <div className={styles.updown__headLinks}>
          <Link href="/predict" className={styles.updown__rulesLink}>
            All markets
          </Link>
          <button type="button" className={styles.updown__rulesLink} onClick={() => document.getElementById('updown-rules')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            How it works
          </button>
          <Share
            url={`/predict/updown/${market.id}`}
            title={`${coin.name} Up or Down ${lengthLabel(duration)}`}
            copyLabel="Copy market link"
            copiedToast="Market link copied"
            trigger={
              <button type="button" className={styles.updown__rulesLink}>
                Share
              </button>
            }
          />
        </div>
      </header>

      <WinnersTicker wins={wins} symbol={market.symbol} />

      {/* Phones get compact coin tabs up top; wide screens pick from the markets list instead */}
      <div className={styles.updown__mobileTabs}>
        <SegmentedControl
          label="Coin"
          size="sm"
          options={markets.map((item) => ({ value: String(item.id), label: item.label }))}
          value={String(market.id)}
          onChange={(value) => selectMarket(Number(value))}
        />
      </div>

      <div className={styles.updown__layout}>
        <div className={styles.updown__main}>
          {/* --- The round: prices, time, chart, round strip --- */}
          <Rise className={styles.updown__card} key={`${market.id}-${viewEpoch ?? 'live'}`}>
            <div className={styles.updown__head} style={{ '--coin-color': coin.color }}>
              <div className={styles.updown__prices}>
                <div className={styles.updown__price}>
                  <span className={styles.updown__label}>Price to beat</span>
                  <span className={clsx(styles.updown__value, styles['updown__value--target'])}>{target !== null ? formatUsd(target) : '…'}</span>
                </div>
                <span className={styles.updown__divider} aria-hidden="true" />
                <div className={clsx(styles.updown__price, styles['updown__price--current'])}>
                  <span className={styles.updown__label}>
                    {viewRound ? 'Final price' : 'Current price'}
                    {delta !== null && (
                      <span className={clsx(styles.updown__delta, delta >= 0 ? styles['updown__delta--up'] : styles['updown__delta--down'])}>
                        <TriangleIcon size={10} weight="fill" className={clsx(delta < 0 && styles['updown__mark--down'])} aria-hidden="true" />
                        {formatUsd(Math.abs(delta), target)}
                      </span>
                    )}
                  </span>
                  <span className={styles.updown__value}>{shownPrice !== null ? <RollingPrice key={market?.id} text={formatUsd(shownPrice)} value={shownPrice} /> : '…'}</span>
                </div>
              </div>
              {viewRound ? (
                <div className={styles.updown__ended}>
                  <span className={styles.updown__label}>Ended</span>
                  <span className={clsx(styles.updown__badge, styles[`updown__badge--${outcome}`])}>
                    {outcome === 'up' ? '▲ Up' : outcome === 'down' ? '▼ Down' : outcome === 'pending' ? 'Resolving…' : 'Refunded'}
                  </span>
                </div>
              ) : (
                <div className={styles.updown__clock} role="timer" aria-live="off" aria-label={`Round ends in ${remainingText(liveEnd - nowS)}`}>
                  {countdownParts(liveEnd - nowS).map((part) => (
                    <span key={part.unit} className={styles.updown__clockPart} aria-hidden="true">
                      <strong>
                        {String(part.value).padStart(2, '0').split('').map((digit, index, digits) => (
                          <CountdownDigit key={digits.length - index} value={digit} />
                        ))}
                      </strong>
                      <small>{part.unit}</small>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {!viewRound && (
              <div
                key={`${market?.id}-${currentEpoch}`}
                className={styles.updown__progress}
                role="progressbar"
                aria-label="Round progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
                aria-valuetext={`${Math.round(progress * 100)}% elapsed, ${remainingText(liveEnd - nowS)} remaining`}
                style={{ '--updown-progress': progress }}
              >
                <span className={styles.updown__progressTraveller} aria-hidden="true">
                  <span className={styles.updown__progressDot} />
                </span>
              </div>
            )}

            {/* Live bets float up the chart's edge while the round is on */}
            <div className={styles.updown__chartWrap}>
              <UpDownChart
                points={points}
                target={target}
                symbol={market.symbol}
                color={coin.color}
                type={chartType}
                lineFrom={(shownStart - 60) * 1000}
                lineTo={viewRound ? shownEnd * 1000 : Infinity}
              />
              {!viewRound && <BetBubbles key={market.id} bets={bets} lyxUsd={lyxUsd} />}
              {viewRound && (
                <button type="button" className={styles.updown__goLive} onClick={() => setViewEpoch(null)}>
                  <span className={styles.updown__goLiveDot} aria-hidden="true" />
                  Go to live market
                  <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
                </button>
              )}
            </div>

            {!viewRound && beforeFirstRound && (
              <p className={styles.updown__note}>This market&apos;s first round starts {roundStartText(liveEnd, duration)}. Bets on it are open now.</p>
            )}

            {pricesDelayed && (
              <p className={clsx(styles.updown__alert, styles['updown__alert--warning'])} role="status">
                <WarningIcon size={16} weight="fill" aria-hidden="true" />
                Prices are delayed: this round has no price to beat yet. If none arrives within {Math.round(postWindow / 60)} minutes of the start, the round
                refunds every bet.
              </p>
            )}

            {!viewRound && mine(liveStake) > 0n && (
              <p className={styles.updown__note}>
                Your bet this round: {liveStake.up > 0n && `${moneyText(liveStake.up, lyxUsd)} on Up`}
                {liveStake.up > 0n && liveStake.down > 0n && ' · '}
                {liveStake.down > 0n && `${moneyText(liveStake.down, lyxUsd)} on Down`}
              </p>
            )}

            <div className={styles.updown__toolbar}>
              <RoundStrip results={results} viewEpoch={viewEpoch} liveStart={liveStart} nextStart={liveEnd} onView={setViewEpoch} />
              <div className={styles.updown__chartTypes} role="group" aria-label="Chart type">
                <button type="button" aria-pressed={chartType === 'line'} title="Line, this round" className={clsx(styles.updown__chartType, chartType === 'line' && styles['updown__chartType--active'])} onClick={() => setChartType('line')}>
                  <ChartLineIcon size={18} />
                </button>
                <button type="button" aria-pressed={chartType === 'candles'} title="Candles, last hour" className={clsx(styles.updown__chartType, chartType === 'candles' && styles['updown__chartType--active'])} onClick={() => setChartType('candles')}>
                  <ChartBarIcon size={18} />
                </button>
              </div>
            </div>
          </Rise>


          <MarketTabs
            contract={ADDRESS}
            chainId={CHAIN_ID}
            market={market}
            bets={bets}
            myEpochs={myEpochs}
            viewer={address}
            now={now}
            explorerUrl={explorerUrl}
            rounds={
              viewRound
                ? [{ key: 'past', label: roundStartText(shownStart, duration), epoch: viewEpoch, round: viewRound }]
                : [
                    { key: 'live', label: `Live · ${roundStartText(liveStart, duration)}`, epoch: currentEpoch, round: live },
                    { key: 'next', label: `Next · ${roundStartText(liveEnd, duration)}`, epoch: nextEpoch, round: next },
                  ]
            }
          />

          <MarketRules
            market={market}
            coinName={coin.name}
            contract={ADDRESS}
            explorerUrl={explorerUrl}
            feeBps={feeBps}
            betLock={betLock}
            pastRound={viewRound ? { epoch: viewEpoch, outcome } : null}
          />
        </div>

        <div className={styles.updown__rail}>
          {viewRound ? (
            /* --- Outcome of the open past round --- */
            <aside className={clsx(styles.updown__card, styles['updown__card--trade'])} aria-label="Round outcome" aria-live="polite">
              {resolving ? (
                <div className={styles.updown__outcome}>
                  <Spinner size={28} />
                  <h2 className={clsx(styles.updown__outcomeTitle, styles['updown__outcomeTitle--pending'])}>Hold on, determining winner…</h2>
                  <p className={styles.updown__muted}>
                    {coin.name} Up or Down · {roundRangeText(shownStart, shownEnd, duration)}
                  </p>
                  <p className={styles.updown__muted}>This round has ended. The result shows here as soon as its closing price is posted onchain.</p>
                </div>
              ) : (
                <div className={styles.updown__outcome}>
                  <span className={clsx(styles.updown__outcomeIcon, styles[`updown__outcomeIcon--${outcome}`])} aria-hidden="true">
                    {outcome === 'void' ? '↺' : '✓'}
                  </span>
                  <h2 className={clsx(styles.updown__outcomeTitle, styles[`updown__outcomeTitle--${outcome}`])}>
                    {outcome === 'void' ? 'Refunded' : `Outcome: ${outcome === 'up' ? 'Up' : 'Down'}`}
                  </h2>
                  <p className={styles.updown__muted}>
                    {coin.name} Up or Down · {roundRangeText(shownStart, shownEnd, duration)}
                  </p>
                  {viewRound.upPool + viewRound.downPool === 0n ? (
                    <p className={styles.updown__muted}>No bets this round.</p>
                  ) : (
                    refundedOf(viewRound) && (
                      <p className={styles.updown__muted}>Bets refunded: {outcome === 'void' ? 'a price was missing' : 'only one side had bets'}.</p>
                    )
                  )}
                </div>
              )}
              <div className={styles.updown__pot}>
                <span className={styles.updown__label}>Pot</span>
                <Amount wei={viewRound.upPool + viewRound.downPool} stack className={styles.updown__potValue} />
              </div>
              <div className={styles.updown__pot}>
                <span className={styles.updown__label}>Up · Down</span>
                <span>
                  {shortMoney(viewRound.upPool, lyxUsd)} · {shortMoney(viewRound.downPool, lyxUsd)}
                </span>
              </div>
              {address && viewResult && <div className={styles.updown__result}>{viewResult}</div>}
              {viewOwed > 0n && (
                <button type="button" className={styles.updown__claim} disabled={Boolean(busy)} onClick={() => claim([BigInt(viewEpoch)], viewOwed)}>
                  {busy === 'Claim' ? busyText('Claiming') : `Claim ${moneyText(viewOwed, lyxUsd)}`}
                </button>
              )}
              <button type="button" className={styles.updown__back} onClick={() => setViewEpoch(null)}>
                Go to live market
              </button>
            </aside>
          ) : (
            /* --- Trade: the next round --- */
            <aside className={clsx(styles.updown__card, styles['updown__card--trade'])} aria-label="Bet on the next round">
              <div className={styles.updown__tradeHead}>
                <CoinLogo symbol={market.symbol} size={44} />
                <div className={styles.updown__tradeTitles}>
                  <span className={styles.updown__muted}>
                    {market.symbol} Up or Down {lengthLabel(duration)}
                  </span>
                  <span className={clsx(styles.updown__tradeSide, side && styles[`updown__tradeSide--${side}`])}>
                    {side === 'up' ? 'Up' : side === 'down' ? 'Down' : 'Pick a side'}
                  </span>
                </div>
              </div>

              <div className={styles.updown__nextHead}>
                <span className={styles.updown__nextTitle}>Next round</span>
                <span className={styles.updown__muted}>
                  {roundRangeText(liveEnd, liveEnd + duration, duration)}
                </span>
                <SegmentedControl
                  label="How to bet"
                  size="sm"
                  className={styles.updown__modeSwitch}
                  options={[
                    { value: 'custom', label: 'Custom' },
                    { value: 'tap', label: '1-Tap' },
                  ]}
                  value={tradeMode}
                  onChange={chooseTradeMode}
                />
              </div>

              <div className={styles.updown__pot}>
                <span className={styles.updown__label}>Pot</span>
                <Amount wei={potWei} stack className={styles.updown__potValue} />
              </div>

              <div className={styles.updown__sides}>
                {['up', 'down'].map((key) => {
                  const multiple = payout(key === 'up')
                  // This side's share of the pot so far: where the crowd leans, and why the other side pays more
                  const share = potWei > 0n ? Math.round((Number(key === 'up' ? next.upPool : next.downPool) / Number(potWei)) * 100) : null
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={side === key}
                      className={clsx(styles.updown__side, styles[`updown__side--${key}`], side === key && styles['updown__side--picked'])}
                      onClick={() => setSide(key)}
                    >
                      <span className={styles.updown__sideTop}>
                        <span className={styles.updown__sideName}>{key === 'up' ? '▲ Up' : '▼ Down'}</span>
                        {share !== null && <span className={styles.updown__share}>{share}%</span>}
                      </span>
                      <span className={styles.updown__multiple}>
                        {multiple ? `${multiple.toFixed(2)}x · wins ${shortMoney(parseEther(((stakeWei ? Number(formatEther(stakeWei)) : 1) * multiple).toFixed(6)), lyxUsd)}` : 'No bets against yet'}
                      </span>
                    </button>
                  )
                })}
              </div>

              {tradeMode === 'tap' ? (
                <div className={styles.updown__oneTap}>
                  <span className={styles.updown__label}>One-tap buy</span>
                  <div className={styles.updown__tiles}>
                    {oneTap.map((tile) => (
                      <button
                        key={tile.value}
                        type="button"
                        className={styles.updown__tile}
                        disabled={!bettingOpen || side === null || tile.tooSmall || Boolean(busy)}
                        onClick={() => tapBet(tile)}
                      >
                        <strong>{busy === 'Bet' && tapped === tile.value ? <Spinner size={18} /> : tile.label}</strong>
                        <small>
                          {tile.tooSmall ? 'Below minimum' : tile.win ? (
                            <>
                              win <b>{tile.win}</b>
                            </>
                          ) : side === null ? 'Pick a side' : 'No bets against'}
                        </small>
                      </button>
                    ))}
                  </div>
                  <p className={styles.updown__muted}>
                    {busy === 'Bet' ? busyText('Placing your bet') : !bettingOpen ? `Opens in ${remainingText(liveEnd - nowS)}` : side === null ? 'Pick Up or Down, then tap an amount to bet.' : 'Tap an amount to bet it right away.'}
                  </p>
                </div>
              ) : (
                <>
                <label className={styles.updown__amount}>
                  <span className={styles.updown__label}>Amount</span>
                  <span className={styles.updown__amountField}>
                    {usdEntry && <span className={styles.updown__amountUnit}>$</span>}
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={amount}
                      aria-label={usdEntry ? 'Amount in dollars' : 'Amount in LYX'}
                      onChange={(event) => setAmount(event.target.value)}
                    />
                    {!usdEntry && <span>LYX</span>}
                  </span>
                  {/* Bets are LYX onchain; this is what that is in dollars right now */}
                  {stakeWei && usdEntry ? <span className={styles.updown__usdHint}>≈ {lyxText(stakeWei)}</span> : null}
                </label>
                <div className={styles.updown__presets}>
                  {PRESETS.map((preset) => (
                    <button key={preset} type="button" className={clsx(styles.updown__preset, amount === preset && styles['updown__preset--active'])} onClick={() => setAmount(preset)}>
                      {usdEntry ? `$${preset}` : preset}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className={clsx(styles.updown__submit, side && styles[`updown__submit--${side}`])}
                  disabled={!bettingOpen || side === null || !stakeWei || tooSmall || Boolean(busy)}
                  onClick={() => placeBet()}
                >
                  {busy === 'Bet' ? (
                    busyText('Placing your bet')
                  ) : !bettingOpen ? (
                    `Opens in ${remainingText(liveEnd - nowS)}`
                  ) : tooSmall ? (
                    `Minimum ${moneyText(market.minBet, lyxUsd)}`
                  ) : side === null ? (
                    'Pick Up or Down'
                  ) : (
                    `Bet ${shortMoney(stakeWei, lyxUsd)} on ${side === 'up' ? 'Up' : 'Down'}`
                  )}
                </button>
                </>
              )}
              <p className={styles.updown__fine}>
                Betting closes {betLock}s before the round starts · {feeBps / 100}% fee from the pot
              </p>

              {mine(nextStake) > 0n && (
                <p className={styles.updown__note}>
                  Your bet: {nextStake.up > 0n && `${moneyText(nextStake.up, lyxUsd)} on Up`}
                  {nextStake.up > 0n && nextStake.down > 0n && ' · '}
                  {nextStake.down > 0n && `${moneyText(nextStake.down, lyxUsd)} on Down`}
                </p>
              )}

              {owed > 0n && (
                <div className={styles.updown__winnings}>
                  <span>You have winnings to collect</span>
                  <button type="button" className={styles.updown__claim} disabled={Boolean(busy)} onClick={() => claim(myEpochs, owed)}>
                    {busy === 'Claim' ? busyText('Claiming') : `Claim ${moneyText(owed, lyxUsd)}`}
                  </button>
                </div>
              )}
            </aside>
          )}

          <MarketsList markets={markets} nextRounds={nextRounds} selectedId={market.id} onSelect={selectMarket} />
          <BiggestWins wins={wins} symbol={market.symbol} />
        </div>
      </div>

    </section>
  )
}
