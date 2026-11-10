'use client'

import { useRef, useState } from 'react'
import clsx from 'clsx'
import useSWR from 'swr'
import { formatEther, parseEther } from 'viem'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { ArrowSquareOutIcon, ArrowsLeftRightIcon } from '@phosphor-icons/react'
import TextField from '@/components/ui/TextField'
import InfoHint from '@/components/ui/InfoHint'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { Spinner } from '@/components/Loading'
import { WalletConnectDialog } from '@/components/ConnectWallet'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { nativePair } from '@/config/launchpadStocks'
import { ccipRouterAbi } from '@/lib/launchpad/abis'
import { useDebounced } from '@/hooks/launchpad/useDebounced'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { postJson, useSendTx } from '@/hooks/launchpad/useSendTx'
import { formatAmount, formatPair } from '@/lib/launchpad/format'
import { fastTransferStatus, publicClient, quoteCcipFee, readBridgeLimits } from '@/lib/launchpad/market'
import { fromWei } from '@/lib/launchpad/pairs'
import { artifacts } from '@/lib/launchpad/protocol'
import styles from './CoinPage.module.scss'

// Refuses a CCIP fee worth more than this in ETH; the lanes have been quoting ~0.0001 ETH. The fee is
// paid in the source chain's gas coin, so the cap is restated in it (MON on Monad) before comparing
const FEE_CAP = parseEther('0.01')
const PERCENTS = [10, 25, 50, 70, 100]

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const hours = new Intl.NumberFormat('en', { style: 'unit', unit: 'hour', unitDisplay: 'long', maximumFractionDigits: 1 })

// "in 19 minutes" or "in 2 hours", for a wait in seconds
const inTime = (seconds) => (seconds < 5_400 ? relative.format(Math.max(1, Math.ceil(seconds / 60)), 'minute') : relative.format(Math.ceil(seconds / 3_600), 'hour'))

// Seconds until a bucket holds `amount`, or null when it never refills
const waitFor = (bucket, amount) => (bucket.rate > 0n ? Number((amount - bucket.tokens + bucket.rate - 1n) / bucket.rate) : null)

/** Why the pool's bucket would refuse this amount right now, or null when it fits. */
function limitProblem(bucket, amount, fast) {
  if (!bucket || !amount || amount <= bucket.tokens) return null
  if (amount > bucket.capacity) {
    return `${fast ? 'Fast moves' : 'Moves'} on this route are capped at ${formatAmount(bucket.capacity)} at a time; ${fast ? 'switch Fast off to move more' : 'split it into smaller moves'}`
  }
  const wait = waitFor(bucket, amount)
  return `Only ${formatAmount(bucket.tokens)} can move${fast ? ' fast' : ''} on this route right now; this amount fits ${wait == null ? 'later' : inTime(wait)}${fast ? ', or switch Fast off' : ''}`
}

const FAST_UNAVAILABLE = {
  chain: 'This chain finalizes within seconds, so every move is already quick.',
  pool: 'This coin launched before fast moves were set up, so it always waits for finality.',
  lane: 'Chainlink does not take fast moves on this route yet, so it waits for finality.',
}

// Why fast is off, with the real error when the quote failed for another reason
const fastUnavailableText = (status) =>
  status.reason === 'error' ? `Fast moves could not be quoted (${status.message}), so it waits for finality.` : FAST_UNAVAILABLE[status.reason]

const parseAmount = (value) => {
  try {
    const amount = parseEther(value || '0')
    return amount > 0n ? amount : null
  } catch {
    return null
  }
}

