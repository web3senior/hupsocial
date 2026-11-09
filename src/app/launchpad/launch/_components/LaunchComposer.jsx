'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import useSWR from 'swr'
import { ArrowLeftIcon, ArrowSquareOutIcon, CheckIcon, CopyIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import { erc20Abi, isAddress, parseEther, parseUnits, zeroAddress } from 'viem'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import TextField from '@/components/ui/TextField'
import SegmentedControl from '@/components/ui/SegmentedControl'
import InfoHint from '@/components/ui/InfoHint'
import { Spinner } from '@/components/Loading'
import NativeDialog from '@/components/ui/NativeDialog'
import { toast } from '@/components/NextToast'
import { openConnect } from '@/lib/connectDialog'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS, launchChainById, MAX_OPENING_BUY_BPS } from '@/config/launchpadChains'
import { isNativePair, pairByAddress, pairsFor } from '@/config/launchpadStocks'
import { useClientMounted } from '@/hooks/useClientMount'
import { useNow } from '@/hooks/launchpad/useNow'
import { useDebounced } from '@/hooks/launchpad/useDebounced'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { postJson, useSendTx } from '@/hooks/launchpad/useSendTx'
import { formatAmount, formatBps, formatPair, formatPairPrice, shortAddress } from '@/lib/launchpad/format'
import { publicClient } from '@/lib/launchpad/market'
import { coinVaults } from '@/lib/launchpad/feeDestination'
import { fromWei, pairUsd } from '@/lib/launchpad/pairs'
import {
  artifacts,
  BPS,
  buildParams,
  chainsOf,
  CREATOR_SHARE_LABEL,
  deserializeParams,
  equalShares,
  FEE_LABEL,
  LAUNCH_WINDOW_SECONDS,
  launchWindowOf,
  localSupply,
  pairOf,
  planLaunchBy,
  predictLaunch,
  PROTOCOL_SHARE_LABEL,
  serializeParams,
  SUPPLY_LABEL,
  SUPPLY_UNIT,
  totalSupplyOf,
} from '@/lib/launchpad/protocol'
import PicturePicker from './PicturePicker'
import styles from './LaunchComposer.module.scss'
import flow from './LaunchFlow.module.scss'

const DRAFT_KEY = 'hup_coins_launch_draft'

// Hup's own coin name and ticker: no launch may claim them. Compared after folding case, width and
// punctuation, so "$hup", "H.U.P" and fullwidth "ＨＵＰ" are caught too.
const RESERVED = new Set(['hup'])
const RESERVED_MESSAGE = 'Reserved for Hup'
const isReserved = (text) => RESERVED.has(String(text).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))

// A fresh nonce per draft: the same name launched twice by one wallet still lands at a new address
const freshNonce = () => Math.floor(Math.random() * 2 ** 48)

// Opening-buy sizes offered, in bps of each chain's market; the factory caps it at MAX_OPENING_BUY_BPS
const BUY_SIZES = [50, 100, 200, 500].filter((bps) => bps <= MAX_OPENING_BUY_BPS)
const MAX_BUY_LABEL = `${MAX_OPENING_BUY_BPS / 100}%`
// A custom size typed as a percent: whole bps from 0.01% up to the cap, or null when it is not one
const parseBuyPercent = (text) => {
  if (!/^\d*\.?\d+$/.test(String(text).trim())) return null
  const bps = Math.round(Number(text) * 100)
  return bps >= 1 && bps <= MAX_OPENING_BUY_BPS ? bps : null
}

// `split` is 'equal' (the default) or 'custom'. Anything else, such as the retired 'main' from an
// older draft, reads as equal: custom shares can express any main-chain split.
const EMPTY = {
  // The chains this coin launches on, any of the factory's; null follows where the factory is placed
  chains: null,
  name: '',
  symbol: '',
  description: '',
  openingValue: '1',
  imageUrl: '',
  split: 'equal',
  shares: Object.fromEntries(LAUNCH_CHAIN_KEYS.map((key) => [key, String(equalShares()[key] / 100)])),
  // What each chain pairs with: ETH or a listed stock's address (config/launchpadStocks.js)
  pairs: Object.fromEntries(LAUNCH_CHAIN_KEYS.map((key) => [key, zeroAddress])),
  feeRecipient: '',
  nonce: null,
  // The exact params, frozen as the first chain is signed (see Composer)
  locked: null,
  // Where the creator's fee share goes: 'me', the coin's 'staking' or 'buyback' vault, or a 'custom'
  // address (feeRecipient); feeLock locks it on each chain right after that chain launches
  feeTo: 'me',
  feeLock: false,
}

const WINDOW_HOURS = Math.round(LAUNCH_WINDOW_SECONDS / 3_600)
// A launch window planned on page load is kept at the first signature unless it has lost more than
// this, so the address previewed is usually the one that lands
const STALE_PLAN_SECONDS = 3_600

/**
 * The largest opening buy that stays under the factory's cap (MAX_OPENING_BUY_BPS of the chain's own
 * market), whatever the curve does: at the opening price, after the 1% fee, it buys exactly the cap,
 * and the price only rises as it fills, so the real amount is a little less. Above it the launch
 * reverts. `openingValue` prices the whole worldwide supply, so the chain's share scales it down.
 */
const maxOpeningBuy = (openingValue, market, totalSupply) =>
  (openingValue * market * BigInt(MAX_OPENING_BUY_BPS) * 100n) / (totalSupply * BigInt(BPS) * 99n)

