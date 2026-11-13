'use client'

import { useImperativeHandle, useRef, useState } from 'react'
import clsx from 'clsx'
import useSWR from 'swr'
import { ArrowClockwiseIcon, CoinsIcon, LockIcon, LockOpenIcon, PencilSimpleIcon, XIcon } from '@phosphor-icons/react'
import { formatUnits } from 'viem'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { toast } from '@/components/NextToast'
import NativeDialog from '@/components/ui/NativeDialog'
import Shimmer from '@/components/ui/Shimmer'
import { Spinner } from '@/components/Loading'
import { openConnect } from '@/lib/connectDialog'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { useSendTx } from '@/hooks/launchpad/useSendTx'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { formatAmount, formatPair, formatUsd, shortAddress } from '@/lib/launchpad/format'
import { NOT_ENOUGH_LIQUIDITY, publicClient, quoteSwap, readLaunchRecord } from '@/lib/launchpad/market'
import { readFeeDestination } from '@/lib/launchpad/feeDestination'
import { creatorShare, readPendingFees } from '@/lib/launchpad/pendingFees'
import { pairUsd as pairUsdOf } from '@/lib/launchpad/pairs'
import {
  artifacts,
  CREATOR_SHARE_LABEL,
  FEE_LABEL,
  minimumOut,
  poolKey,
  PROTOCOL_SHARE_LABEL,
} from '@/lib/launchpad/protocol'
import styles from './FeesCard.module.scss'

// The least the coin fees may sell for, below a fresh quote (as SwapCard)
const SLIPPAGE = 1 // percent

const KIND_LABEL = {
  creator: 'Creator wallet',
  staking: 'Staking vault',
  buyback: 'Buyback vault',
  split: 'Hup split',
  contract: 'Custom contract',
  wallet: 'Another wallet',
}

const kindHint = (kind, symbol) => ({
  creator: 'Paid out to the coin creator',
  staking: `Shared with ${symbol} stakers`,
  buyback: `Spent buying back ${symbol}`,
  split: 'Shared between several wallets',
  contract: 'A contract the creator chose',
  wallet: 'A wallet the creator chose',
})[kind]

// Recipients that cannot claim for themselves: anyone may push their credited fees to them
const CONTRACT_KINDS = new Set(['staking', 'buyback', 'split', 'contract'])
// Hup vaults, which have a page to create them on
const VAULT_KINDS = new Set(['staking', 'buyback'])

const ZERO = { quote: 0n, coins: 0n }
const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase()
const hasAny = (amounts) => Boolean(amounts) && (amounts.quote > 0n || amounts.coins > 0n)

/**
 * Trading fees on every chain the coin trades on, one card each: where the creator's share goes
 * (and a dialog for the creator to change or lock it), what is still waiting in the pool, and what
 * the connected wallet can claim right now, with the amount on every button.
 */
export default function FeesCard({ launch, markets }) {
  const live = LAUNCH_CHAIN_KEYS.filter((key) => markets?.[key]?.launched && markets[key]?.pair)
  if (!live.length) return null
  return (
    <section className={styles.fees} aria-labelledby="fees-title">
      <header className={styles.fees__header}>
        <h2 id="fees-title" className={styles.fees__title}><CoinsIcon size={18} aria-hidden="true" /> Trading fees</h2>
        <p className={styles.fees__lede}>
          Every trade pays {FEE_LABEL}. {CREATOR_SHARE_LABEL} goes to the creator&rsquo;s fee destination and {PROTOCOL_SHARE_LABEL} to Hup.
          Fees build up in the pool until someone collects them, then the recipient can claim.
        </p>
      </header>
      <div className={styles.fees__grid}>
        {live.map((key) => <ChainFees key={`${launch.token}:${key}`} launch={launch} markets={markets} chainKey={key} />)}
      </div>
    </section>
  )
}

