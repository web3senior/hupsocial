'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatUnits, parseEther, parseUnits, zeroAddress } from 'viem'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { ArrowsDownUpIcon, ArrowsLeftRightIcon, CaretDownIcon, GearSixIcon, LightningIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import InfoHint from '@/components/ui/InfoHint'
import NativePopover from '@/components/ui/NativePopover'
import { Spinner } from '@/components/Loading'
import { WalletConnectDialog } from '@/components/ConnectWallet'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { useDebounced } from '@/hooks/launchpad/useDebounced'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { formatAmount, formatBps, formatEth } from '@/lib/launchpad/format'
import { chainEntryMarketCap, chainPositions, chainProfit, positionValue } from '@/lib/launchpad/position'
import { quoteSwap } from '@/lib/launchpad/market'
import { isNativePair } from '@/config/launchpadStocks'
import { pairUsd } from '@/lib/launchpad/pairs'
import { launchTotalSupply, minimumOut, poolKey } from '@/lib/launchpad/protocol'
import { parseInstantPresets, readInstantPresets, saveInstantPresets, subscribeInstantPresets } from '@/lib/launchpad/instantPresets'
import TradeReviewDialog from './TradeReviewDialog'
import styles from './Ticket.module.scss'

const SLIPPAGES = [0.5, 1, 2, 5] // percent
// How often an open ticket re-quotes its amount and re-reads the position, as the markets and balances refresh
const QUOTE_REFRESH_MS = 15_000
const SLIPPAGE_KEY = 'hup_launchpad_slippage'
const PERCENTS = [25, 50, 100]
// Left in the wallet on a 100% ETH buy, so the swap itself can still pay for gas
const GAS_RESERVE = parseEther('0.0003')
const E18 = 10n ** 18n
const TRADING_FEE_BPS = 100n
const UNITS = ['usd', 'pair', 'coin']

// The trader's slippage, kept per browser; a storage that cannot be read falls back to 1%
const slippageListeners = new Set()
const readSlippage = () => {
  try {
    const stored = Number(window.localStorage.getItem(SLIPPAGE_KEY))
    return SLIPPAGES.includes(stored) ? stored : 1
  } catch {
    return 1
  }
}
const writeSlippage = (value) => {
  try {
    window.localStorage.setItem(SLIPPAGE_KEY, String(value))
  } catch {
    // Storage blocked: the choice lasts until the page reloads
  }
  slippageListeners.forEach((listener) => listener())
}
// Whether the trader picked a slippage, or the 1% default applies
const hasStoredSlippage = () => {
  try {
    return SLIPPAGES.includes(Number(window.localStorage.getItem(SLIPPAGE_KEY)))
  } catch {
    return false
  }
}
const subscribeSlippage = (listener) => {
  slippageListeners.add(listener)
  return () => slippageListeners.delete(listener)
}

const parseAmount = (value, decimals) => {
  try {
    const amount = parseUnits(value || '0', decimals)
    return amount > 0n ? amount : null
  } catch {
    return null
  }
}

// A float amount in base units; toFixed keeps parseUnits away from exponent notation
const toBase = (whole, decimals) => (Number.isFinite(whole) && whole > 0 ? parseUnits(whole.toFixed(Math.min(decimals, 18)), decimals) : 0n)

// What the field takes back after a unit switch or a percentage: six significant digits, never
// exponent notation (the field refuses an "e")
const fieldDigits = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 6 })
const fieldText = (base, decimals) => fieldDigits.format(Number(formatUnits(base, decimals)))

const usdFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const usdSmall = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumSignificantDigits: 3 })
const formatUsd = (value) => (value == null ? '—' : value > 0 && value < 1 ? usdSmall.format(value) : usdFormat.format(value))
const roiFormat = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' })
const capFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })

/**
 * Buy or sell on one chain's market, through Uniswap's UniversalRouter. Laid out as a ticket:
 * the side as one track, the amount in its own well, the terms as
 * a list, then the button. The chain is the page's: picking one in the chart picks it here.
 * Each chain trades against its own pair: buys spend ETH or that chain's stock.
 *
 * The amount can be typed in dollars (the default), in the pair or in the coin, on either side. It
 * becomes what the trade spends at the market's spot price; the quote then says exactly what comes
 * back.
 */
