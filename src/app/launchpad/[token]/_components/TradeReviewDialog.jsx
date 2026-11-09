'use client'

import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatUnits, zeroAddress } from 'viem'
import { ArrowDownIcon, CaretDownIcon, CaretUpDownIcon, CaretUpIcon, CheckIcon, XIcon } from '@phosphor-icons/react'
import InfoHint from '@/components/ui/InfoHint'
import NativeDialog from '@/components/ui/NativeDialog'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { LaunchArt } from '@/components/launchpad/LaunchCard'
import { SHARED } from '@/config/launchpadChains'
import { permit2Abi, universalRouterAbi } from '@/lib/launchpad/abis'
import { postJson, useSendTx } from '@/hooks/launchpad/useSendTx'
import { formatAmount, formatBps } from '@/lib/launchpad/format'
import { publicClient, quoteSwap } from '@/lib/launchpad/market'
import { artifacts, encodeSwap, minimumOut } from '@/lib/launchpad/protocol'
import styles from './TradeReviewDialog.module.scss'

const QUOTE_REFRESH_MS = 15_000
const E18 = 10n ** 18n
// Left in the wallet on an ETH spend, so the swap itself can still pay for gas
const GAS_RESERVE = 300_000_000_000_000n

const usdFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const usdSmall = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumSignificantDigits: 2 })
const formatUsd = (value) => (value == null ? null : value > 0 && value < 0.01 ? usdSmall.format(value) : usdFormat.format(value))
const swapDeadline = () => BigInt(Math.floor(Date.now() / 1000) + 300)

/**
 * The trade's last look before the wallet: what is spent and what comes back, each with its dollar
 * value, the terms behind "Show more", then the button. Confirming swaps the terms for the wallet
 * steps this trade needs — enabling the token and the router when a token is spent, then the swap —
 * so the trader knows how many confirmations come before the first one opens. A single-step trade
 * (spending ETH) shows only "Confirm in wallet".
 *
 * Mounted per trade; `autoStart` (the instant buttons) skips the review and runs at once.
 */