function ChainFees({ launch, markets, chainKey: key }) {
  const { address } = useEvmWallet()
  const { send, pending } = useSendTx()
  const { data: prices } = usePairPrices()
  const network = LAUNCH_CHAINS[key]
  // Buys pay their fee in the pair, so that is the other currency the locker owes
  const pair = markets[key].pair
  const dialogRef = useRef(null)
  const quoteLock = useRef(false)
  const [quoting, setQuoting] = useState(false)

  const { data, error, mutate, isValidating } = useSWR(['fees', key, launch.token, pair.address, address], async () => {
    const client = publicClient(key)
    const [record, locker] = await Promise.all([
      readLaunchRecord(key, launch.token, launch.factory),
      client.readContract({ address: launch.factory, abi: artifacts.factoryAbi, functionName: 'locker' }),
    ])
    if (!record?.positionTokenId) throw new Error('The launch position could not be read. Try refreshing fees.')
    const read = (functionName, args) => client.readContract({ address: locker, abi: artifacts.lockerAbi, functionName, args })
    const balanceOf = async (account) => {
      if (!account) return ZERO
      const [quote, coins] = await Promise.all([read('claimable', [account, pair.address]), read('claimable', [account, launch.token])])
      return { quote, coins }
    }
    // A preview that fails hides only its own row, never the claims
    const [destination, poolFees, protocolRecipient, mine] = await Promise.all([
      readFeeDestination(key, launch, record.positionTokenId, pair.address).catch(() => null),
      readPendingFees(key, record.positionTokenId, launch.token).catch(() => null),
      read('protocolRecipient').catch(() => null),
      balanceOf(address),
    ])
    // What the recipient was credited but has not taken, when that is someone else
    const recipientOwed = destination && !same(destination.recipient, address)
      ? await balanceOf(destination.recipient).catch(() => null)
      : null
    // Vaults have their address before they exist; delivering waits until one is created
    const vaultLive = destination && VAULT_KINDS.has(destination.kind)
      ? await client.getCode({ address: destination.recipient }).then((code) => Boolean(code && code !== '0x')).catch(() => true)
      : true
    return { record, locker, destination, poolFees, protocolRecipient, mine, recipientOwed, vaultLive }
  }, { refreshInterval: 30_000 })

  const busy = Boolean(pending) || quoting
  const destination = data?.destination
  const isCreator = same(address, launch.creator)
  const isRecipient = same(address, destination?.recipient)
  const isProtocol = same(address, data?.protocolRecipient)
  const forRecipient = creatorShare(data?.poolFees)
  // What a collect adds to the connected wallet's balance, when it earns any
  const myPending = isRecipient ? forRecipient : null
  const mine = data?.mine ?? ZERO
  // The platform's share is not claimed here: a protocol wallet that is not the creator's
  // recipient sees no wallet section at all, so its balance never reads as creator fees
  const hideWallet = isProtocol && !isRecipient
  const earns = !hideWallet && (isRecipient || hasAny(mine))
  const deliverable = Boolean(destination) && CONTRACT_KINDS.has(destination.kind)
  const recipientName = destination ? KIND_LABEL[destination.kind].toLowerCase() : 'recipient'
  // Why this wallet holds a balance at all, so it is never mistaken for the destination's
  const role = isRecipient ? 'Fee recipient' : 'Earned earlier'
  const roleHint = isRecipient
    ? `Creator fees on ${network.shortName} are paid to this wallet.`
    : 'Credited while this wallet was the fee recipient. It stays claimable after a destination change.'

  const pairUsd = pairUsdOf(pair, prices) > 0 ? pairUsdOf(pair, prices) : null
  const coinPrice = markets[key]?.price != null ? Number(formatUnits(markets[key].price, 18)) : null
  const usdOf = (amounts) => {
    if (!amounts || pairUsd == null) return null
    const quote = Number(formatUnits(amounts.quote, pair.decimals)) * pairUsd
    const coins = coinPrice != null ? Number(formatUnits(amounts.coins, 18)) * coinPrice * pairUsd : 0
    return quote + coins
  }
  const fmtQuote = (value) => formatPair(value, pair)
  const fmtCoins = (value) => `${formatAmount(value)} ${launch.symbol}`
  const fmtBoth = (amounts) =>
    [amounts.quote > 0n && fmtQuote(amounts.quote), amounts.coins > 0n && fmtCoins(amounts.coins)].filter(Boolean).join(' + ') || 'Nothing yet'

  const run = (tx) =>
    send({ chainId: network.chain.id, address: data.locker, abi: artifacts.lockerAbi, ...tx })
      .then(() => { mutate(); return true })
      .catch(() => false)

  const collect = () => run({ label: `Collect ${network.shortName} fees`, functionName: 'collect', args: [data.record.positionTokenId] })

  // Everything this wallet can take, paid out in the pair alone: the pair it already holds, the
  // pair still in the pool, and the coin fees (held and pooled) sold into the pool for more pair.
  const pendingQuote = myPending?.quote ?? 0n
  const sellAmount = mine.coins + (myPending?.coins ?? 0n)
  // At the spot price, before the sale's own impact: an estimate, so the UI shows it with ≈
  const coinsAsQuote = sellAmount > 0n && markets[key]?.price
    ? (sellAmount * markets[key].price * 10n ** BigInt(pair.decimals)) / 10n ** 36n
    : 0n
  const claimTotal = mine.quote + pendingQuote + coinsAsQuote
  const claimParts = [
    mine.quote > 0n && `${fmtQuote(mine.quote)} ready`,
    pendingQuote > 0n && `${fmtQuote(pendingQuote)} still in the pool`,
    sellAmount > 0n && `${fmtCoins(sellAmount)} sold for ${pair.symbol}`,
  ].filter(Boolean)
  const canClaim = mine.quote > 0n || pendingQuote > 0n || sellAmount > 0n
  // claimAsNative collects and pays the sale straight out, but not the pair balance, which needs
  // its own claim; a pair-only pool balance needs a collect before that claim
  const twoSteps = sellAmount > 0n ? mine.quote > 0n || pendingQuote > 0n : pendingQuote > 0n

  const claimAll = async () => {
    if (quoteLock.current || busy || !canClaim) return
    quoteLock.current = true
    setQuoting(true)
    try {
      let selling = sellAmount > 0n
      if (selling) {
        // Fees only grow between this read and the tx, so quoting on the estimate keeps the minimum conservative
        const fresh = await quoteSwap(key, launch.token, false, sellAmount, poolKey(launch.token, pair.address, launch.factory)).catch((error) => {
          // The pool holds too little of the pair to buy every coin: they stay credited, the pair is still paid
          if (error.code === NOT_ENOUGH_LIQUIDITY) return { unsellable: true }
          toast(`Could not price the sale: ${error.shortMessage || error.message}`, 'error')
          return null
        })
        if (!fresh) return
        if (fresh.unsellable) {
          selling = false
          toast(
            `The ${network.shortName} pool holds too little ${pair.symbol} to buy ${fmtCoins(sellAmount)} right now. Those fees stay credited to you until it does.`,
            'info',
          )
        } else {
          if (!fresh.amountOut) return
          setQuoting(false)
          const sold = await run({
            label: `Collect and sell ${fmtCoins(sellAmount)} for ${pair.symbol}`,
            functionName: 'claimAsNative',
            args: [data.record.positionTokenId, address, minimumOut(fresh.amountOut, SLIPPAGE)],
          })
          if (!sold) return
        }
      }
      if (!selling && pendingQuote > 0n) {
        setQuoting(false)
        if (!(await collect())) return
      }
      // The sale and the collect both credit pair: read what is owed now rather than trust the estimate
      const owed = await publicClient(key)
        .readContract({ address: data.locker, abi: artifacts.lockerAbi, functionName: 'claimable', args: [address, pair.address] })
        .catch(() => mine.quote)
      if (owed > 0n) await run({ label: `Claim ${fmtQuote(owed)}`, functionName: 'claim', args: [pair.address, address] })
    } finally {
      quoteLock.current = false
      setQuoting(false)
    }
  }

  // A vault cannot call claim itself, so its credited fees wait until someone pushes them
  const deliver = async () => {
    const owed = data.recipientOwed
    const label = KIND_LABEL[destination.kind].toLowerCase()
    if (owed.quote > 0n) {
      const ok = await run({ label: `Send ${fmtQuote(owed.quote)} to the ${label}`, functionName: 'claimFor', args: [destination.recipient, pair.address] })
      if (!ok) return
    }
    if (owed.coins > 0n) await run({ label: `Send ${fmtCoins(owed.coins)} to the ${label}`, functionName: 'claimFor', args: [destination.recipient, launch.token] })
  }

  const myUsd = usdOf(mine)

  return (
    <article className={styles.chain} aria-label={`Trading fees on ${network.shortName}`}>
      <header className={styles.chain__header}>
        <h3 className={styles.chain__name}><img src={network.iconUrl} alt="" width={18} height={18} />{network.shortName}</h3>
        <button
          type="button"
          className={styles.chain__refresh}
          onClick={() => mutate()}
          disabled={isValidating || busy}
          aria-label={`Refresh ${network.shortName} fees`}
          title="Refresh fees"
        >
          {isValidating ? <Spinner size={14} label="Refreshing fees" /> : <ArrowClockwiseIcon size={14} aria-hidden="true" />}
        </button>
      </header>

      {!data ? (
        error ? (
          <div className={styles.chain__state} role="alert">
            <p className={styles.chain__note}>Fees could not be loaded.</p>
            <button type="button" className={styles.chain__secondary} onClick={() => mutate()}>Try again</button>
          </div>
        ) : <Shimmer className={styles.chain__loading} />
      ) : (
        <>
          {/* 1. Where the creator's share goes */}
          <section className={styles.chain__destination} aria-label="Creator fee destination">
            <div className={styles.chain__destinationText}>
              <span className={styles.chain__label}>Creator fees go to</span>
              {destination ? (
                <>
                  <strong className={styles.chain__recipient}>{KIND_LABEL[destination.kind]}</strong>
                  <span className={styles.chain__hint}>
                    {kindHint(destination.kind, launch.symbol)} ·{' '}
                    <a href={`${network.explorer}/address/${destination.recipient}`} target="_blank" rel="noopener noreferrer" title={destination.recipient}>
                      {shortAddress(destination.recipient, 4)} ↗
                    </a>
                  </span>
                </>
              ) : <span className={styles.chain__hint}>Could not be read right now.</span>}
            </div>
            {destination && (
              destination.locked ? (
                <span className={clsx(styles.chain__badge, styles['chain__badge--locked'])} title="Nobody can change this recipient">
                  <LockIcon size={13} aria-hidden="true" /> Locked
                </span>
              ) : isCreator ? (
                <button type="button" className={styles.chain__update} disabled={busy} onClick={() => dialogRef.current?.open()}>
                  <PencilSimpleIcon size={14} aria-hidden="true" /> Update
                </button>
              ) : (
                <span className={styles.chain__badge} title="The creator can still change this recipient">
                  <LockOpenIcon size={13} aria-hidden="true" /> Not locked
                </span>
              )
            )}
          </section>

          {/* 2. The creator's share by side: buys pay their fee in the pair, sells in the coin */}
          <section className={styles.chain__section} aria-label="Creator fees by side">
            <div className={styles.split} role="table" aria-label="Creator fees by side">
              <div className={styles.split__row} role="row">
                <span className={styles.chain__label} role="columnheader">Creator fees</span>
                <span className={styles.split__side} role="columnheader">Buy fees<small>in {pair.symbol}</small></span>
                <span className={styles.split__side} role="columnheader">Sell fees<small>in {launch.symbol}</small></span>
              </div>
              <div className={styles.split__row} role="row">
                <span className={styles.split__name} role="rowheader">In the pool</span>
                <span className={styles.split__value} role="cell">{forRecipient ? formatAmount(forRecipient.quote, { decimals: pair.decimals }) : '—'}</span>
                <span className={styles.split__value} role="cell">{forRecipient ? formatAmount(forRecipient.coins) : '—'}</span>
              </div>
              {data.recipientOwed && (
                <div className={styles.split__row} role="row">
                  <span className={styles.split__name} role="rowheader">{deliverable ? 'Not delivered' : 'Not claimed'}</span>
                  <span className={styles.split__value} role="cell">{formatAmount(data.recipientOwed.quote, { decimals: pair.decimals })}</span>
                  <span className={styles.split__value} role="cell">{formatAmount(data.recipientOwed.coins)}</span>
                </div>
              )}
            </div>
            <div className={styles.chain__buttons}>
              <button
                type="button"
                className={styles.chain__secondary}
                disabled={busy || Boolean(address && data.poolFees && !hasAny(data.poolFees))}
                onClick={address ? collect : () => openConnect()}
              >
                Collect from pool
              </button>
              {deliverable && hasAny(data.recipientOwed) && (data.vaultLive ? (
                <button type="button" className={styles.chain__secondary} disabled={busy || !address} onClick={deliver}>
                  Deliver to {recipientName}
                </button>
              ) : (
                <a className={styles.chain__secondary} href="#coin-vaults">
                  Create the {recipientName}
                </a>
              ))}
            </div>
            <p className={styles.chain__note}>
              {!deliverable
                ? `Collect moves pool fees into the ${recipientName}'s balance, ready to claim.`
                : data.vaultLive
                  ? `Collect moves pool fees into the ${recipientName}'s balance. Deliver sends that balance into the vault${destination.kind === 'staking' ? ' for stakers to earn' : ''}.`
                  : `The ${recipientName} hasn't been created yet. Its fees wait safely in the locker until it is, then Deliver sends them in.`}
            </p>
          </section>

          {/* 3. The connected wallet's own balance, and why it has one */}
          {!address ? (
            <div className={styles.chain__state}>
              <p className={styles.chain__note}>Connect your wallet to see what you can claim.</p>
              <button type="button" className={styles.chain__primary} onClick={() => openConnect()}>Connect wallet</button>
            </div>
          ) : earns ? (
            <section className={clsx(styles.chain__section, styles['chain__section--wallet'])} aria-label="Your wallet">
              <div className={styles.chain__walletHeader}>
                <span className={styles.chain__label}>Your wallet</span>
                <span className={styles.chain__role}>{role}</span>
                {myUsd > 0 && <span className={styles.chain__hint}>≈ {formatUsd(myUsd)}</span>}
              </div>
              <p className={styles.chain__note}>{roleHint}</p>
              <div className={styles.chain__claim}>
                <div className={styles.chain__claimText}>
                  <span className={styles.chain__claimLabel}>Claim in {pair.symbol}</span>
                  <strong className={styles.chain__amount}>
                    {coinsAsQuote > 0n ? '≈ ' : ''}{fmtQuote(claimTotal)}
                  </strong>
                </div>
                <button type="button" className={styles.chain__primary} disabled={busy || !canClaim} onClick={claimAll}>
                  {quoting ? <Spinner size={14} color="currentColor" label="Getting quote" /> : 'Claim'}
                </button>
              </div>
              {claimParts.length > 0 && <p className={styles.chain__note}>{claimParts.join(' · ')}</p>}
              {twoSteps && (
                <p className={styles.chain__note}>
                  Two confirmations: {sellAmount > 0n ? `collect and sell your ${launch.symbol}` : 'collect from the pool'}, then send the {pair.symbol} to you.
                </p>
              )}
            </section>
          ) : hideWallet ? null : (
            <p className={styles.chain__note}>Your wallet has no fees to claim on {network.shortName}.</p>
          )}

          {error && <p className={styles.chain__note} role="alert">Could not refresh. Showing the last balances.</p>}
          {pending && <p className={styles.chain__pending} role="status"><Spinner size={14} label={pending} />{pending}</p>}

          {isCreator && destination && !destination.locked && (
            <DestinationDialog
              ref={dialogRef}
              launch={launch}
              chainKey={key}
              destination={destination}
              uncollected={hasAny(forRecipient) ? fmtBoth(forRecipient) : null}
              busy={busy}
              onSave={(to, kind) => run({ label: `Send ${network.shortName} creator fees to the ${KIND_LABEL[kind].toLowerCase()}`, functionName: 'setFeeRecipient', args: [data.record.positionTokenId, to] })}
              onLock={() => run({ label: `Lock ${network.shortName} creator fee destination`, functionName: 'lockFeeRecipient', args: [data.record.positionTokenId] })}
              onCollect={collect}
            />
          )}
        </>
      )}
    </article>
  )
}

