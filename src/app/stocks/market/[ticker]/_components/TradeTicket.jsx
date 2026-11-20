'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import { erc20Abi, formatUnits, parseUnits } from 'viem'
import { useBalance, useReadContract } from 'wagmi'
import { ArrowSquareOutIcon, CheckCircleIcon, GearSixIcon, XIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import NativeDialog from '@/components/ui/NativeDialog'
import NativePopover from '@/components/ui/NativePopover'
import { NATIVE_TOKEN, STOCK_ISSUERS } from '@/config/stocks'
import { appChains } from '@/config/contracts'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { useStockQuote } from '@/hooks/stocks/useStockQuote'
import { TRADE_STEPS, useStockTrade } from '@/hooks/stocks/useStockTrade'
import { openConnect } from '@/lib/connectDialog'
import { mutate } from 'swr'
import styles from './TradeTicket.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
const shares = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })
const coins = shares
const MIN_TRADE_USD = 2
const BUY_PRESETS = [25, 100, 250]
// Paying with the native coin, the quick picks are shares of what the wallet can spend
const NATIVE_PERCENTS = [25, 50, 100]
const SELL_PERCENTS = [25, 50, 100]
const SLIPPAGES = [0.5, 1, 2] // percent
// How far the quote may sit from the market price before the ticket speaks up: a warning past the
// first, and past the second the trader must tick that they accept it before reviewing. Thin pools
// (a stock with little liquidity on one chain) can quote 40% below market on a few dollars.
const IMPACT_WARN = 0.03
const IMPACT_CONFIRM = 0.15
const signedPercent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' })

// --- Per-browser settings: slippage, and the one-time eligibility confirmation ---

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
const SLIPPAGE_KEY = `${prefix}stock_slippage`
const ELIGIBLE_KEY = `${prefix}stock_eligible_v1`
const listeners = new Set()
const notify = () => listeners.forEach((listener) => listener())
const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const read = (key) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key, value) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage blocked: the choice holds for this visit through the in-memory fallback below
  }
  memory[key] = value
  notify()
}
const memory = {}
const readSlippage = () => {
  const value = Number(read(SLIPPAGE_KEY) ?? memory[SLIPPAGE_KEY])
  return SLIPPAGES.includes(value) ? value : 1
}
const readEligible = () => (read(ELIGIBLE_KEY) ?? memory[ELIGIBLE_KEY]) === 'yes'

/** A typed amount as base units, cut to the token's decimals rather than rounded; null when not a number. */
const toUnits = (text, decimals) => {
  const [whole, fraction = ''] = String(text).split('.')
  try {
    return parseUnits(fraction ? `${whole || '0'}.${fraction.slice(0, decimals)}` : whole || '0', decimals)
  } catch {
    return null
  }
}

// The server reads the receipt before recording a trade; its RPC can trail the wallet's by a few
// seconds, so a "not found yet" is retried rather than lost
const RECORD_TRIES = 4
const RECORD_GAP_MS = 3000
const recordTrade = async (trade) => {
  for (let attempt = 0; attempt < RECORD_TRIES; attempt++) {
    const response = await fetch('/api/v1/stocks/trades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(trade),
    }).catch(() => null)
    if (response?.ok) return true
    if (response && response.status !== 404 && response.status < 500) return false
    await new Promise((resolve) => setTimeout(resolve, RECORD_GAP_MS))
  }
  return false
}

const explorerTx = (chainId, hash) => {
  const base = appChains.find((chain) => chain.id === chainId)?.blockExplorers?.default?.url
  return base ? `${base.replace(/\/$/, '')}/tx/${hash}` : null
}