export default function TradeReviewDialog({
  launch,
  network,
  chainKey: key,
  pair,
  pool,
  buy,
  spend,
  slippage,
  slippageCustom,
  address,
  pairUsd,
  ethUsd,
  priceX18,
  autoStart = false,
  onDone,
  onExited,
}) {
  const dialogRef = useRef(null)
  const runningRef = useRef(false)
  const { send } = useSendTx()
  const [phase, setPhase] = useState(autoStart ? 'running' : 'review')
  const [steps, setSteps] = useState([])
  const [detailsOpen, setDetailsOpen] = useState(false)
  // The quote the swap was signed against, shown in place of the live one once it is taken
  const [signedOut, setSignedOut] = useState(null)

  const pairDecimals = pair.decimals
  const pairScale = 10n ** BigInt(pairDecimals)
  const coinsToPair = (coins) => (coins * priceX18 * pairScale) / (E18 * E18)
  const pairToUsd = (amount) => (pairUsd > 0 ? Number(formatUnits(amount, pairDecimals)) * pairUsd : null)
  const spentAsset = buy ? pair.address : launch.token

  const { data: quote } = useSWR(
    ['review-quote', key, launch.token, pair.address, buy, spend.toString()],
    () => quoteSwap(key, launch.token, buy, spend, pool).catch((error) => ({ error: error.shortMessage || 'No quote for that amount' })),
    { refreshInterval: phase === 'review' ? QUOTE_REFRESH_MS : 0 },
  )
  const amountOut = signedOut ?? quote?.amountOut ?? null

  // What the swap costs in gas, when it can be simulated now: a token spend still awaiting its
  // approvals would revert in the simulation, so it shows no figure until those are given
  const { data: gasUsd } = useSWR(
    address && quote?.amountOut ? ['review-gas', key, launch.token, buy, spend.toString(), address] : null,
    async () => {
      const client = publicClient(key)
      const swap = encodeSwap(launch.token, buy, spend, minimumOut(quote.amountOut, slippage), pool)
      const [gas, fees] = await Promise.all([
        client.estimateContractGas({
          account: address,
          address: network.universalRouter,
          abi: universalRouterAbi,
          functionName: 'execute',
          args: [swap.commands, swap.inputs, swapDeadline()],
          value: swap.value,
        }),
        client.estimateFeesPerGas(),
      ])
      const wei = gas * (fees.maxFeePerGas ?? fees.gasPrice ?? 0n)
      return ethUsd > 0 ? Number(formatUnits(wei, 18)) * ethUsd : null
    },
    { shouldRetryOnError: false },
  )

  const coinText = (wei) => `${formatAmount(wei)} ${launch.symbol}`
  const pairText = (base) => `${formatAmount(base, { decimals: pairDecimals })} ${pair.symbol}`
  const spendText = buy ? pairText(spend) : coinText(spend)
  const outText = amountOut ? (buy ? coinText(amountOut) : pairText(amountOut)) : '—'
  const spendUsd = formatUsd(pairToUsd(buy ? spend : coinsToPair(spend)))
  const outUsd = amountOut ? formatUsd(pairToUsd(buy ? coinsToPair(amountOut) : amountOut)) : null

  // The executed rate, as one whole pair unit in coins (and that unit's dollar price)
  const pairIn = buy ? spend : amountOut
  const coinsIn = buy ? amountOut : spend
  const coinsPerPair = pairIn && coinsIn ? (coinsIn * pairScale) / pairIn : null
  const pairUsdText = formatUsd(pairUsd > 0 ? pairUsd : null)
  // Against spot after the 1% fee, so the fee is not counted twice
  const spotOut = ((buy ? (spend * E18 * E18) / (priceX18 * pairScale || 1n) : coinsToPair(spend)) * 9_900n) / 10_000n
  const impactBps = amountOut && spotOut > 0n ? Math.max(0, Number(((spotOut - amountOut) * 10_000n) / spotOut)) : null

  useEffect(() => {
    dialogRef.current?.open()
    if (autoStart) run()
    // Runs once, on mount: each dialog is one trade
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const mark = (id, status) => setSteps((current) => current.map((step) => (step.id === id ? { ...step, status } : step)))

  // Reads what this trade still needs, lays out every step, then walks them in order
  async function run() {
    if (runningRef.current) return
    runningRef.current = true
    setPhase('running')
    setSteps([])
    setSignedOut(null)
    const chainId = network.chain.id
    const client = publicClient(key)
    // Set while a wallet send is in flight: useSendTx reports its own failures
    let sending = false
    const sendTx = async (request) => {
      sending = true
      const receipt = await send(request)
      sending = false
      return receipt
    }
    try {
      const available = spentAsset === zeroAddress
        ? await client.getBalance({ address })
        : await client.readContract({ address: spentAsset, abi: artifacts.tokenAbi, functionName: 'balanceOf', args: [address] })
      if (spend > available || (spentAsset === zeroAddress && spend + GAS_RESERVE > available)) {
        throw new Error('Not enough balance for this trade and gas.')
      }

      // ETH travels as value; any token spent goes through Permit2, with exact approvals only
      let needsToken = false
      let needsRouter = false
      const now = Math.floor(Date.now() / 1000)
      if (spentAsset !== zeroAddress) {
        const [allowance, [permitted, expiration]] = await Promise.all([
          client.readContract({ address: spentAsset, abi: artifacts.tokenAbi, functionName: 'allowance', args: [address, SHARED.permit2] }),
          client.readContract({ address: SHARED.permit2, abi: permit2Abi, functionName: 'allowance', args: [address, spentAsset, network.universalRouter] }),
        ])
        needsToken = allowance < spend
        needsRouter = permitted < spend || expiration <= now + 60
      }
      const tokenSymbol = buy ? pair.symbol : launch.symbol
      const plan = [
        needsToken && { id: 'token', label: 'Enable trading', hint: `Lets Permit2 move this ${tokenSymbol}` },
        needsRouter && { id: 'router', label: 'Approve spending', hint: 'Lets the Uniswap router use it for 10 minutes' },
        { id: 'swap', label: 'Confirm swap in wallet' },
      ].filter(Boolean)
      setSteps(plan.map((step, i) => ({ ...step, status: i === 0 ? 'active' : 'todo' })))

      if (needsToken) {
        await sendTx({ chainId, label: `Enable ${tokenSymbol} trading`, address: spentAsset, abi: artifacts.tokenAbi, functionName: 'approve', args: [SHARED.permit2, spend] })
        mark('token', 'done')
        mark(needsRouter ? 'router' : 'swap', 'active')
      }
      if (needsRouter) {
        await sendTx({
          chainId,
          label: 'Approve the Uniswap router',
          address: SHARED.permit2,
          abi: permit2Abi,
          functionName: 'approve',
          args: [spentAsset, network.universalRouter, spend, Math.floor(Date.now() / 1000) + 600],
        })
        mark('router', 'done')
        mark('swap', 'active')
      }

      // Re-quoted right before signing: approvals take time and the price moves
      const fresh = await quoteSwap(key, launch.token, buy, spend, pool).catch(() => null)
      if (!fresh?.amountOut) throw new Error('Could not refresh the trade quote.')
      setSignedOut(fresh.amountOut)
      const swap = encodeSwap(launch.token, buy, spend, minimumOut(fresh.amountOut, slippage), pool)
      const receipt = await sendTx({
        chainId,
        label: `${buy ? 'Buy' : 'Sell'} ${launch.symbol} on ${network.name}`,
        address: network.universalRouter,
        abi: universalRouterAbi,
        functionName: 'execute',
        args: [swap.commands, swap.inputs, swapDeadline()],
        value: swap.value,
      })
      mark('swap', 'done')
      await postJson('/api/v1/launchpad/trades', { chainId, txHash: receipt.transactionHash, token: launch.token }).catch(() => {})
      runningRef.current = false
      onDone()
      dialogRef.current?.close()
    } catch (error) {
      // useSendTx already reported a wallet refusal or a failed send; our own checks and reads toast here
      if (!sending) toast(error.shortMessage || error.message || 'Could not prepare this trade.', 'error')
      runningRef.current = false
      setSignedOut(null)
      // An instant trade has no review to return to
      if (autoStart) dialogRef.current?.close()
      else setPhase('review')
    }
  }

  const running = phase === 'running'
  const single = steps.length === 1

  return (
    <NativeDialog
      ref={dialogRef}
      className={clsx(styles.review, running && styles['review--running'])}
      lightDismiss={!running}
      onCancel={(event) => running && event.preventDefault()}
      onExited={onExited}
      aria-labelledby="trade-review-title"
    >
      <header className={styles.review__header}>
        <h2 id="trade-review-title" className={styles.review__title}>You&rsquo;re {buy ? 'buying' : 'selling'}</h2>
        {!running && (
          <button type="button" className={styles.review__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
            <XIcon size={20} aria-hidden="true" />
          </button>
        )}
      </header>

      <div className={styles.review__leg}>
        <div className={styles.review__amounts}>
          <strong className={styles.review__amount}>{spendText}</strong>
          {spendUsd && <span className={styles.review__usd}>{spendUsd}</span>}
        </div>
        {buy ? <PairIcon pair={pair} network={network} /> : <LaunchArt launch={launch} className={styles.review__coin} />}
      </div>

      <ArrowDownIcon size={20} className={styles.review__arrow} aria-hidden="true" />

      <div className={styles.review__leg}>
        <div className={styles.review__amounts}>
          <strong className={styles.review__amount}>{outText}</strong>
          {outUsd && <span className={styles.review__usd}>{outUsd}</span>}
        </div>
        {buy ? <LaunchArt launch={launch} className={styles.review__coin} /> : <PairIcon pair={pair} network={network} />}
      </div>

      {!running ? (
        <>
          <button type="button" className={styles.review__toggle} aria-expanded={detailsOpen} onClick={() => setDetailsOpen((open) => !open)}>
            <span>{detailsOpen ? 'Show less' : 'Show more'}</span>
            {detailsOpen ? (
              <span className={styles['review__toggle-icon']} aria-hidden="true">
                <CaretDownIcon size={12} weight="bold" />
                <CaretUpIcon size={12} weight="bold" />
              </span>
            ) : (
              <CaretUpDownIcon size={16} aria-hidden="true" className={styles['review__toggle-icon']} />
            )}
          </button>

          <dl className={styles.review__terms}>
            {detailsOpen && (
              <>
                <div>
                  <dt>Rate</dt>
                  <dd>
                    {coinsPerPair ? `1 ${pair.symbol} = ${formatAmount(coinsPerPair)} ${launch.symbol}` : '—'}
                    {coinsPerPair && pairUsdText && ` (${pairUsdText})`}
                  </dd>
                </div>
                <div>
                  <dt>
                    Max slippage
                    <InfoHint label="about max slippage">The most the price may move against you before the swap reverts instead.</InfoHint>
                  </dt>
                  <dd>
                    <span className={styles.review__chip}>{slippageCustom ? 'Custom' : 'Auto'}</span>
                    {slippage}%
                  </dd>
                </div>
                <div>
                  <dt>Min received</dt>
                  <dd>{amountOut ? (buy ? coinText(minimumOut(amountOut, slippage)) : pairText(minimumOut(amountOut, slippage))) : '—'}</dd>
                </div>
                <div>
                  <dt>Price impact</dt>
                  <dd className={clsx(impactBps >= 500 && styles.review__warn)}>{impactBps == null ? '—' : impactBps > 0 ? `-${formatBps(impactBps)}` : formatBps(0)}</dd>
                </div>
              </>
            )}
            <div>
              <dt>
                Pool fee
                <InfoHint label="about the pool fee">Every trade pays 1%, set at launch: the coin&rsquo;s creator and Hup share it.</InfoHint>
              </dt>
              <dd>1%</dd>
            </div>
            <div>
              <dt>Network cost</dt>
              <dd className={clsx(gasUsd == null && styles.review__muted)}>{gasUsd != null ? formatUsd(gasUsd) : '–'}</dd>
            </div>
          </dl>

          {quote?.error && <p className={styles.review__error}>{quote.error}</p>}

          <button type="button" className={styles.review__submit} disabled={!quote?.amountOut} onClick={run}>
            {buy ? 'Buy' : 'Sell'} {launch.symbol}
          </button>
        </>
      ) : !steps.length || single ? (
        <div className={styles.review__confirm} role="status">
          <Spinner size={22} label={steps.length ? 'Waiting for the wallet' : 'Preparing trade'} />
          {steps.length ? 'Confirm in wallet' : 'Preparing trade'}
        </div>
      ) : (
        <section className={styles.review__steps} aria-label="Wallet steps">
          <p className={styles.review__divider}>
            <span>Continue in your wallet</span>
          </p>
          <ol className={styles.review__list}>
            {steps.map((step) => (
              <li key={step.id} className={clsx(styles.review__step, styles[`review__step--${step.status}`])} aria-current={step.status === 'active' ? 'step' : undefined}>
                <span className={styles.review__marker}>
                  {step.status === 'active' ? (
                    <Spinner size={22} label={step.label} />
                  ) : step.status === 'done' ? (
                    <span className={styles.review__check}>
                      <CheckIcon size={12} weight="bold" aria-hidden="true" />
                    </span>
                  ) : (
                    <span className={styles.review__dot} />
                  )}
                </span>
                <span className={styles.review__stepText}>
                  {step.label}
                  {step.status === 'active' && step.hint && <small>{step.hint}</small>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </NativeDialog>
  )
}

// The pair's mark, badged with the chain it trades on
function PairIcon({ pair, network }) {
  return (
    <span className={styles.review__pair}>
      {pair.kind === 'eth' ? (
        <img src="/networks/ethereum.svg" alt="" width={44} height={44} />
      ) : pair.kind === 'native' ? (
        <img src={network.iconUrl} alt="" width={44} height={44} />
      ) : (
        <span className={styles.review__pairText} aria-hidden="true">{pair.symbol.slice(0, 4)}</span>
      )}
      <img className={styles.review__badge} src={network.iconUrl} alt="" width={18} height={18} />
    </span>
  )
}