function DestinationDialog({ ref, launch, chainKey: key, destination, uncollected, busy, onSave, onLock, onCollect }) {
  const network = LAUNCH_CHAINS[key]
  const [selected, setSelected] = useState(destination.kind)
  const [confirmLock, setConfirmLock] = useState(false)
  const innerRef = useRef(null)
  const options = [
    { kind: 'creator', to: launch.creator },
    { kind: 'staking', to: destination.vaults.staking },
    { kind: 'buyback', to: destination.vaults.buyback },
  ]
  const choice = options.find((option) => option.kind === selected)
  const unchanged = selected === destination.kind

  // Opened from the card, starting each time from the current recipient
  useImperativeHandle(ref, () => ({
    open: () => {
      setSelected(destination.kind)
      setConfirmLock(false)
      innerRef.current?.open()
    },
  }), [destination.kind])
  const close = () => innerRef.current?.close()

  const save = async () => {
    if (!choice || unchanged) return
    if (await onSave(choice.to, choice.kind)) close()
  }
  const lock = async () => {
    if (await onLock()) close()
  }

  return (
    <NativeDialog ref={innerRef} className={styles.dialog} lightDismiss aria-labelledby={`fee-dest-${key}`}>
      <header className={styles.dialog__header}>
        <h3 id={`fee-dest-${key}`} className={styles.dialog__title}>
          <img src={network.iconUrl} alt="" width={18} height={18} /> Creator fees on {network.shortName}
        </h3>
        <button type="button" className={styles.dialog__close} onClick={close} aria-label="Close"><XIcon size={16} aria-hidden="true" /></button>
      </header>
      <p className={styles.dialog__note}>
        Choose where your {CREATOR_SHARE_LABEL} share of future trading fees on {network.shortName} goes. Fees already credited stay with the current recipient.
      </p>

      <div className={styles.dialog__options} role="radiogroup" aria-label="Fee destination">
        {options.map((option) => (
          <label key={option.kind} className={clsx(styles.dialog__option, selected === option.kind && styles['dialog__option--selected'])}>
            <input
              type="radio"
              name={`fee-dest-${key}`}
              value={option.kind}
              checked={selected === option.kind}
              onChange={() => setSelected(option.kind)}
              className={styles.dialog__radio}
            />
            <span className={styles.dialog__optionText}>
              <strong>
                {option.kind === 'creator' ? 'My wallet' : KIND_LABEL[option.kind]}
                {destination.kind === option.kind && <span className={styles.dialog__current}>Current</span>}
              </strong>
              <span>{kindHint(option.kind, launch.symbol)}</span>
              <span className={styles.dialog__address}>
                {shortAddress(option.to, 6)}
              </span>
            </span>
          </label>
        ))}
      </div>

      {uncollected && !unchanged && (
        <p className={styles.dialog__warning}>
          {uncollected} hasn&rsquo;t been collected yet and will go to the new destination.{' '}
          <button type="button" className={styles.dialog__link} disabled={busy} onClick={onCollect}>Collect it first</button>
        </p>
      )}

      <button type="button" className={styles.dialog__primary} disabled={busy || unchanged} onClick={save}>
        {unchanged ? 'Pick a new destination' : `Send fees to ${choice.kind === 'creator' ? 'my wallet' : `the ${KIND_LABEL[choice.kind].toLowerCase()}`}`}
      </button>

      {destination.kind !== 'creator' && (
        <section className={styles.dialog__lock} aria-label="Lock destination">
          <strong>Lock the {KIND_LABEL[destination.kind].toLowerCase()} for good</strong>
          <p className={styles.dialog__note}>Promise holders the fees stay where they are. Nobody, including you, can change this destination afterward.</p>
          <label className={styles.dialog__confirm}>
            <input type="checkbox" checked={confirmLock} onChange={(event) => setConfirmLock(event.target.checked)} />
            I understand this cannot be undone
          </label>
          <button type="button" className={styles.dialog__secondary} disabled={busy || !confirmLock} onClick={lock}>
            <LockIcon size={14} aria-hidden="true" /> Lock permanently
          </button>
        </section>
      )}
    </NativeDialog>
  )
}