/** Moves coins between any two live chains over Chainlink CCIP: burned here, minted there. */
export default function BridgeCard({ launch, markets, balances, onDone }) {
  const connectRef = useRef(null)
  const { address } = useEvmWallet()
  const { send, pending } = useSendTx()
  const [route, setRoute] = useState({ from: null, to: null })
  const [value, setValue] = useState('')
  const [sent, setSent] = useState(null)
  const [wantFast, setWantFast] = useState(true)

  // Any live chain to any other; a pick that is no longer live falls back to the first ones that are
  const live = LAUNCH_CHAIN_KEYS.filter((key) => markets?.[key]?.launched)
  const from = live.includes(route.from) ? route.from : (live[0] ?? LAUNCH_CHAIN_KEYS[0])
  const to = live.includes(route.to) && route.to !== from ? route.to : (live.find((key) => key !== from) ?? from)
  const pickFrom = (key) => setRoute({ from: key, to: key === to ? from : to })
  const pickTo = (key) => setRoute({ from: key === from ? to : from, to: key })
  const source = LAUNCH_CHAINS[from]
  const destination = LAUNCH_CHAINS[to]
  const bothLive = live.length > 1
  const amount = parseAmount(value)
  const settled = useDebounced(amount)
  const receiver = address || launch.creator

  // Asked again every minute: Chainlink can open fast moves on a lane at any time
  const { data: fastStatus } = useSWR(bothLive ? ['fast', from, to, launch.token, launch.ccipPool] : null, () =>
    fastTransferStatus(from, to, launch.token, launch.ccipPool, receiver),
  { refreshInterval: 60_000 })
  const fast = wantFast && Boolean(fastStatus?.available)
  const minutes = source.transferMinutes[fast ? 'fast' : 'finality']

  // What Chainlink's pool lets leave this chain for that one right now, shared by every holder
  const { data: limits, mutate: setLimits } = useSWR(bothLive && launch.ccipPool ? ['bridge-limits', from, to, launch.ccipPool] : null, () =>
    readBridgeLimits(from, to, launch.ccipPool),
  { refreshInterval: 30_000 })
  const bucket = limits?.[fast ? 'fast' : 'normal']

  const { data: fee } = useSWR(bothLive && settled ? ['ccip-fee', from, to, launch.token, receiver, settled.toString(), fast] : null, () =>
    quoteCcipFee(from, to, launch.token, receiver, settled, { fast })
      .then(({ fee: quoted }) => ({ value: quoted }))
      .catch((error) => ({ error: error.shortMessage || 'CCIP would not quote this transfer' })),
  )
  // The gas coin the fee is paid in, and the cap in that coin: null while its price is unknown
  const gasCoin = nativePair(from)
  const { data: usd, isLoading: pricesLoading } = usePairPrices()
  const feeCap = fromWei(FEE_CAP, gasCoin, usd)
  const feeProblem =
    fee?.value == null || (feeCap == null && pricesLoading)
      ? null
      : feeCap == null
        ? `The ${gasCoin.symbol} price is unavailable, so the CCIP fee cannot be checked. Try again shortly`
        : fee.value > feeCap
          ? `The CCIP fee (${formatPair(fee.value, gasCoin)}) is over the ${formatPair(feeCap, gasCoin)} cap`
          : null

  const held = balances?.[from]?.balance
  const problem = !amount
    ? null
    : held != null && held < amount
      ? `You hold ${formatAmount(held)} on ${source.shortName}`
      : limitProblem(bucket, amount, fast) || fee?.error || feeProblem

  const submit = async () => {
    if (!address) return connectRef.current?.open()
    if (!amount || problem) return
    const chainId = source.chain.id

    // The bucket drains with every holder's move, so ask again before any signature
    const fresh = await readBridgeLimits(from, to, launch.ccipPool).catch(() => null)
    if (fresh) {
      setLimits(fresh, { revalidate: false })
      if (limitProblem(fresh[fast ? 'fast' : 'normal'], amount, fast)) return
    }

    const allowance = await publicClient(from).readContract({ address: launch.token, abi: artifacts.tokenAbi, functionName: 'allowance', args: [address, source.router] })
    if (allowance < amount) {
      const ok = await send({ chainId, label: 'Allow CCIP this amount', address: launch.token, abi: artifacts.tokenAbi, functionName: 'approve', args: [source.router, amount] }).catch(() => null)
      if (!ok) return
    }

    // Fresh fee and message right before signing
    const quoted = await quoteCcipFee(from, to, launch.token, address, amount, { fast }).catch(() => null)
    if (!quoted || feeCap == null || quoted.fee > feeCap) return
    const receipt = await send({
      chainId,
      label: `Send ${launch.symbol} to ${destination.name}${fast ? ' (fast)' : ''}`,
      address: source.router,
      abi: ccipRouterAbi,
      functionName: 'ccipSend',
      args: [destination.selector, quoted.message],
      value: quoted.fee,
    }).catch(() => null)
    if (!receipt) return

    setValue('')
    setSent({ hash: receipt.transactionHash, to: destination.name, minutes })
    await postJson('/api/v1/launchpad/transfers', { chainId, txHash: receipt.transactionHash }).catch(() => {})
    onDone()
  }

  return (
    <section className={styles.card}>
      <h2 className={styles.card__title}>
        Bridge between chains{' '}
        <InfoHint label="Bridge between chains">
          Chainlink CCIP burns the coins on this chain and mints the same amount on the other. The worldwide supply stays the
          same. By default CCIP waits until the sending chain has finalized, up to about 25 minutes. A fast move waits only a set number of
          blocks, a minute or two, at no extra charge. Chains that finalize within seconds need no fast move. Each route
          also has an hourly limit, shared by every holder, with a smaller one for fast moves. Every move uses part of it and it
          refills over the hour; the box above the fee shows what is free right now. The limits were set in Chainlink&rsquo;s pool when the coin launched and no one can change them.
        </InfoHint>
      </h2>

      {/* What carries the coin, named once: the bridge is Chainlink's, the token is a CCT */}
      <p className={styles.protocols}>
        <a href="https://docs.chain.link/ccip" target="_blank" rel="noopener noreferrer" className={styles.protocols__chainlink}>
          <img src="/launchpad/chainlink.svg" alt="" width={12} height={12} />
          Chainlink CCIP
        </a>
        bridge · <a href="https://docs.chain.link/ccip/concepts/cross-chain-token" target="_blank" rel="noopener noreferrer">Cross-Chain Token (CCT)</a>{' '}
        burn and mint, the same coin on every side
      </p>

      {!bothLive ? (
        <p className={styles.card__note}>Bridging opens once the coin is live on two chains.</p>
      ) : (
        <>
          <div className={styles.route}>
            <RouteEnd label="From" value={from} chains={live} onChange={pickFrom} />
            <button type="button" className={styles.route__flip} aria-label="Swap direction" onClick={() => setRoute({ from: to, to: from })}>
              <ArrowsLeftRightIcon size={16} aria-hidden="true" />
            </button>
            <RouteEnd label="To" value={to} chains={live} onChange={pickTo} />
          </div>
          <TextField
            label="Amount"
            value={value}
            inputMode="decimal"
            placeholder="0"
            trailing={launch.symbol}
            hint={held != null ? `Balance on ${source.shortName}: ${formatAmount(held)}` : undefined}
            error={problem}
            onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))}
          />
          <div className={styles.bridge__percents} role="group" aria-label={`Percentage of your ${source.shortName} balance`}>
            {PERCENTS.map((percent) => (
              <button
                key={percent}
                type="button"
                disabled={held == null || held <= 0n || Boolean(pending)}
                onClick={() => setValue(formatEther((held * BigInt(percent)) / 100n))}
              >
                {percent}%
              </button>
            ))}
          </div>
          <div className={styles.fast}>
            <div className={styles.fast__text}>
              <strong>Fast</strong>
              <span>{fastStatus && !fastStatus.available ? fastUnavailableText(fastStatus) : `Waits ${source.fastBlockDepth} blocks, not finality`}</span>
            </div>
            <ToggleSwitch
              checked={fast}
              disabled={!fastStatus?.available}
              aria-label="Fast move"
              onChange={(event) => setWantFast(event.target.checked)}
            />
          </div>
          {bucket && <BridgeLimit bucket={bucket} amount={amount} fast={fast} destination={destination.shortName} />}
          <p className={styles.card__quote}>
            {fee?.value != null ? `CCIP fee ${formatPair(fee.value, gasCoin)} plus gas, paid on ${source.shortName}` : 'Enter an amount for the CCIP fee'} · arrives in about{' '}
            {minutes} min
          </p>
          <button type="button" className={styles.card__button} disabled={Boolean(pending) || (address && (!amount || Boolean(problem) || fee?.value == null))} onClick={submit}>
            {pending ? <Spinner size={16} color="currentColor" label={pending} /> : !address ? 'Connect a wallet' : `Send to ${destination.shortName}`}
          </button>
          {sent && <Delivery key={sent.hash} sent={sent} onLanded={onDone} />}
        </>
      )}
      <WalletConnectDialog ref={connectRef} />
    </section>
  )
}