export default function SwapCard({ launch, markets, balances, trades, transfers, chainKey, onChainChange, onDone, onRefresh }) {
  const connectRef = useRef(null)
  const settingsRef = useRef(null)
  const presetsRef = useRef(null)
  const presetRaw = useSyncExternalStore(subscribeInstantPresets, readInstantPresets, () => null)
  const { buy: instantBuys, sell: instantSells } = useMemo(() => parseInstantPresets(presetRaw), [presetRaw])
  const [presetError, setPresetError] = useState('')
  const [presetDraft, setPresetDraft] = useState(['25', '100', '250'])
  const { address } = useEvmWallet()
  const { data: usdPrices } = usePairPrices()
  const slippage = useSyncExternalStore(subscribeSlippage, readSlippage, () => 1)
  const slippageCustom = useSyncExternalStore(subscribeSlippage, hasStoredSlippage, () => false)
  const live = LAUNCH_CHAIN_KEYS.filter((key) => markets?.[key]?.launched)
  const [side, setSide] = useState('buy')
  const [unit, setUnit] = useState('usd')
  const [value, setValue] = useState('')

  // The position re-reads on one clock: a ring counts down each cycle, the spinner shows the read
  const [positionInCoins, setPositionInCoins] = useState(false)
  // The trade's terms: the headline rows always, the rest when "You'd receive" is opened
  const [termsOpen, setTermsOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [cycle, setCycle] = useState(0)
  const refreshingRef = useRef(false)
  // The page hands a new callback every render; the clock must not restart with each one
  const onRefreshRef = useRef(onRefresh)
  useEffect(() => {
    onRefreshRef.current = onRefresh
  }, [onRefresh])
  const refreshPosition = useCallback(async () => {
    if (refreshingRef.current || !onRefreshRef.current) return
    refreshingRef.current = true
    setRefreshing(true)
    try {
      await onRefreshRef.current()
    } catch {
      // A failed read keeps the last figures; the next cycle tries again
    } finally {
      refreshingRef.current = false
      setRefreshing(false)
      setCycle((current) => current + 1)
    }
  }, [])
  useEffect(() => {
    if (!address) return undefined
    const timer = setTimeout(refreshPosition, QUOTE_REFRESH_MS)
    return () => clearTimeout(timer)
  }, [address, cycle, refreshPosition])

  const key = chainKey && live.includes(chainKey) ? chainKey : live[0]
  const network = key ? LAUNCH_CHAINS[key] : null
  const market = key ? markets[key] : null
  const pair = market?.pair ?? null
  const pool = pair ? poolKey(launch.token, pair.address, launch.factory) : null
  const buy = side === 'buy'
  const pairDecimals = pair?.decimals ?? 18

  // Spot conversions: priceX18 is whole pair units per whole coin, scaled by 1e18
  const priceX18 = market?.pairPrice ? BigInt(market.pairPrice) : 0n
  const pairUsdPrice = pair ? pairUsd(pair, usdPrices) : null
  const hasUsd = pairUsdPrice > 0
  const units = hasUsd ? UNITS : UNITS.filter((item) => item !== 'usd')
  const shownUnit = units.includes(unit) ? unit : 'pair'
  const pairScale = 10n ** BigInt(pairDecimals)
  const coinsToPair = (coins) => (coins * priceX18 * pairScale) / (E18 * E18)
  const pairToCoins = (amount) => (priceX18 > 0n ? (amount * E18 * E18) / (priceX18 * pairScale) : 0n)
  const pairToUsd = (amount) => (hasUsd ? Number(formatUnits(amount, pairDecimals)) * pairUsdPrice : null)
  const usdToPair = (dollars) => (hasUsd ? toBase(dollars / pairUsdPrice, pairDecimals) : 0n)

  // The typed amount, as the pair it is worth
  const typedPair = (() => {
    if (shownUnit === 'usd') return Number(value) > 0 ? usdToPair(Number(value)) : 0n
    if (shownUnit === 'pair') return parseAmount(value, pairDecimals) ?? 0n
    return coinsToPair(parseAmount(value, 18) ?? 0n)
  })()
  // What the trade spends: the pair on a buy, the coin on a sell (typed coins are taken as typed)
  const spendCoins = shownUnit === 'coin' ? (parseAmount(value, 18) ?? 0n) : pairToCoins(typedPair)
  const amount = (buy ? typedPair : spendCoins) || null
  const spentPair = buy ? typedPair : coinsToPair(spendCoins)
  const spentCoins = buy ? pairToCoins(typedPair) : spendCoins

  // Quotes trail typing by a beat; SWR keys them, so a slower answer never overwrites a newer one
  const settled = useDebounced(amount)
  // Re-quoted on a timer too, so a ticket left open follows the price (and the position beside it)
  const { data: quote } = useSWR(
    key && settled ? ['quote', key, launch.token, pair.address, buy, settled.toString()] : null,
    () => quoteSwap(key, launch.token, buy, settled, pool).catch((error) => ({ error: error.shortMessage || 'No quote for that amount' })),
    { refreshInterval: QUOTE_REFRESH_MS },
  )
  const amountOut = quote?.amountOut && settled === amount ? quote.amountOut : null

  const held = balances?.[key]
  const heldIn = held ? (buy ? held.pair : held.balance) : null
  const insufficient = held && amount && heldIn < amount

  /** Writes a spend (what the trade spends) into the field, in `nextUnit`. */
  const fillWith = (spend, nextUnit = shownUnit) => {
    if (!spend || spend <= 0n) return setValue('')
    const asPair = buy ? spend : coinsToPair(spend)
    if (nextUnit === 'usd') setValue(String(Number(pairToUsd(asPair).toFixed(2))))
    else if (nextUnit === 'pair') setValue(fieldText(asPair, pairDecimals))
    // A full sell in coins keeps every unit, so 100% leaves no dust behind
    else if (!buy && spend === heldIn) setValue(formatUnits(spend, 18))
    else setValue(fieldText(buy ? pairToCoins(spend) : spend, 18))
  }

  // The same spend, restated: switching the unit never changes the trade
  const cycleUnit = () => {
    const next = units[(units.indexOf(shownUnit) + 1) % units.length]
    if (amount) fillWith(amount, next)
    setUnit(next)
  }

  // The gas coin also pays the gas, so a full buy in it leaves a little behind
  const fillPercent = (percent) => {
    if (!heldIn) return
    const spendable = buy && isNativePair(pair) && percent === 100 ? (heldIn > GAS_RESERVE ? heldIn - GAS_RESERVE : 0n) : heldIn
    fillWith((spendable * BigInt(percent)) / 100n)
  }

  // Every trade goes through the review dialog: the main button opens it at the review, an
  // instant preset straight at the wallet steps
  const [review, setReview] = useState(null)
  const submit = (spend = amount, instant = false) => {
    if (!address) return connectRef.current?.open()
    if (!spend || spend <= 0n || review) return
    setReview({ spend, buy, instant, id: Date.now() })
  }

  if (!live.length) {
    return (
      <section className={styles.ticket}>
        <h2 className={styles.ticket__header}>Trade</h2>
        <p className={styles.ticket__note}>Trading opens once the coin is live on a chain.</p>
      </section>
    )
  }

  const unitLabel = { usd: 'USD', pair: pair.symbol, coin: launch.symbol }
  const error = insufficient ? 'More than you hold on this chain' : quote?.error
  const coinText = (wei) => `${formatAmount(wei)} ${launch.symbol}`
  const pairText = (base) => `${formatAmount(base, { decimals: pairDecimals })} ${pair.symbol}`
  const outText = (wei) => (buy ? coinText(wei) : pairText(wei))
  const unitText = { usd: formatUsd(pairToUsd(spentPair)), pair: pairText(spentPair), coin: coinText(spentCoins) }
  // The units the field is not showing: one beside the amount, one below it
  const [sideUnit, belowUnit] = units.filter((item) => item !== shownUnit)

  // Measured against the spot price after the 1% fee, so the fee is not counted twice
  const spotOut = amount ? ((buy ? spentCoins : spentPair) * (10000n - TRADING_FEE_BPS)) / 10000n : 0n
  const impactBps = amountOut && spotOut > 0n ? Math.max(0, Number(((spotOut - amountOut) * 10000n) / spotOut)) : null
  const coinsMoved = buy ? (amountOut ?? spentCoins) : amount
  const supplyBps = coinsMoved ? Number((coinsMoved * 10000n) / launchTotalSupply(launch)) : null
  const heldUsd = heldIn != null ? pairToUsd(buy ? heldIn : coinsToPair(heldIn)) : null
  const submitAmount = amount ? (shownUnit === 'usd' ? formatUsd(Number(value)) : unitText[shownUnit]) : `$${launch.symbol}`

  // The connected wallet's position on the chain being traded: every chain is its own market, so
  // its coins there (read live) at that chain's price, against the trades it made there and the
  // cost of the coins it bridged in or out through Hup
  const positions = chainPositions(trades, transfers, address)
  const myCoins = { [key]: balances?.[key]?.balance ?? 0n }
  const heldCoins = myCoins[key]
  const positionWei = positionValue(myCoins, markets)
  const mine = positions.chains[key]
  const result = chainProfit(positionWei, mine)
  const ethUsd = usdPrices?.[zeroAddress]
  const ethMoney = (wei) => {
    const size = wei < 0n ? -wei : wei
    return ethUsd > 0 ? formatUsd(Number(formatUnits(size, 18)) * ethUsd) : formatEth(size)
  }
  const showPosition = Boolean(address) && (heldCoins > 0n || Boolean(result))
  const entryCap = chainEntryMarketCap(mine, launchTotalSupply(launch))
  // Across every chain: coins on each chain at its own price, plus coins still crossing a bridge at
  // the destination's price, against every trade's cost (bridges only move cost between chains)
  const allCoins = Object.fromEntries(Object.entries(balances ?? {}).map(([chain, held]) => [chain, held.balance ?? 0n]))
  const rows = Object.values(positions.chains)
  const transitValue = positionValue(
    positions.transit.reduce((sum, item) => ({ ...sum, [item.chainKey]: (sum[item.chainKey] ?? 0n) + item.coins }), {}),
    markets,
  )
  const allProfit =
    positionValue(allCoins, markets) +
    transitValue +
    rows.reduce((sum, row) => sum + row.sold + row.costOut - row.bought - row.costIn, 0n) -
    positions.transit.reduce((sum, item) => sum + item.cost, 0n)
  const allResult = rows.length ? { profit: allProfit, roi: positions.bought > 0n ? Number((allProfit * 1_000_000n) / positions.bought) / 1_000_000 : null } : null
  const chainsTouched = new Set([
    ...Object.entries(allCoins).filter(([, coins]) => coins > 0n).map(([chain]) => chain),
    ...Object.keys(positions.chains),
    ...positions.transit.map((item) => item.chainKey),
  ])
  const showAll = Boolean(allResult) && chainsTouched.size > 1
  const bridgingCoins = positions.transit.reduce((sum, item) => sum + item.coins, 0n)
  // Chains the total could not read: a failed balance, or coins held there with no price to value them
  const unread = LAUNCH_CHAIN_KEYS.filter(
    (chain) => balances?.[chain]?.failed || ((allCoins[chain] > 0n || positions.transit.some((item) => item.chainKey === chain)) && !(markets?.[chain]?.price > 0n)),
  )
  const capText = (wei) => (ethUsd > 0 ? capFormat.format(Number(formatUnits(wei, 18)) * ethUsd) : formatEth(wei))

  return (
    <section className={styles.ticket}>
      <header className={styles.ticket__header}>
        <ArrowsLeftRightIcon size={16} aria-hidden="true" />
        <h2>Trade on {network.name}</h2>
        <InfoHint label="how trading works">
          Each chain has its own Uniswap v4 market for {launch.symbol}, at the same address. A trade here moves this chain&rsquo;s price only; move coins
          between chains over CCIP with the card below.
        </InfoHint>
      </header>

      {live.length > 1 && (
        <div className={clsx(styles.ticket__chains, live.length > 3 && styles['ticket__chains--compact'])} role="tablist" aria-label="Chain">
          {live.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={item === key}
              aria-label={LAUNCH_CHAINS[item].shortName}
              title={LAUNCH_CHAINS[item].shortName}
              onClick={() => onChainChange(item)}
            >
              <img src={LAUNCH_CHAINS[item].iconUrl} alt="" width={16} height={16} />
              <span>{LAUNCH_CHAINS[item].shortName}</span>
            </button>
          ))}
        </div>
      )}

      <div className={styles.ticket__sideRow}>
        <div className={styles.ticket__tabs} role="tablist" aria-label="Side">
          {['buy', 'sell'].map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={side === item}
              onClick={() => {
                setSide(item)
                setValue('')
              }}
            >
              {item === 'buy' ? 'Buy' : 'Sell'}
            </button>
          ))}
        </div>
        <NativePopover
          ref={settingsRef}
          placement="bottom-end"
          className={styles.ticket__settings}
          trigger={
            <button type="button" className={styles.ticket__gear} aria-label={`Max slippage ${slippage}%`} title="Max slippage">
              <GearSixIcon size={18} aria-hidden="true" />
            </button>
          }
        >
          <p className={styles.ticket__settingsTitle}>Max slippage</p>
          <div className={styles.ticket__tabs} role="radiogroup" aria-label="Max slippage">
            {SLIPPAGES.map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={slippage === item}
                onClick={() => {
                  writeSlippage(item)
                  settingsRef.current?.close()
                }}
              >
                {item}%
              </button>
            ))}
          </div>
        </NativePopover>
      </div>

      <div className={clsx(styles.ticket__field, error && styles['ticket__field--error'])}>
        <span className={styles.ticket__fieldRow}>
          {shownUnit === 'usd' && (
            <span className={styles.ticket__prefix} aria-hidden="true">
              $
            </span>
          )}
          <input
            className={styles.ticket__amount}
            value={value}
            inputMode="decimal"
            placeholder="0.00"
            aria-label={`${buy ? 'Amount to spend' : 'Amount to sell'} in ${unitLabel[shownUnit]}`}
            onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))}
          />
          {amount && sideUnit && <span className={styles.ticket__hint}>≈ {unitText[sideUnit]}</span>}
          <button type="button" className={styles.ticket__unit} onClick={cycleUnit} aria-label={`Amount in ${unitLabel[shownUnit]}, switch unit`}>
            {unitLabel[shownUnit]}
            <ArrowsDownUpIcon size={14} aria-hidden="true" />
          </button>
        </span>
      </div>
      {amount && belowUnit && <p className={styles.ticket__below}>≈ {unitText[belowUnit]}</p>}

      {heldIn != null && (
        <>
          <div className={styles.ticket__percents}>
            {PERCENTS.map((percent) => (
              <button key={percent} type="button" disabled={!heldIn} onClick={() => fillPercent(percent)}>
                {percent}%
              </button>
            ))}
          </div>
          <p className={styles.ticket__balance}>
            <span className={styles.ticket__chain}>
              <img src={network.iconUrl} alt="" width={14} height={14} />
              {buy ? pairText(heldIn) : coinText(heldIn)}
              {heldUsd != null && <small>≈ {formatUsd(heldUsd)}</small>}
            </span>
            <button type="button" className={styles.ticket__link} disabled={!heldIn} onClick={() => fillPercent(100)}>
              Max
            </button>
          </p>
        </>
      )}

      {error && <p className={clsx(styles.ticket__note, styles['ticket__note--warn'])}>{error}</p>}

      <dl id="ticket-terms" className={styles.ticket__terms}>
        <div>
          <dt>You&rsquo;d receive</dt>
          <dd>
            <button
              type="button"
              className={styles.ticket__disclosure}
              aria-expanded={termsOpen}
              aria-controls="ticket-terms"
              aria-label={termsOpen ? 'Hide the trade details' : 'Show the trade details'}
              onClick={() => setTermsOpen((current) => !current)}
            >
              {amountOut ? `≈ ${outText(amountOut)}` : '—'}
              <CaretDownIcon size={14} aria-hidden="true" className={clsx(styles.ticket__caret, termsOpen && styles['ticket__caret--open'])} />
            </button>
          </dd>
        </div>
        <div>
          <dt>% of supply</dt>
          <dd>{supplyBps != null ? formatBps(supplyBps) : '—'}</dd>
        </div>
        <div>
          <dt>Price impact</dt>
          <dd className={clsx(impactBps >= 500 && styles.ticket__warn)}>{impactBps == null ? '—' : impactBps > 0 ? `-${formatBps(impactBps)}` : formatBps(0)}</dd>
        </div>
        <div>
          <dt>Trading fee</dt>
          <dd>
            1% <small>· set at launch</small>
          </dd>
        </div>
        {termsOpen && (
          <>
            <div>
              <dt>Min received</dt>
              <dd>{amountOut ? outText(minimumOut(amountOut, slippage)) : '—'}</dd>
            </div>
            <div>
              <dt>Value</dt>
              <dd>{amountOut && hasUsd ? formatUsd(pairToUsd(buy ? coinsToPair(amountOut) : amountOut)) : '—'}</dd>
            </div>
            <div>
              <dt>Max slippage</dt>
              <dd>{slippage}%</dd>
            </div>
            <div>
              <dt>Market</dt>
              <dd className={styles.ticket__chain}>
                <img src={network.iconUrl} alt="" width={14} height={14} />
                Uniswap v4 on {network.shortName} · {pair.symbol}
              </dd>
            </div>
            <div>
              <dt>Quote</dt>
              <dd title={`Re-quoted every ${QUOTE_REFRESH_MS / 1000} seconds`}>{amountOut ? 'Live' : '—'}</dd>
            </div>
          </>
        )}
      </dl>

      <button type="button" className={styles.ticket__submit} disabled={Boolean(review) || (address && (!amountOut || insufficient))} onClick={() => submit()}>
        {review ? <Spinner size={16} color="currentColor" label="Trading" /> : !address ? 'Connect a wallet' : `${buy ? 'Buy' : 'Sell'} ${submitAmount} on ${network.shortName}`}
      </button>

      <div className={styles.ticket__instant} role="group" aria-label={`Instant ${buy ? 'buy' : 'sell'}`}>
        {(buy ? instantBuys : instantSells).map((preset, index) => (
          <button
            key={index}
            type="button"
            className={clsx(styles.ticket__instantAmount, !buy && styles['ticket__instantAmount--sell'])}
            disabled={Boolean(review) || (buy ? !hasUsd : address && !heldIn)}
            title={`Instant ${buy ? `buy $${preset}` : `sell ${preset}%`} on ${network.shortName}`}
            onClick={() => submit(buy ? usdToPair(preset) : ((heldIn ?? 0n) * BigInt(preset)) / 100n, true)}
          >
            <LightningIcon size={12} aria-hidden="true" />
            {buy ? `$${preset}` : `${preset}%`}
          </button>
        ))}
        <NativePopover
          ref={presetsRef}
          placement="top-end"
          className={styles.ticket__presetEditor}
          onBeforeToggle={(event) => {
            if (event.newState === 'open') {
              setPresetDraft((buy ? instantBuys : instantSells).map(String))
              setPresetError('')
            }
          }}
          trigger={<button type="button" className={styles.ticket__editPresets} aria-label={`Edit instant ${buy ? 'buy' : 'sell'} amounts`} disabled={Boolean(review)}><PencilSimpleIcon size={16} aria-hidden="true" /></button>}
        >
          <form onSubmit={(event) => {
            event.preventDefault()
            const values = presetDraft.map(Number)
            try {
              saveInstantPresets(buy ? 'buy' : 'sell', values)
              presetsRef.current?.close()
            } catch (error) {
              setPresetError(error.message)
            }
          }}>
            <strong>Instant {buy ? 'buy amounts (USD)' : 'sell percentages'}</strong>
            {presetDraft.map((value, index) => (
              <label key={index}>
                Preset {index + 1}
                <input type="number" required min={buy ? '0.01' : '1'} max={buy ? 1_000_000 : 100} step={buy ? '0.01' : '1'} value={value} onChange={(event) => setPresetDraft((current) => current.map((item, i) => i === index ? event.target.value : item))} />
              </label>
            ))}
            <button type="submit">Save presets</button>
            {presetError && <p role="alert">{presetError}</p>}
          </form>
        </NativePopover>
      </div>

      {showPosition && (
        <section className={styles.ticket__position} aria-label={`Your position on ${network.name}`}>
          <div className={styles.ticket__positionRow}>
            <span className={styles.ticket__positionLabel}>
              <img src={network.iconUrl} alt={network.name} title={`Your position on ${network.name}`} width={14} height={14} />
              Position
              <button
                type="button"
                className={styles.ticket__iconButton}
                aria-label={positionInCoins ? 'Show the position in USD' : `Show the position in ${launch.symbol}`}
                onClick={() => setPositionInCoins((current) => !current)}
              >
                <ArrowsLeftRightIcon size={13} aria-hidden="true" />
              </button>
            </span>
            <span className={styles.ticket__positionLabel}>
              Profit
              <InfoHint label="How profit is counted">
                On this chain only, since every chain is its own market: what your coins here are worth now, plus what selling here brought in, less what buying here cost. Coins you bridged through Hup carry their average cost with them, so bridging alone neither gains nor loses. Coins received by plain transfer, or bridged outside Hup, have no cost behind them here.
              </InfoHint>
              <button
                type="button"
                className={styles.ticket__ring}
                disabled={refreshing}
                aria-label="Refresh your position"
                title={`Refreshes every ${QUOTE_REFRESH_MS / 1000} seconds`}
                onClick={refreshPosition}
              >
                {refreshing ? (
                  <Spinner size={16} color="currentColor" label="Refreshing your position" />
                ) : (
                  <svg key={cycle} viewBox="0 0 20 20" width={16} height={16} aria-hidden="true">
                    <circle className={styles.ticket__ringTrack} cx="10" cy="10" r="8" />
                    <circle className={styles.ticket__ringProgress} cx="10" cy="10" r="8" pathLength="100" style={{ animationDuration: `${QUOTE_REFRESH_MS}ms` }} />
                  </svg>
                )}
              </button>
            </span>
          </div>

          <div className={styles.ticket__positionRow}>
            <span className={styles.ticket__positionValue}>
              {heldCoins > 0n ? (positionInCoins ? coinText(heldCoins) : ethMoney(positionWei)) : ethMoney(0n)}
              <span className={clsx(styles.ticket__holding, heldCoins === 0n && styles['ticket__holding--closed'])}>{heldCoins > 0n ? 'Holding' : 'Closed'}</span>
            </span>
            <span className={clsx(styles.ticket__positionValue, result && (result.profit >= 0n ? styles['ticket__profit--up'] : styles['ticket__profit--down']))}>
              {result ? (
                <>
                  {result.profit >= 0n ? '+' : '−'}
                  {ethMoney(result.profit)}
                  {result.roi != null && <small>{roiFormat.format(result.roi)}</small>}
                </>
              ) : (
                '—'
              )}
            </span>
          </div>

          <div className={clsx(styles.ticket__positionRow, styles.ticket__positionMeta)}>
            {mine?.costIn > 0n ? (
              <span title="What buying here cost, plus the cost of the coins you bridged in">
                Cost <b>{ethMoney(result.cost)}</b>
              </span>
            ) : (
              <span>
                Spent <b>{mine?.bought > 0n ? ethMoney(mine.bought) : '—'}</b>
              </span>
            )}
            <span>
              Avg entry <b>{entryCap != null ? `${capText(entryCap)} MC` : '—'}</b>
            </span>
          </div>

          {showAll && (
            <div className={clsx(styles.ticket__positionRow, styles.ticket__positionMeta)} title="Coins bridged between chains count their cost here, so this is the profit to go by">
              <span>
                All chains
                {bridgingCoins > 0n && <span title="Coins still crossing a bridge, valued at the destination's price"> · {coinText(bridgingCoins)} bridging</span>}
              </span>
              <b className={allResult.profit >= 0n ? styles['ticket__profit--up'] : styles['ticket__profit--down']}>
                {allResult.profit >= 0n ? '+' : '−'}
                {ethMoney(allResult.profit)}
                {allResult.roi != null && ` · ${roiFormat.format(allResult.roi)}`}
              </b>
            </div>
          )}

          {showAll && unread.length > 0 && (
            <p className={clsx(styles.ticket__note, styles['ticket__note--warn'])} role="status">
              Couldn&apos;t read {unread.map((chain) => LAUNCH_CHAINS[chain]?.name ?? chain).join(', ')}, so the total leaves {unread.length === 1 ? 'it' : 'them'} out. It retries on the next refresh.
            </p>
          )}
        </section>
      )}

      {review && (
        <TradeReviewDialog
          key={review.id}
          launch={launch}
          network={network}
          chainKey={key}
          pair={pair}
          pool={pool}
          buy={review.buy}
          spend={review.spend}
          slippage={slippage}
          slippageCustom={slippageCustom}
          address={address}
          pairUsd={pairUsdPrice}
          ethUsd={ethUsd}
          priceX18={priceX18}
          autoStart={review.instant}
          onDone={() => {
            setValue('')
            onDone()
          }}
          onExited={() => setReview(null)}
        />
      )}

      <WalletConnectDialog ref={connectRef} />
    </section>
  )
}