function readDraft() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || '{}')
    return { ...EMPTY, ...stored, pairs: { ...EMPTY.pairs, ...stored.pairs } }
  } catch {
    return EMPTY
  }
}

function writeDraft(draft) {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // Storage blocked: the form still works, it just forgets on reload
  }
}

// The four characters after 0x and the last four are marked: the parts people check an address by
function MarkedAddress({ address }) {
  return (
    <>
      0x<mark className={styles.preview__mark}>{address.slice(2, 6)}</mark>
      {address.slice(6, -4)}
      <mark className={styles.preview__mark}>{address.slice(-4)}</mark>
    </>
  )
}

// The draft lives in this browser only, so the form renders once the client can read it
export default function LaunchComposer() {
  const mounted = useClientMounted()
  return mounted ? <Composer /> : null
}

function Composer() {
  const router = useRouter()
  const dialogRef = useRef(null)
  const { address, chainId } = useEvmWallet()
  const { send, pending } = useSendTx()
  const { data: stack } = useSWR('/api/v1/launchpad/stack', fetchData)
  // The draft is kept across reloads: the second chain must be signed with exactly the first's params
  const [draft, setDraft] = useState(() => {
    const stored = readDraft()
    return stored.nonce == null ? { ...stored, nonce: freshNonce() } : stored
  })
  // The opening buy as a share of each chain's market, in bps; 0 is no buy
  // Each chain's opening buy, as a share of that chain's market in bps: a creator may buy on one
  // chain and not another. `buyCustom` holds a chain's typed percent while Custom is chosen there.
  const [buyOn, setBuyOn] = useState(false)
  const [buyBps, setBuyBps] = useState({})
  const [buyCustom, setBuyCustom] = useState({})
  const [step, setStep] = useState('info')
  const [agreed, setAgreed] = useState(false)
  const [launching, setLaunching] = useState(null)
  const [launchError, setLaunchError] = useState(null)
  const { data: usd } = usePairPrices()
  const now = useNow()
  // When this page planned the launch window; the first signature freezes it with the params
  const [plannedAt] = useState(() => Math.floor(Date.now() / 1000))
  // The coin's chains: frozen with the params once signed, else the creator's pick, else every
  // chain the factory is placed on
  const chains = useMemo(() => {
    if (draft.locked) return chainsOf(deserializeParams(draft.locked))
    if (draft.chains?.length) return LAUNCH_CHAIN_KEYS.filter((key) => draft.chains.includes(key))
    const placed = stack?.factory ? LAUNCH_CHAIN_KEYS.filter((key) => stack.chains[key]) : []
    const preferred = launchChainById(chainId)?.key
    return [placed.includes(preferred) ? preferred : (placed[0] ?? LAUNCH_CHAIN_KEYS[0])]
  }, [draft.locked, draft.chains, stack, chainId])
  // The chains this factory is placed on: the only ones a launch can go to today
  const placedChains = stack?.factory ? LAUNCH_CHAIN_KEYS.filter((key) => stack.chains[key]) : []

  // Any edit unfreezes the params: they are frozen again by the next signature
  const update = (patch) =>
    setDraft((current) => {
      const next = { ...current, ...patch, locked: null }
      writeDraft(next)
      return next
    })

  // Every chain must be signed with byte-identical params, or the coin lands at another address.
  // A stock chain's opening value follows the stock's price, which moves between signatures, so
  // the params are frozen in the draft as the first chain is signed and reused from then on.
  const built = useMemo(() => {
    try {
      if (draft.locked) {
        const params = deserializeParams(draft.locked)
        const shares = Object.fromEntries(chainsOf(params).map((key) => [key, Number((localSupply(key, params) * BigInt(BPS)) / SUPPLY_UNIT)]))
        return { params, shares }
      }
      const shares = draft.split === 'custom'
        ? Object.fromEntries(chains.map((key) => [key, Math.round(Number(draft.shares[key]) * 100)]))
        : equalShares(chains)
      if (!/^\d+(\.\d+)?$/.test(String(draft.openingValue).trim())) throw new Error('Set a starting value in ETH')
      const openingWei = parseEther(String(draft.openingValue).trim())
      // One opening price everywhere: a stock chain opens at the same ETH value, restated in shares
      const pairs = Object.fromEntries(
        chains.map((key) => {
          const pair = pairByAddress(draft.pairs[key], key)
          const openingValue = fromWei(openingWei, pair, usd)
          if (openingValue == null) throw new Error(`Waiting for the ${pair.symbol} price`)
          return [key, { quote: pair.address, openingValue }]
        }),
      )
      // The launch window is part of the params: every chain launches inside it, or never
      const launchBy = planLaunchBy(plannedAt)
      const params = buildParams({ name: draft.name, symbol: draft.symbol, chains, pairs, shares, launchBy, nonce: draft.nonce ?? 0 })
      return { params, shares }
    } catch (error) {
      return { error: error.message }
    }
  }, [draft, chains, usd, plannedAt])

  // The params hold only the coin's own chains; a chain left out still shows its draft pair
  const pairFor = (key) => (built.params && chains.includes(key) ? pairByAddress(pairOf(key, built.params).quote, key) : pairByAddress(draft.pairs[key], key)) ?? pairsFor(key)[0]

  const factory = stack?.factory
  const factoryMissing = stack && !factory
  // Each chain launches on its own, so a chain without the factory yet only holds back itself
  const unplaced = stack && factory ? chains.filter((key) => !stack.chains[key]) : []
  const notPlaced = (key) => unplaced.includes(key)
  const prediction = useMemo(() => (factory && address && built.params ? predictLaunch(factory, address, built.params) : null), [factory, address, built.params])

  // Which chains already hold this exact coin
  const { data: chainState = {}, mutate: setChainState } = useSWR(prediction ? ['launched-on', prediction.token] : null, async () =>
    Object.fromEntries(
      await Promise.all(
        chains.map(async (key) => {
          const code = await publicClient(key)
            .getCode({ address: prediction.token })
            .catch(() => undefined)
          return [key, Boolean(code && code !== '0x')]
        }),
      ),
    ),
  )

  // A stock must exist on the chain it pairs with there: the factory refuses one that does not
  const stockKeys = chains.filter((key) => pairFor(key).kind === 'stock')
  const { data: stockPlaced = {} } = useSWR(stockKeys.length ? ['stock-placed', ...stockKeys.map((key) => `${key}:${pairFor(key).address}`)] : null, async () =>
    Object.fromEntries(
      await Promise.all(
        stockKeys.map(async (key) => {
          const code = await publicClient(key)
            .getCode({ address: pairFor(key).address })
            .catch(() => undefined)
          return [key, Boolean(code && code !== '0x')]
        }),
      ),
    ),
  )
  const stockMissing = (key) => pairFor(key).kind === 'stock' && stockPlaced[key] === false

  const launchedCount = chains.filter((key) => chainState[key]).length
  const started = launchedCount > 0
  const chainsLocked = started || Boolean(draft.locked)

  // Hup lists one coin per ticker: checked as it is typed, so nobody signs a coin Hup will not list
  const tickerQuery = useDebounced(
    draft.symbol.trim()
      ? new URLSearchParams({ symbol: draft.symbol, token: prediction?.token ?? '' }).toString()
      : '',
  )
  const { data: ticker } = useSWR(tickerQuery && !started ? `/api/v1/launchpad/tickers?${tickerQuery}` : null, fetchData)
  const symbolReserved = !started && isReserved(draft.symbol)
  const nameReserved = !started && isReserved(draft.name)
  const tickerError = symbolReserved
    ? RESERVED_MESSAGE
    : !started && ticker && !ticker.available ? ticker.reason : null
  const nameError = nameReserved ? RESERVED_MESSAGE : null
  const feeRecipientError = draft.feeTo === 'custom' && !isAddress(draft.feeRecipient) ? 'Not a wallet address' : null

  // Where each chain pays the creator's fee share. Vaults are CREATE2'd from their settings, so the
  // coin's vault address is known before either exists, and fees that reach it early wait there.
  // Each chain's vaults name that chain's pool and pair, so their addresses can differ per chain.
  const recipientFor = (key, token = prediction?.token) => {
    if (!token) return null
    const vaults = coinVaults(key, token, pairFor(key).address)
    if (draft.feeTo === 'staking') return vaults.staking
    if (draft.feeTo === 'buyback') return vaults.buyback
    if (draft.feeTo === 'custom') return isAddress(draft.feeRecipient) ? draft.feeRecipient : null
    return zeroAddress
  }
  const feeToText = {
    me: 'Your fee share comes to you. You can point it at a staking or buyback vault later.',
    staking: 'Your fee share goes to the coin\u2019s staking vault: people who stake the coin earn it.',
    buyback: 'Your fee share goes to the coin\u2019s buyback vault: it buys the coin back and burns it.',
    custom: 'Your fee share goes to the address you enter: a wallet, a split, or any contract.',
  }[draft.feeTo ?? 'me']

  // Each chain's opening buy is in its own pair, and capped against its own opening value
  const maxBuyOf = (key) =>
    built.params ? maxOpeningBuy(pairOf(key, built.params).openingValue, localSupply(key, built.params), totalSupplyOf(built.params)) : null
  // The chosen share of each chain's market, at the opening price after the fee: the cap's own formula
  // at a smaller bps, so the biggest size is exactly the cap
  const bpsOf = (key) => {
    if (!buyOn) return 0
    if (key in buyCustom) return parseBuyPercent(buyCustom[key]) ?? 0
    return buyBps[key] ?? 0
  }
  const customError = (key) => (key in buyCustom && parseBuyPercent(buyCustom[key]) == null ? `0.01% to ${MAX_BUY_LABEL}` : null)
  const buyOf = (key) => {
    const max = maxBuyOf(key)
    const bps = bpsOf(key)
    return max == null || !bps ? 0n : (max * BigInt(bps)) / BigInt(MAX_OPENING_BUY_BPS)
  }

  // What the wallet holds of each chain's pair, to stop a launch it cannot pay for
  const { data: balances = {} } = useSWR(address && buyOn ? ['launch-balances', address, ...chains.map((key) => `${key}:${pairFor(key).address}`)] : null, async () =>
    Object.fromEntries(
      await Promise.all(
        chains.map(async (key) => {
          const pair = pairFor(key)
          const client = publicClient(key)
          const balance = await (isNativePair(pair)
            ? client.getBalance({ address })
            : client.readContract({ address: pair.address, abi: erc20Abi, functionName: 'balanceOf', args: [address] })
          ).catch(() => null)
          return [key, balance]
        }),
      ),
    ),
  )
  const shortOn = chains.filter((key) => !chainState[key] && balances[key] != null && balances[key] < buyOf(key))

  // Where every chain must launch: the frozen window once signed, else the one this page would freeze
  const { opensAt, closesAt } = launchWindowOf(built.params)
  // An unfrozen plan is renewed when it freezes, so it is always open now
  const windowState = !built.params
    ? null
    : !draft.locked
      ? 'open'
      : now < opensAt ? 'early' : now > closesAt ? 'closed' : 'open'

  // Freeze before signing: a reload between chains must rebuild exactly these params. Returns them,
  // since the draft only updates on the next render.
  const freeze = () => {
    if (draft.locked) return built.params
    // A page left open for hours renews its plan, so the window keeps (almost) its full span
    const fresh = planLaunchBy(now)
    const params = fresh - Number(built.params.launchBy) > STALE_PLAN_SECONDS ? { ...built.params, launchBy: BigInt(fresh) } : built.params
    const locked = serializeParams(params)
    setDraft((current) => {
      const next = { ...current, locked }
      writeDraft(next)
      return next
    })
    return params
  }

  const launchOn = async (key) => {
    const network = LAUNCH_CHAINS[key]
    const pair = pairFor(key)
    const buy = buyOf(key)

    const params = freeze()
    const { token } = predictLaunch(factory, address, params)

    // A stock opening buy is pulled by the factory, so it needs the exact allowance first
    if (pair.kind === 'stock' && buy > 0n) {
      const allowance = await publicClient(key).readContract({ address: pair.address, abi: erc20Abi, functionName: 'allowance', args: [address, factory] })
      if (allowance < buy) {
        const approved = await send({
          chainId: network.chain.id,
          label: `Allow the launch to spend ${formatPair(buy, pair)}`,
          address: pair.address,
          abi: erc20Abi,
          functionName: 'approve',
          args: [factory, buy],
        }).catch(() => null)
        if (!approved) return false
      }
    }

    const receipt = await send({
      chainId: network.chain.id,
      label: `Launch ${params.symbol} on ${network.name}`,
      address: factory,
      abi: artifacts.factoryAbi,
      functionName: 'launch',
      args: [params, recipientFor(key, token) ?? zeroAddress, buy],
      // Only the gas coin travels as value
      value: isNativePair(pair) ? buy : 0n,
    }).catch(() => null)
    if (!receipt) return false

    setChainState((current) => ({ ...current, [key]: true }), { revalidate: false })

    // Locked right away, so holders can count on where the fees go
    if (draft.feeLock && draft.feeTo !== 'me') {
      const client = publicClient(key)
      const [record, locker] = await Promise.all([
        client.readContract({ address: factory, abi: artifacts.factoryAbi, functionName: 'getLaunch', args: [token] }),
        client.readContract({ address: factory, abi: artifacts.factoryAbi, functionName: 'locker' }),
      ])
      await send({
        chainId: network.chain.id,
        label: `Lock where your fees go on ${network.name}`,
        address: locker,
        abi: artifacts.lockerAbi,
        functionName: 'lockFeeRecipient',
        args: [record.positionTokenId],
      }).catch(() => null)
    }

    await postJson('/api/v1/launchpad', {
      token,
      creator: address,
      params: serializeParams(params),
      description: draft.description,
      imageUrl: draft.imageUrl || undefined,
    }).catch((error) => console.error('[launch] record failed:', error.message))
    // The opening buy is a swap inside the launch transaction; record it like any trade, after the launch row exists
    if (buy > 0n) {
      await postJson('/api/v1/launchpad/trades', { chainId: network.chain.id, txHash: receipt.transactionHash, token }).catch((error) =>
        console.error('[launch] opening buy record failed:', error.message),
      )
    }
    return true
  }

  const startOver = () => {
    const next = { ...EMPTY, nonce: freshNonce() }
    writeDraft(next)
    setDraft(next)
    setBuyOn(false)
    setBuyBps({})
    setBuyCustom({})
    setAgreed(false)
    setLaunchError(null)
    setStep('info')
  }

  // Every chain opens at this price, each in its own pair: whole units per token at 18 decimals,
  // since against an 8-decimal stock a token costs less than one base unit
  const openingPriceOf = (key) =>
    built.params ? (pairOf(key, built.params).openingValue * 10n ** 36n) / (SUPPLY_UNIT * 10n ** BigInt(pairFor(key).decimals)) : null
  const shareText = (key) => (built.shares ? String(built.shares[key] / 100) : '')

  // The dialog is the page: open on arrival, back to the launchpad when closed
  useEffect(() => {
    dialogRef.current?.open()
  }, [])
  // The success screen is for the launch just made. A draft found already live everywhere is
  // finished business: it gives way to a fresh coin rather than greeting every later visit.
  const allLaunched = started && launchedCount === chains.length
  const shownStep = step
  useEffect(() => {
    if (allLaunched && step === 'info') startOver()
  }, [allLaunched, step])
  // Leaving the success screen forgets the stored draft, without redrawing the form on the way out
  const forgetDraft = () => writeDraft({ ...EMPTY, nonce: freshNonce() })
  const remaining = chains.filter((key) => !chainState[key])
  const symbol = draft.symbol || 'TICKER'
  const named = Boolean(draft.name.trim() && draft.symbol.trim())

  const reviewBlocker = !named
    ? 'Add a name and ticker'
    : nameError || tickerError || feeRecipientError || built.error
      || (factoryMissing && 'Launching is switched off')
      || (remaining.some(notPlaced) && 'A chosen chain is not available yet')
      || (remaining.some(stockMissing) && 'A chosen pair is not deployed yet')
      || (chains.length > 1 && windowState !== 'open' && 'The launch window is not open')
      || (buyOn && remaining.some(customError) && 'Fix the buy size')
      || (shortOn.length > 0 && 'Insufficient funds')
      || null

  // Launch the chains still missing, one signature each; any failure returns to the review
  const launchAll = async () => {
    setLaunchError(null)
    setStep('launching')
    for (const key of remaining) {
      setLaunching(key)
      const ok = await launchOn(key)
      if (!ok) {
        setLaunching(null)
        setLaunchError(`${LAUNCH_CHAINS[key].name} did not launch. Nothing was charged for it; try again when ready.`)
        setStep('review')
        return
      }
    }
    setLaunching(null)
    setStep('live')
  }

  const coinUrl = prediction ? `${typeof window === 'undefined' ? '' : window.location.origin}/launchpad/${prediction.token}` : ''
  const share = async () => {
    try {
      await navigator.clipboard.writeText(coinUrl)
      toast('Link copied', 'success')
    } catch {
      toast(coinUrl, 'info')
    }
  }

  const avatar = (size, badge) => (
    <span className={flow.avatar} style={{ '--size': `${size}px` }}>
      {draft.imageUrl ? <img src={draft.imageUrl} alt="" /> : <span className={flow.avatar__initials}>{symbol.slice(0, 2)}</span>}
      {badge}
    </span>
  )
  const chainBadge = chains.length === 1 ? <img className={flow.avatar__chain} src={LAUNCH_CHAINS[chains[0]].iconUrl} alt="" /> : null
  const buyText = (key) => `${formatPair(buyOf(key), pairFor(key))}${pairUsd(pairFor(key), usd) ? ` · ${formatUsdValue(buyOf(key), pairFor(key), usd)}` : ''}`

  const header = (title, back) => (
    <header className={flow.header}>
      {back ? (
        <button type="button" className={flow.header__icon} onClick={back} aria-label="Back"><ArrowLeftIcon size={20} aria-hidden="true" /></button>
      ) : <span className={flow.header__spacer} />}
      <h2 className={flow.header__title}>{title}</h2>
      <button type="button" className={flow.header__icon} onClick={() => dialogRef.current?.close()} aria-label="Close"><XIcon size={20} aria-hidden="true" /></button>
    </header>
  )

  return (
    <NativeDialog
      ref={dialogRef}
      className={flow.dialog}
      aria-label="Launch a coin"
      // A launch in flight cannot be walked away from by Esc
      onCancel={(event) => { if (shownStep === 'launching') event.preventDefault() }}
      onClose={() => {
        // A finished launch is done with: the next visit starts a new coin
        if (step === 'live') forgetDraft()
        router.push('/launchpad')
      }}
    >
      {shownStep === 'info' && (
        <>
          {header('Token info')}
          <div className={flow.body}>
            {factoryMissing && (
              <p className={styles.composer__notice}><WarningIcon size={18} aria-hidden="true" /> Launching is switched off: set NEXT_PUBLIC_LAUNCHPAD_FACTORY_DEPLOYER to the wallet that placed the factory.</p>
            )}
            {started && !allLaunched && (
              <p className={styles.composer__notice}><WarningIcon size={18} aria-hidden="true" /> Live on {chains.filter((key) => chainState[key]).map((key) => LAUNCH_CHAINS[key].shortName).join(', ')}. Launch the rest to finish: the details are locked.</p>
            )}

            <PicturePicker value={draft.imageUrl} disabled={started} onChange={(imageUrl) => update({ imageUrl })} />

            <div className={flow.row}>
              <TextField label="Token name" value={draft.name} maxLength={64} disabled={started} placeholder="Lagoon" error={nameError} onChange={(e) => update({ name: e.target.value })} />
              <TextField
                label="Ticker symbol"
                value={draft.symbol}
                maxLength={16}
                disabled={started}
                placeholder="LAGN"
                error={tickerError}
                onChange={(e) => update({ symbol: e.target.value.toUpperCase().replace(/\s/g, '') })}
              />
            </div>
            <TextField
              label="Description"
              multiline
              rows={3}
              maxLength={280}
              value={draft.description}
              placeholder="What is it for?"
              hint={`${draft.description.length}/280`}
              onChange={(e) => update({ description: e.target.value })}
            />

            <fieldset className={flow.networks} disabled={chainsLocked}>
              <legend className={flow.label}>Network{chainsLocked && <small> · locked after the first signature</small>}</legend>
              <div className={flow.networks__grid}>
                {/* Only chains a coin can launch on today, plus any already chosen */}
                {LAUNCH_CHAIN_KEYS.filter((key) => !stack?.factory || stack.chains[key] || chains.includes(key)).map((key) => {
                  const on = chains.includes(key)
                  const unavailable = stack?.factory && !stack.chains[key]
                  return (
                    <label key={key} className={clsx(flow.network, on && flow['network--on'], unavailable && flow['network--off'])}>
                      <input
                        type="checkbox"
                        className={flow.network__input}
                        checked={on}
                        disabled={(on && chains.length === 1) || (!on && unavailable)}
                        onChange={() => update({ chains: on ? chains.filter((item) => item !== key) : [...chains, key] })}
                      />
                      <span className={flow.network__top}>
                        <img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={28} height={28} />
                        <span className={flow.network__check} aria-hidden="true">{on && <CheckIcon size={12} weight="bold" />}</span>
                      </span>
                      <strong>{LAUNCH_CHAINS[key].name}</strong>
                      <span className={flow.network__note}>
                        {unavailable ? 'Not available yet' : on && built.shares ? `Pairs with ${pairFor(key).symbol} · ${formatBps(built.shares[key])} of supply` : `Pairs with ${pairFor(key).symbol}`}
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>

            <section className={flow.card}>
              <div className={flow.card__head}>
                <div>
                  <strong>Creator fee</strong>
                  <p>Earn {CREATOR_SHARE_LABEL} of the {FEE_LABEL} fee on every trade, buys and sells.</p>
                </div>
              </div>
              <SegmentedControl
                label="Fee recipient"
                fullWidth
                size="sm"
                value={draft.feeTo ?? 'me'}
                onChange={(feeTo) => !started && update({ feeTo, feeLock: feeTo === 'me' ? false : draft.feeLock })}
                options={[
                  { value: 'me', label: 'Me' },
                  { value: 'staking', label: 'Stakers' },
                  { value: 'buyback', label: 'Buyback' },
                  { value: 'custom', label: 'Other' },
                ]}
              />
              {draft.feeTo === 'custom' && (
                <TextField
                  label="Fee recipient"
                  value={draft.feeRecipient}
                  placeholder="0x…"
                  disabled={started}
                  error={draft.feeRecipient ? feeRecipientError : null}
                  onChange={(e) => update({ feeRecipient: e.target.value.trim() })}
                />
              )}
              <p className={flow.hint}>{feeToText}</p>
              {draft.feeTo && draft.feeTo !== 'me' && (
                <label className={flow.check}>
                  <input type="checkbox" checked={Boolean(draft.feeLock)} disabled={started} onChange={(e) => update({ feeLock: e.target.checked })} />
                  Lock it for good, so holders can count on it (one more signature per chain)
                </label>
              )}
            </section>

            <section className={flow.card}>
              <div className={flow.card__head}>
                <div>
                  <strong>Buy at launch</strong>
                  <p>Bundle a ${symbol} buy with the launch, before anyone else can trade.</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={buyOn}
                  aria-label="Buy at launch"
                  className={clsx(flow.switch, buyOn && flow['switch--on'])}
                  disabled={allLaunched}
                  onClick={() => {
                    // First switched on: the cap on every chain, each adjustable below
                    if (!buyOn) setBuyBps((current) => Object.fromEntries(remaining.map((key) => [key, current[key] ?? MAX_OPENING_BUY_BPS])))
                    setBuyOn(!buyOn)
                  }}
                >
                  <span className={flow.switch__knob}>{buyOn && <CheckIcon size={12} weight="bold" />}</span>
                </button>
              </div>
              {buyOn && (
                <>
                  <p className={flow.hint}>Buy size per chain, as a share of that chain&rsquo;s supply. Capped at {MAX_BUY_LABEL} so every launch starts fair.</p>
                  <ul className={flow.buys}>
                    {remaining.map((key) => {
                      const custom = key in buyCustom
                      const bps = bpsOf(key)
                      const pick = (value) => {
                        setBuyCustom(({ [key]: _, ...rest }) => rest)
                        setBuyBps((current) => ({ ...current, [key]: value }))
                      }
                      return (
                        <li key={key} className={clsx(flow.buys__row, !bps && !custom && flow['buys__row--off'])}>
                          <div className={flow.buys__head}>
                            <span className={flow.buys__chain}>
                              <img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={20} height={20} />
                              {LAUNCH_CHAINS[key].name}
                            </span>
                            <span className={flow.buys__cost}>{bps && built.params ? buyText(key) : 'No buy'}</span>
                          </div>
                          <div className={flow.sizes__chips} role="radiogroup" aria-label={`Buy size on ${LAUNCH_CHAINS[key].name}`}>
                            <button type="button" role="radio" aria-checked={!custom && !buyBps[key]} className={clsx(flow.chip, !custom && !buyBps[key] && flow['chip--on'])} onClick={() => pick(0)}>
                              None
                            </button>
                            {BUY_SIZES.map((size) => (
                              <button key={size} type="button" role="radio" aria-checked={!custom && buyBps[key] === size} className={clsx(flow.chip, !custom && buyBps[key] === size && flow['chip--on'])} onClick={() => pick(size)}>
                                {formatBps(size)}
                              </button>
                            ))}
                            <button
                              type="button"
                              role="radio"
                              aria-checked={custom}
                              className={clsx(flow.chip, custom && flow['chip--on'])}
                              onClick={() => setBuyCustom((current) => (key in current ? current : { ...current, [key]: buyBps[key] ? String(buyBps[key] / 100) : '' }))}
                            >
                              Custom
                            </button>
                          </div>
                          {custom && (
                            <TextField
                              label={`Custom size on ${LAUNCH_CHAINS[key].shortName}`}
                              value={buyCustom[key]}
                              inputMode="decimal"
                              placeholder="0.4"
                              trailing="%"
                              autoFocus
                              error={buyCustom[key] ? customError(key) : null}
                              hint={buyCustom[key] && customError(key) ? undefined : `0.01% to ${MAX_BUY_LABEL} of this chain's supply`}
                              onChange={(e) => setBuyCustom((current) => ({ ...current, [key]: e.target.value.replace(/[^\d.]/g, '') }))}
                            />
                          )}
                          {bps > 0 && built.params && (
                            <span className={flow.buys__coin}>
                              {avatar(22)}
                              {formatAmount((localSupply(key, built.params) * BigInt(bps)) / BigInt(BPS))} {symbol}
                              <small>{formatBps(bps)} of {LAUNCH_CHAINS[key].shortName} supply</small>
                            </span>
                          )}
                          {shortOn.includes(key) && (
                            <span className={flow.buys__short}><WarningIcon size={13} aria-hidden="true" /> {formatPair(balances[key], pairFor(key))} available on {LAUNCH_CHAINS[key].shortName}</span>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
            </section>

            <details className={flow.advanced}>
              <summary>Advanced: starting value, pairs, supply split</summary>
              <div className={flow.advanced__body}>
                <section className={styles.section}>
                  <h3 className={styles.section__title}>
                    Starting value{' '}
                    <InfoHint label="Starting value">
                      What the whole supply of {SUPPLY_LABEL} coins is worth at the opening price. The supply goes on each chain&rsquo;s Uniswap v4 curve, so the price rises from there as people buy.
                    </InfoHint>
                  </h3>
                  <TextField
                    label="Whole supply is worth"
                    value={draft.openingValue}
                    inputMode="decimal"
                    disabled={started}
                    trailing="ETH"
                    onChange={(e) => update({ openingValue: e.target.value.replace(/[^\d.]/g, '') })}
                  />
                </section>

                <section className={styles.section}>
                  <h3 className={styles.section__title}>
                    Pairs{' '}
                    <InfoHint label="Pairs">
                      What each chain&rsquo;s market trades your coin against: its gas coin (ETH, or MON on Monad), or a tokenized stock. Every chain opens at the same price, its starting value restated in its own pair.
                    </InfoHint>
                  </h3>
                  {chains.map((key) => (
                    <div key={key} className={styles.section__pair}>
                      <span className={styles.section__pairChain}>
                        <img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={18} height={18} />
                        {LAUNCH_CHAINS[key].name}
                      </span>
                      <SegmentedControl
                        label={`${LAUNCH_CHAINS[key].name} pairs with`}
                        value={pairFor(key).address}
                        onChange={(pairAddress) => !started && !draft.locked && update({ pairs: { ...draft.pairs, [key]: pairAddress } })}
                        options={pairsFor(key).map((pair) => ({ value: pair.address, label: pair.symbol }))}
                      />
                      {pairFor(key).kind === 'stock' &&
                        (stockMissing(key) ? (
                          <p className={styles.section__missing}>{`${pairFor(key).symbol} is not deployed on ${LAUNCH_CHAINS[key].name} yet.`}</p>
                        ) : (
                          <StockInfo pair={pairFor(key)} price={pairUsd(pairFor(key), usd)} explorer={LAUNCH_CHAINS[key].explorer} />
                        ))}
                    </div>
                  ))}
                </section>

                {chains.length > 1 && (
                  <section className={styles.section}>
                    <h3 className={styles.section__title}>
                      Supply split{' '}
                      <InfoHint label="Supply">
                        One billion coins in all, shared between the chains&rsquo; markets. Most of the supply on one main chain keeps its market deep, where most of the trading will be.
                      </InfoHint>
                    </h3>
                    <SegmentedControl
                      label="Supply split"
                      value={draft.split === 'custom' ? 'custom' : 'equal'}
                      onChange={(split) => !started && update({ split })}
                      options={[{ value: 'equal', label: 'Equal' }, { value: 'custom', label: 'Custom' }]}
                    />
                    <div className={styles.section__row}>
                      {chains.map((key) => (
                        <TextField
                          key={key}
                          label={`${LAUNCH_CHAINS[key].name} share`}
                          value={draft.split === 'custom' ? draft.shares[key] : shareText(key)}
                          disabled={started || draft.split !== 'custom'}
                          inputMode="decimal"
                          trailing="%"
                          onChange={(e) => update({ shares: { ...draft.shares, [key]: e.target.value.replace(/[^\d.]/g, '') } })}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </details>
          </div>
          <footer className={flow.footer}>
            {!address ? (
              <button type="button" className={flow.primary} onClick={() => openConnect()}>Connect wallet</button>
            ) : (
              <button type="button" className={flow.primary} disabled={Boolean(reviewBlocker)} onClick={() => setStep('review')}>
                {reviewBlocker ?? 'Review'}
              </button>
            )}
          </footer>
        </>
      )}

      {shownStep === 'review' && (
        <>
          {header('Review', () => setStep('info'))}
          <div className={flow.body}>
            <section className={flow.summary}>
              {avatar(52, chainBadge)}
              <div className={flow.summary__text}>
                <strong>{draft.name} <span>{symbol}</span></strong>
                {draft.description && <p>{draft.description}</p>}
              </div>
            </section>
            <dl className={flow.facts}>
              <div><dt>Tradable</dt><dd>Immediately</dd></div>
              <div>
                <dt>Supply</dt>
                <dd>{SUPPLY_LABEL}{chains.length > 1 && built.shares && <small>{chains.map((key) => `${formatBps(built.shares[key])} ${LAUNCH_CHAINS[key].shortName}`).join(' · ')}</small>}</dd>
              </div>
              <div>
                <dt>Starting value</dt>
                <dd>{draft.openingValue} ETH<small>{chains.map((key) => `${LAUNCH_CHAINS[key].shortName} ${formatPairPrice(openingPriceOf(key), pairFor(key))}`).join(' · ')}</small></dd>
              </div>
              <div>
                <dt>Creator fee</dt>
                <dd>
                  {CREATOR_SHARE_LABEL} of the {FEE_LABEL} fee
                  <small>{draft.feeTo === 'me' ? `To you · ${address.slice(0, 6)}…${address.slice(-4)}` : draft.feeTo === 'custom' ? `To ${draft.feeRecipient.slice(0, 6)}…${draft.feeRecipient.slice(-4)}` : `To the ${draft.feeTo} vault`}{draft.feeLock && draft.feeTo !== 'me' ? ' · locked' : ''}</small>
                </dd>
              </div>
              <div>
                <dt>{chains.length === 1 ? 'Network' : 'Networks'}</dt>
                <dd className={flow.facts__chains}>
                  {chains.map((key) => <span key={key}><img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={18} height={18} />{LAUNCH_CHAINS[key].name}{chainState[key] && ' · live'}</span>)}
                </dd>
              </div>
              <div>
                <dt>Buy at launch</dt>
                <dd>
                  {remaining.some((key) => bpsOf(key) > 0) ? (
                    remaining.filter((key) => bpsOf(key) > 0).map((key) => (
                      <span key={key}>{LAUNCH_CHAINS[key].shortName} · {formatBps(bpsOf(key))}<small> {buyText(key)}</small></span>
                    ))
                  ) : 'None'}
                </dd>
              </div>
              {prediction && (
                <div><dt>Address</dt><dd><code className={flow.facts__address}><MarkedAddress address={prediction.token} /></code><small>The same on every chain</small></dd></div>
              )}
            </dl>
            <label className={clsx(flow.agree, agreed && flow['agree--on'])}>
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>
                <strong>I understand and agree</strong>
                Launches use one standard setup made for memecoins. The liquidity is locked for good, the details cannot change after the first signature, and every trade pays {FEE_LABEL}: {CREATOR_SHARE_LABEL} to the creator&rsquo;s recipient and {PROTOCOL_SHARE_LABEL} to Hup. I am responsible for judging whether this suits my coin.
              </span>
            </label>
            {launchError && <p className={flow.error} role="alert"><WarningIcon size={16} aria-hidden="true" /> {launchError}</p>}
          </div>
          <footer className={flow.footer}>
            <button type="button" className={flow.primary} disabled={!agreed || Boolean(reviewBlocker) || Boolean(pending)} onClick={launchAll}>
              {remaining.length > 1 ? `Launch on ${remaining.length} chains` : 'Launch now'}
            </button>
          </footer>
        </>
      )}

      {shownStep === 'launching' && (
        <div className={flow.progress} role="status" aria-live="polite">
          <span className={flow.progress__ring}>
            {avatar(72)}
            <span className={flow.progress__spinner}><Spinner size={92} color="var(--brand)" label="Launching" /></span>
          </span>
          <strong>{pending ? (pending.startsWith('Launch') ? 'Confirm in your wallet…' : pending) : 'Preparing launch'}</strong>
          <span className={flow.hint}>{launching ? `${LAUNCH_CHAINS[launching].name}: sign, then wait for the network to confirm.` : 'Getting everything ready.'}</span>
          {chains.length > 1 && (
            <ul className={flow.progress__chains}>
              {chains.map((key) => (
                <li key={key} className={clsx(flow.progress__chain, chainState[key] && flow['progress__chain--done'], launching === key && flow['progress__chain--active'])}>
                  <img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={16} height={16} />
                  {LAUNCH_CHAINS[key].shortName}
                  <span>{chainState[key] ? <CheckIcon size={13} weight="bold" aria-label="Live" /> : launching === key ? 'Signing' : 'Waiting'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {shownStep === 'live' && (
        <>
          <header className={flow.header}>
            <span className={flow.header__spacer} />
            <span />
            <button type="button" className={flow.header__icon} onClick={() => dialogRef.current?.close()} aria-label="Close"><XIcon size={20} aria-hidden="true" /></button>
          </header>
          <div className={clsx(flow.body, flow.live)}>
            {avatar(96, <span className={flow.live__badge}><CheckIcon size={14} weight="bold" aria-hidden="true" /></span>)}
            <h2 className={flow.live__title}>{draft.name || symbol} is live</h2>
            <section className={flow.summary}>
              {avatar(44, chainBadge)}
              <div className={flow.summary__text}>
                <strong>{draft.name} <span>{symbol}</span></strong>
                <p>Launched on {chains.map((key) => LAUNCH_CHAINS[key].name).join(', ')}, trading now</p>
              </div>
            </section>
            <div className={flow.live__actions}>
              <button type="button" className={flow.secondary} onClick={share}><CopyIcon size={18} aria-hidden="true" /> Share link</button>
              {prediction && <Link className={flow.primary} href={`/launchpad/${prediction.token}`} onClick={forgetDraft}>View token</Link>}
            </div>
            <button type="button" className={flow.link} onClick={startOver}>Launch another coin</button>
          </div>
        </>
      )}
    </NativeDialog>
  )
}

// What an amount of a pair is worth in dollars, from the pair price feed
const stockUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** The chosen stock: company and live price, then its contract with copy and explorer links. */
function StockInfo({ pair, price, explorer }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pair.address)
      toast('Address copied', 'success')
    } catch {
      toast('Could not copy the address', 'error')
    }
  }

  return (
    <div className={styles.stock}>
      <span className={styles.stock__name}>
        {pair.company} stock
        {price > 0 && <span className={styles.stock__price}>{stockUsd.format(price)}</span>}
      </span>
      <span className={styles.stock__contract}>
        <code className={styles.stock__address} title={pair.address}>{shortAddress(pair.address, 6)}</code>
        <button type="button" className={styles.stock__action} onClick={copy} aria-label={`Copy the ${pair.symbol} contract address`} title="Copy address">
          <CopyIcon size={14} aria-hidden="true" />
        </button>
        <a
          className={styles.stock__action}
          href={`${explorer}/token/${pair.address}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`View ${pair.symbol} on the explorer`}
          title="View on explorer"
        >
          <ArrowSquareOutIcon size={14} aria-hidden="true" />
        </a>
      </span>
    </div>
  )
}

function formatUsdValue(amount, pair, usd) {
  const value = (Number(amount) / 10 ** pair.decimals) * (pairUsd(pair, usd) ?? 0)
  return new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value)
}