/** How much of the route's shared, refilling allowance is free right now. */
function BridgeLimit({ bucket, amount, fast, destination }) {
  const share = bucket.capacity > 0n ? Number((bucket.tokens * 1000n) / bucket.capacity) / 10 : 0
  const over = Boolean(amount) && amount > bucket.tokens
  const refill = bucket.rate > 0n ? Number(bucket.capacity / bucket.rate) / 3_600 : null

  return (
    <div className={styles.limit}>
      <div className={styles.limit__head}>
        <span>
          {fast ? 'Fast limit' : 'Bridge limit'} to {destination}
        </span>
        <strong>
          {formatAmount(bucket.tokens)} of {formatAmount(bucket.capacity)} free
        </strong>
      </div>
      <div className={styles.limit__track} aria-hidden="true">
        <span className={clsx(styles.limit__fill, over && styles['limit__fill--short'])} style={{ width: `${share}%` }} />
      </div>
      <p className={styles.limit__note}>
        This coin&rsquo;s bridge limit, set at launch and enforced by Chainlink, is shared by every holder.
        {refill ? ` It refills over ${hours.format(refill)}.` : ''}
      </p>
    </div>
  )
}

/** The last send's fate, asked of the transfers API (which asks the CCIP explorer) every 15s until it settles. */
function Delivery({ sent, onLanded }) {
  const { data } = useSWR(`/api/v1/launchpad/transfers?tx=${sent.hash}`, fetchData, {
    refreshInterval: (latest) => (latest?.[0]?.status && latest[0].status !== 'sent' ? 0 : 15_000),
    onSuccess: (latest) => {
      if (latest?.[0]?.status === 'delivered') onLanded()
    },
  })
  const status = data?.[0]?.status ?? 'sent'
  const text = {
    sent: `In flight to ${sent.to}, arrives in about ${sent.minutes} min`,
    delivered: `Delivered on ${sent.to}`,
    failed: `Delivery failed on ${sent.to}; it can be retried manually on the CCIP explorer`,
  }[status]

  return (
    <div className={styles.delivery} aria-live="polite">
      <span className={clsx(styles.delivery__state, styles[`delivery__state--${status}`])}>
        {status === 'sent' && <Spinner size={14} color="currentColor" label="In flight" />}
        {text}
      </span>
      <a className={styles.card__track} href={`https://ccip.chain.link/tx/${sent.hash}`} target="_blank" rel="noopener noreferrer">
        Track on the CCIP explorer <ArrowSquareOutIcon size={14} aria-hidden="true" />
      </a>
    </div>
  )
}

/** One end of the route: the chain's mark and a native select over the live chains. */
function RouteEnd({ label, value, chains, onChange }) {
  return (
    <label className={styles.route__end}>
      <img src={LAUNCH_CHAINS[value].iconUrl} alt="" width={20} height={20} />
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {chains.map((key) => (
          <option key={key} value={key}>
            {LAUNCH_CHAINS[key].shortName}
          </option>
        ))}
      </select>
    </label>
  )
}