/** The trade as one line of figures: label on the left, value on the right. */
function Figure({ label, children, strong = false }) {
  return (
    <div className={clsx(styles.figure, strong && styles['figure--strong'])}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/**
 * Review and confirm, as a popup. Shows the reviewed quote, runs the trade (useStockTrade prices it
 * again if it has gone stale), and ends on a receipt with the transaction link. It can always be
 * closed: a trade already in the wallet carries on, and its outcome arrives as a toast.
 */
function ReviewDialog({ summary, onConfirm, onExited, step, busy, error, done }) {
  const dialogRef = useRef(null)
  useEffect(() => {
    dialogRef.current?.open()
  }, [])
  const close = () => dialogRef.current?.close()

  return (
    <NativeDialog ref={dialogRef} className={styles.review} aria-labelledby="review-title" onExited={onExited}>
      <header className={styles.review__head}>
        <h2 id="review-title" className={styles.review__title}>
          {done ? 'Trade complete' : `Review ${summary.sideLabel.toLowerCase()}`}
        </h2>
        <button type="button" className={styles.review__close} onClick={close} aria-label="Close">
          <XIcon size={18} aria-hidden="true" />
        </button>
      </header>

      {done ? (
        <div className={styles.review__done}>
          <CheckCircleIcon size={40} weight="fill" aria-hidden="true" />
          <p>
            {summary.sideLabel === 'Buy' ? 'Bought' : 'Sold'} {summary.receiveText}
          </p>
          {done.link && (
            <a href={done.link} target="_blank" rel="noopener noreferrer" className={styles.review__link}>
              View transaction <ArrowSquareOutIcon size={14} aria-hidden="true" />
            </a>
          )}
          <button type="button" className={styles.ticket__primary} onClick={close}>
            Done
          </button>
        </div>
      ) : (
        <>
          <dl className={styles.review__figures}>
            <Figure label="You pay">{summary.payText}</Figure>
            <Figure label="You receive (estimate)" strong>
              {summary.receiveText}
            </Figure>
            <Figure label="Minimum received">{summary.minimumText}</Figure>
            <Figure label="Price">{summary.priceText}</Figure>
            <Figure label="Vs market price">
              <span className={clsx(summary.impactLevel !== 'ok' && styles[`ticket__impact--${summary.impactLevel}`])}>
                {summary.impactText}
              </span>
            </Figure>
            <Figure label="Hup fee">{summary.feeText}</Figure>
            <Figure label="Route">{summary.route}</Figure>
            <Figure label="Network">{summary.network}</Figure>
            <Figure label="Max slippage">{summary.slippage}%</Figure>
          </dl>
          {error && <p className={styles.ticket__error}>{error}</p>}
          <button type="button" className={styles.ticket__primary} onClick={onConfirm} disabled={busy}>
            {busy && <Spinner size={16} label={TRADE_STEPS[step] ?? 'Working'} />}
            {busy ? (TRADE_STEPS[step] ?? 'Working…') : error ? 'Try again' : `Confirm ${summary.sideLabel.toLowerCase()}`}
          </button>
          <p className={styles.ticket__fine}>
            {busy
              ? 'You can close this: the trade carries on in your wallet, and you’ll see how it went.'
              : summary.needsApproval
                ? 'Your wallet asks you to approve the amount first if it hasn’t before, then to confirm the trade.'
                : 'Your wallet asks you to confirm the trade.'}
          </p>
        </>
      )}
    </NativeDialog>
  )
}

/**
 * Buy or sell one listing, laid out as a ticket like the launchpad's: a dollar amount (buy) or a
 * share amount (sell) with quick picks, a live quote with every figure, a slippage setting, and a
 * review popup that executes exactly what it shows. The money side is the issuer's stablecoin or
 * the chain's native coin (ETH, BNB), which KyberSwap routes in the same transaction; native-coin
 * figures are priced in dollars from the quote.
 */
export default function TradeTicket({ stock, listing, onTraded }) {
  const issuer = STOCK_ISSUERS[listing.issuer]
  const { address, isConnected } = useEvmWallet()
  const [side, setSide] = useState('buy')
  // What the trade pays with on a buy, or is paid in on a sell: the stablecoin or the native coin
  const [money, setMoney] = useState('cash')
  const [amount, setAmount] = useState('')
  const [reviewing, setReviewing] = useState(null)
  const reviewOpenRef = useRef(false)
  // Max sells the exact balance; the box shows it rounded, so the flag carries the intent
  const [sellAll, setSellAll] = useState(false)
  // The trade the trader accepted a poor price for; any change to it asks again
  const [acceptedImpact, setAcceptedImpact] = useState(null)
  const [done, setDone] = useState(null)
  const slippage = useSyncExternalStore(subscribe, readSlippage, () => 1)
  const eligible = useSyncExternalStore(subscribe, readEligible, () => false)
  const { trade, step, error, busy, clearError } = useStockTrade({ chainId: listing.chainId, account: address })

  const balanceOf = (token) => ({
    address: token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [address],
    chainId: listing.chainId,
    query: { enabled: Boolean(address) },
  })
  const { data: cashRaw, refetch: refetchCash } = useReadContract(balanceOf(issuer.cash.address))
  const { data: stockRaw, refetch: refetchStock } = useReadContract(balanceOf(listing.address))
  const cash = cashRaw === undefined ? null : Number(formatUnits(cashRaw, issuer.cash.decimals))
  const heldUnits = stockRaw === undefined ? null : Number(formatUnits(stockRaw, listing.decimals))
  const heldShares = heldUnits === null ? null : heldUnits * (listing.multiplier || 1)
  const heldUsd = heldUnits === null || !listing.price ? null : heldUnits * listing.price
  const { data: nativeData, refetch: refetchNative } = useBalance({
    address,
    chainId: listing.chainId,
    query: { enabled: Boolean(address) },
  })
  const nativeHeld = nativeData === undefined ? null : Number(formatUnits(nativeData.value, 18))
  // What a native-coin buy may spend: the balance less what the trade's own gas needs
  const spendable = nativeHeld === null ? null : Math.max(0, nativeHeld - issuer.native.gasReserve)

  const buying = side === 'buy'
  const native = money === 'native'
  const moneyToken = native ? NATIVE_TOKEN : issuer.cash.address
  const moneySymbol = native ? issuer.native.symbol : issuer.cash.symbol
  const moneyDecimals = native ? 18 : issuer.cash.decimals
  const value = Number(amount)
  // A sell is typed in shares; the token moves in units, which differ from shares by the multiplier
  const fromAmount = (() => {
    if (!Number.isFinite(value) || value <= 0) return null
    try {
      if (buying && native) return toUnits(amount, 18)
      if (buying) return parseUnits(value.toFixed(issuer.cash.decimals), issuer.cash.decimals)
      if (sellAll && stockRaw !== undefined) return stockRaw
      const units = parseUnits((value / (listing.multiplier || 1)).toFixed(Math.min(listing.decimals, 8)), listing.decimals)
      return stockRaw !== undefined && units > stockRaw ? stockRaw : units
    } catch {
      return null
    }
  })()
  const fromToken = buying ? moneyToken : listing.address
  const toToken = buying ? listing.address : moneyToken
  // A native-coin buy has no dollar figure until a quote prices it, so it is quoted whatever its
  // size and judged too small afterwards; every other trade is judged before quoting
  const quoteFirst = buying && native
  const preUsd = buying ? value : listing.price ? (value / (listing.multiplier || 1)) * listing.price : 0
  const preSmall = !quoteFirst && value > 0 && preUsd < MIN_TRADE_USD
  const {
    quote,
    loading: quoting,
    error: quoteError,
  } = useStockQuote({
    chainId: listing.chainId,
    fromToken,
    toToken,
    fromAmount: preSmall ? null : fromAmount,
    account: address ?? null,
    slippage: slippage / 100,
  })

  const outDecimals = buying ? listing.decimals : moneyDecimals
  const receive = quote ? Number(formatUnits(BigInt(quote.toAmount), outDecimals)) : null
  const minimum = quote ? Number(formatUnits(BigInt(quote.toAmountMin), outDecimals)) : null
  const toShares = (units) => units * (listing.multiplier || 1)
  // The money side in dollars: as typed or received in the stablecoin, from Kyber's pricing in the
  // native coin (null when Kyber has no price for it)
  const payUsd = buying ? (native ? quote?.amountInUsd || null : value) : null
  const receiveUsd = buying ? null : native ? quote?.amountOutUsd || null : receive
  const pricePerShare =
    quote && receive ? (buying ? (payUsd ? payUsd / toShares(receive) : null) : receiveUsd ? receiveUsd / value : null) : null

  const tradeUsd = quoteFirst ? payUsd : preUsd
  const spendCap = buying ? (native ? spendable : cash) : heldShares
  const tooMuch = isConnected && spendCap !== null && value > spendCap + (buying && !native ? 0.000001 : 1e-9)
  // Over what may be spent but within the balance: only the gas reserve is in the way
  const gasShort = tooMuch && buying && native && nativeHeld !== null && value <= nativeHeld
  const tooSmall = value > 0 && tradeUsd !== null && tradeUsd < MIN_TRADE_USD

  // The quote against the market price: what the trade gets over what the same amount is worth at
  // market (Hup's fee included). Negative is worse than market.
  const marketPerShare = listing.price ? listing.price / (listing.multiplier || 1) : null
  const impact = (() => {
    if (!quote || !receive || !marketPerShare || !(value > 0)) return null
    if (buying) return payUsd ? toShares(receive) / (payUsd / marketPerShare) - 1 : null
    return receiveUsd ? receiveUsd / (value * marketPerShare) - 1 : null
  })()
  // The size of the gap, either way: a quote far ABOVE market is as much a warning as one below,
  // since it means the price feed and the pool disagree and the way back out will be just as thin
  const gap = impact === null ? 0 : Math.abs(impact)
  const impactLevel = gap < IMPACT_WARN ? 'ok' : gap < IMPACT_CONFIRM ? 'warn' : 'confirm'
  const percentOff = signedPercent.format(gap).replace('+', '')
  const impactKey = quote ? `${side}:${money}:${fromAmount?.toString()}` : null
  const impactAccepted = impactLevel !== 'confirm' || acceptedImpact === impactKey

  // An amount of the money side: dollars in the stablecoin, coins (and their worth) in the native coin
  const moneyText = (figure, worth = null) =>
    native ? `${coins.format(figure)} ${moneySymbol}${worth ? ` (≈ ${usd.format(worth)})` : ''}` : `${usd.format(figure)} ${moneySymbol}`

  const summary = quote && {
    sideLabel: buying ? 'Buy' : 'Sell',
    payText: buying ? moneyText(value, payUsd) : `${shares.format(value)} ${stock.ticker}`,
    receiveText: buying ? `${shares.format(toShares(receive))} ${stock.ticker}` : moneyText(receive, receiveUsd),
    minimumText: buying ? `${shares.format(toShares(minimum))} ${stock.ticker}` : moneyText(minimum),
    needsApproval: !(buying && native),
    priceText: pricePerShare ? `${usd.format(pricePerShare)} per share` : '—',
    feeText: quote.feesUsd > 0 ? usd.format(quote.feesUsd) : 'None',
    route: quote.tool,
    network: issuer.chainName,
    slippage,
    impactText: impact === null ? '—' : signedPercent.format(impact),
    impactLevel,
  }

  const canReview = isConnected && eligible && quote && !quoting && !tooMuch && !tooSmall && !busy && impactAccepted

  const pickPercent = (percent) => {
    if (heldShares === null) return
    // Shown to six places, rounded down so it never reads as more than is held; Max still sells
    // the exact balance through the sell-all flag
    const shown = Math.floor(heldShares * (percent / 100) * 1e6) / 1e6
    setAmount(String(shown))
    setSellAll(percent === 100)
  }

  // Executes the quote the trader reviewed (the review popup holds its own copy, so a refresh of
  // the live quote behind it never changes what gets signed)
  const confirm = async () => {
    const reviewed = reviewing
    const hash = await trade({ fromToken, toToken, fromAmount, quote: reviewed.quote, slippage: slippage / 100 })
    if (!hash) {
      // The popup shows the reason; if it was closed meanwhile, say so here instead
      if (!reviewOpenRef.current) toast('The trade didn’t go through. Nothing was spent.', 'error')
      return
    }
    refetchCash()
    refetchStock()
    refetchNative()
    // Into the history, then every list of it on the page reads it again
    recordTrade({ chainId: listing.chainId, txHash: hash, token: listing.address, owner: address }).then(() =>
      mutate((key) => typeof key === 'string' && key.startsWith('/api/v1/stocks/trades'))
    )
    onTraded?.()
    if (reviewOpenRef.current) setDone({ link: explorerTx(listing.chainId, hash) })
    toast(`${buying ? 'Bought' : 'Sold'} ${reviewed.receiveText}`, 'success')
  }

  return (
    <section className={styles.ticket} aria-labelledby="ticket-title">
      {reviewing && (
        <ReviewDialog
          summary={reviewing}
          step={step}
          busy={busy}
          error={error}
          done={done}
          onConfirm={confirm}
          onExited={() => {
            reviewOpenRef.current = false
            setReviewing(null)
            if (done) setAmount('')
            setDone(null)
          }}
        />
      )}

      <header className={styles.ticket__head}>
        <div className={styles.ticket__sides} role="tablist" aria-label="Buy or sell">
          {['buy', 'sell'].map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={side === item}
              className={clsx(styles.ticket__side, side === item && styles[`ticket__side--${item}`])}
              onClick={() => {
                setSide(item)
                setAmount('')
                setSellAll(false)
              }}
            >
              {item === 'buy' ? 'Buy' : 'Sell'}
            </button>
          ))}
        </div>
        <NativePopover
          placement="bottom-end"
          className={styles.settings}
          trigger={
            <button type="button" className={styles.ticket__gear} aria-label={`Max slippage ${slippage}%`} title="Max slippage">
              <GearSixIcon size={18} aria-hidden="true" />
            </button>
          }
        >
          {({ close }) => (
            <div className={styles.settings__panel}>
              <p className={styles.settings__title}>Max slippage</p>
              <div className={styles.settings__options} role="radiogroup" aria-label="Max slippage">
                {SLIPPAGES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-checked={slippage === item}
                    className={clsx(styles.settings__option, slippage === item && styles['settings__option--on'])}
                    onClick={() => {
                      write(SLIPPAGE_KEY, String(item))
                      close()
                    }}
                  >
                    {item}%
                  </button>
                ))}
              </div>
              <p className={styles.settings__note}>
                The trade cancels itself if the price moves against you by more than this before it lands.
              </p>
            </div>
          )}
        </NativePopover>
      </header>

      <div className={styles.money}>
        <span id="ticket-money" className={styles.money__label}>
          {buying ? 'Pay with' : 'Receive in'}
        </span>
        <div className={styles.money__options} role="radiogroup" aria-labelledby="ticket-money">
          {[
            ['cash', issuer.cash.symbol],
            ['native', issuer.native.symbol],
          ].map(([key, symbol]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={money === key}
              className={clsx(styles.money__option, money === key && styles['money__option--on'])}
              onClick={() => {
                if (money === key) return
                setMoney(key)
                // A buy's amount is in the money being paid, so it no longer reads right
                if (buying) setAmount('')
              }}
              disabled={busy}
            >
              {symbol}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.ticket__box}>
        <div className={styles.ticket__boxHead}>
          <span>{buying ? 'You pay' : 'You sell'}</span>
          {isConnected && (
            <span className={styles.ticket__balance}>
              {buying
                ? native
                  ? `Balance ${nativeHeld === null ? '…' : coins.format(nativeHeld)} ${moneySymbol}`
                  : `Balance ${cash === null ? '…' : usd.format(cash)} ${moneySymbol}`
                : `You hold ${heldShares === null ? '…' : shares.format(heldShares)} ${stock.ticker}${heldUsd ? ` · ${usd.format(heldUsd)}` : ''}`}
            </span>
          )}
        </div>
        <div className={styles.ticket__inputRow}>
          {buying && !native && <span className={styles.ticket__unit}>$</span>}
          <input
            className={styles.ticket__input}
            inputMode="decimal"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value.replace(/[^0-9.]/g, ''))
              setSellAll(false)
            }}
            placeholder={buying && !native ? '100' : '0.0'}
            aria-label={buying ? `Amount of ${moneySymbol} to spend` : `Shares of ${stock.ticker} to sell`}
            disabled={busy}
          />
          <span className={styles.ticket__unit}>{buying ? moneySymbol : stock.ticker}</span>
        </div>
        <div className={styles.ticket__chips}>
          {buying && native
            ? NATIVE_PERCENTS.map((percent) => (
                <button
                  key={percent}
                  type="button"
                  className={styles.ticket__chip}
                  // Rounded down so it never asks for more than may be spent
                  onClick={() => setAmount(String(Math.floor(spendable * (percent / 100) * 1e6) / 1e6))}
                  disabled={busy || !(spendable > 0)}
                >
                  {percent === 100 ? 'Max' : `${percent}%`}
                </button>
              ))
            : buying
            ? BUY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={styles.ticket__chip}
                  onClick={() => setAmount(String(preset))}
                  disabled={busy}
                >
                  ${preset}
                </button>
              ))
            : SELL_PERCENTS.map((percent) => (
                <button
                  key={percent}
                  type="button"
                  className={styles.ticket__chip}
                  onClick={() => pickPercent(percent)}
                  disabled={busy || !heldShares}
                >
                  {percent === 100 ? 'Max' : `${percent}%`}
                </button>
              ))}
          {buying && !native && isConnected && cash > 0 && (
            <button
              type="button"
              className={styles.ticket__chip}
              onClick={() => setAmount(String(Math.floor(cash * 100) / 100))}
              disabled={busy}
            >
              Max
            </button>
          )}
        </div>
        {value > 0 && (buying ? native : listing.price) && tradeUsd ? <p className={styles.ticket__worth}>≈ {usd.format(tradeUsd)}</p> : null}
      </div>

      <dl className={styles.ticket__figures} aria-live="polite">
        <Figure label="You receive" strong>
          {quoting && !quote ? <Spinner size={14} label="Getting a price" /> : summary ? summary.receiveText : '—'}
        </Figure>
        <Figure label="Price">
          {summary ? summary.priceText : listing.price ? `${usd.format(listing.price * (1 / (listing.multiplier || 1)))} per share` : '—'}
        </Figure>
        <Figure label="Vs market price">
          <span className={clsx(impactLevel !== 'ok' && styles[`ticket__impact--${impactLevel}`])}>
            {summary ? summary.impactText : '—'}
          </span>
        </Figure>
        <Figure label="Minimum received">{summary ? summary.minimumText : '—'}</Figure>
        <Figure label="Hup fee">{summary ? summary.feeText : '—'}</Figure>
        <Figure label="Route">{summary ? summary.route : '—'}</Figure>
      </dl>

      {tooMuch && (
        <p className={styles.ticket__error}>
          {gasShort
            ? `Leave about ${coins.format(issuer.native.gasReserve)} ${moneySymbol} in your wallet for gas.`
            : buying
              ? `More than the ${moneySymbol} in your wallet.`
              : `More than the ${stock.ticker} you hold.`}
        </p>
      )}
      {tooSmall && <p className={styles.ticket__error}>Trades start at {usd.format(MIN_TRADE_USD)}.</p>}
      {quoteError && !tooSmall && <p className={styles.ticket__error}>{quoteError}</p>}
      {impactLevel !== 'ok' && summary && (
        <div className={clsx(styles.ticket__warning, styles[`ticket__warning--${impactLevel}`])} role="alert">
          {impact < 0 ? (
            <p>
              This trade gets {percentOff} less than the market price ({usd.format(marketPerShare)} a share). {stock.ticker} has little
              liquidity on {issuer.chainName}, so even small trades move its price.
              {stock.listings?.length > 1
                ? ' Its other listing may trade far better.'
                : ' A smaller amount, or waiting, may get a better price.'}
            </p>
          ) : (
            <p>
              This quote is {percentOff} away from the market price ({usd.format(marketPerShare)} a share), which means {stock.ticker}’s
              market on {issuer.chainName} is thin. Selling later could get far less than you paid.
              {stock.listings?.length > 1 ? ' Its other listing may trade far better.' : ''}
            </p>
          )}
          {impactLevel === 'confirm' && (
            <label className={styles.ticket__check}>
              <input
                type="checkbox"
                checked={acceptedImpact === impactKey}
                onChange={(event) => setAcceptedImpact(event.target.checked ? impactKey : null)}
              />
              <span>
                {impact < 0
                  ? `I understand I get about ${percentOff} less than market value.`
                  : 'I understand this stock trades far from its market price here, and selling it may lose money.'}
              </span>
            </label>
          )}
        </div>
      )}

      {isConnected && !eligible && (
        <label className={styles.ticket__check}>
          <input type="checkbox" onChange={(event) => event.target.checked && write(ELIGIBLE_KEY, 'yes')} />
          <span>I am not a U.S. person and not in a restricted jurisdiction. {issuer.restricted}</span>
        </label>
      )}

      <button
        type="button"
        className={clsx(styles.ticket__primary, styles[`ticket__primary--${side}`])}
        onClick={() => {
          if (!isConnected) return openConnect()
          reviewOpenRef.current = true
          clearError()
          setReviewing({ ...summary, quote })
        }}
        disabled={isConnected && !canReview}
      >
        {!isConnected
          ? 'Connect wallet'
          : !amount
            ? 'Enter an amount'
            : quoting && !quote
              ? 'Getting a price…'
              : `Review ${buying ? 'buy' : 'sell'}`}
      </button>

      <p className={styles.ticket__fine}>
        Paid in {issuer.cash.symbol} or {issuer.native.symbol} on {issuer.chainName}.{' '}
        {`Routed through KyberSwap for the best price across ${issuer.chainName} pools.`}{' '}
        Each trade waits for your signature.
      </p>
    </section>
  )
}
