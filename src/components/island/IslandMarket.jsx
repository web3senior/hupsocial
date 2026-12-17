'use client'

/**
 * @file components/island/IslandMarket.jsx
 * @description Hup Island real estate, opened from the island menu, an island's pill or the real
 * estate office. Up top, the market at a glance: the cheapest island for sale, the last sale, the
 * LYX traded between players and how many own an island. Then four tabs:
 *   For sale   islands players have listed: price in LYX (and about how much in USD), tier, how
 *              furnished, seller and when listed; Buy or Visit
 *   Owners     every island that has an owner, and who: Buy it if it's listed, or make the owner an
 *              offer (any island can be offered for, listed or not); Visit
 *   Mine       your islands (list or reprice, delist, the offers on each to accept or decline,
 *              what islands like it last sold for and, while the admin has transfers on, transfer
 *              to another wallet) and the offers you've made (withdraw any time)
 *   History    past deals and their price chart (IslandHistory)
 * On a computer the dialog is wide, with a side panel: the price chart (IslandPriceChart), the
 * latest deals and a nudge to list or to offer. Opened on someone else's island (`focus`), or
 * after tapping Make offer, the island to buy or offer for sits at the top. Every change is signed
 * in the wallet; buying pays the seller through the market contract on LUKSO, Hup's fee coming out
 * of the price (lib/islandClient's payIslandTrade). Offers hold their LYX in escrow in the offers
 * contract: accepting pays the owner at once and moves the island, declining or withdrawing sends
 * the LYX back (lib/islandOffers.js). A transfer is free and moves the island like a sale does.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatEther, parseEther } from 'viem'
import { ArrowsLeftRightIcon, MapPinIcon, StorefrontIcon, XIcon } from '@phosphor-icons/react'
import IslandSheet from './IslandSheet'
import SegmentedControl from '@/components/ui/SegmentedControl'
import RecipientField from '@/components/ui/RecipientField'
import Profile from '@/components/Profile'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { PLOT_TIERS, findPlot } from '@/config/islandPlots'
import { sameAddress } from '@/lib/address'
import { toRelativeTime } from '@/lib/dateHelper'
import { answerIslandOffer, declined, islandError, makeIslandOffer, payIslandTrade, signMarketAction, withdrawIslandOffer } from '@/lib/islandClient'
import { EMPTY_RECIPIENT, rememberRecipient } from '@/lib/recipientSearch'
import IslandHistory, { HISTORY_KEY, historyFetcher } from './IslandHistory'
import IslandPriceChart, { TierSwatch } from './IslandPriceChart'
import { levelStars } from '@/config/islandLevels'
import styles from './IslandMarket.module.scss'

const TABS = [
  { value: 'sale', label: 'For sale' },
  { value: 'owners', label: 'Owners' },
  { value: 'mine', label: 'Mine' },
  { value: 'history', label: 'History' },
]
// The Owners tab's tier filter
const TIER_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'lagoon', label: 'Lagoon' },
  { value: 'reef', label: 'Reef' },
]
// How long an offer holds its LYX before the buyer can only take it back
const OFFER_DAYS = 30
// The smallest offer the contract takes
const MIN_OFFER_WEI = 10n ** 16n
// Wide enough for the side panel
const WIDE = '(min-width: 960px)'

const lyxFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const usdFormat = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const countFormat = new Intl.NumberFormat('en', { notation: 'compact' })
const whenFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

/** A wei amount as a number of LYX. */
const toLyx = (wei) => Number(formatEther(BigInt(wei ?? 0)))
/** A wei amount as "12.5 LYX". */
const lyx = (wei) => `${lyxFormat.format(toLyx(wei))} LYX`

/** "in 29 days", "in 5 hours": how long an offer has left. */
const timeLeft = (at) => {
  const minutes = Math.max(1, Math.round((at * 1000 - Date.now()) / 60_000))
  if (minutes >= 48 * 60) return whenFormat.format(Math.round(minutes / (24 * 60)), 'day')
  return minutes >= 90 ? whenFormat.format(Math.round(minutes / 60), 'hour') : whenFormat.format(minutes, 'minute')
}

/** What a typed price is in wei, or null while it isn't one. */
const toWei = (text) => {
  try {
    const wei = parseEther(String(text ?? '').trim())
    return wei > 0n ? wei.toString() : null
  } catch {
    return null
  }
}

const fetcher = async (url) => {
  const response = await fetch(url, { cache: 'no-store' })
  const result = await response.json()
  if (!result?.success) throw new Error(result?.error || 'Could not load real estate')
  return result.data
}

const subscribeWide = (onChange) => {
  const query = window.matchMedia(WIDE)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
/** Whether the screen has room for the side panel. */
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false)

const islandName = (plot, names) => names?.get(plot) || `Island #${plot}`
const tierName = (plot) => PLOT_TIERS[findPlot(plot)?.tier]?.name ?? 'Island'

/** What happened in one recent deal, after the island's name. */
const recentLine = (sale) => {
  if (sale.kind === 'sale') return `sold for ${lyx(sale.priceWei)}`
  if (sale.kind === 'first') return sale.priceUsd === null ? 'bought from Hup' : `bought from Hup for ${usdFormat.format(sale.priceUsd)}`
  return 'transferred'
}

/** One figure at the top: what it is, its value, and a line under it. */
function Figure({ label, value, note }) {
  return (
    <li className={styles.figure}>
      <span className={styles.figure__label}>{label}</span>
      <strong className={styles.figure__value}>{value}</strong>
      {note && <span className={styles.figure__note}>{note}</span>}
    </li>
  )
}

/**
 * @param {{ open: boolean, focus: number|null, address: string|undefined, config: object, chainId?: number, myPlots: Array<{ id: number, name: string }>, names: Map<number, string>, onChanged: () => void, onVisit: (plot: number) => void, onConnect: () => void, onExited: () => void }} props
 */
export default function IslandMarket({ open, focus, address, config, chainId, myPlots, names, onChanged, onVisit, onConnect, onExited }) {
  const dialogRef = useRef(null)
  const targetRef = useRef(null)
  const me = address?.toLowerCase()
  const focusMine = focus ? myPlots.some((plot) => plot.id === focus) : false
  const [tab, setTab] = useState(focusMine ? 'mine' : 'sale')
  // The island to buy or make an offer for, at the top: the one it opened on, or one picked from Owners
  const [target, setTarget] = useState(focus && !focusMine ? focus : null)
  const [tierFilter, setTierFilter] = useState('all')
  const [busy, setBusy] = useState(null)
  const [step, setStep] = useState(null)
  const [prices, setPrices] = useState({})
  // Transfers being filled in, by island: the wallet picked (RecipientField's value)
  const [transfers, setTransfers] = useState({})
  // The island whose transfer waits for a last "Yes"
  const [confirming, setConfirming] = useState(null)
  const wide = useWide()
  const key = open ? `/api/v1/islands/market${me ? `?wallet=${me}` : ''}` : null
  const { data, error, mutate } = useSWR(key, fetcher, { refreshInterval: 20_000 })
  // Every deal so far: the side panel's chart, and what islands like yours last sold for
  const { data: history } = useSWR(open ? HISTORY_KEY : null, historyFetcher, { refreshInterval: 60_000 })

  // Set by Visit: the dialog closes so the walk to that island can be seen
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  useEffect(() => {
    if (leaving) dialogRef.current?.close()
  }, [leaving])

  // A newly picked island scrolls into view at the top
  useEffect(() => {
    if (target) targetRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [target])

  const market = data?.market ?? null
  const fee = market?.feeBps ?? null
  const stats = data?.stats ?? null
  const listings = data?.listings ?? []
  const owners = data?.owners ?? []
  const listingOf = (plot) => listings.find((listing) => listing.plot === plot) ?? null
  const ownerOf = (plot) => owners.find((island) => island.plot === plot)?.owner ?? null
  const received = data?.mine?.received ?? []
  const made = data?.mine?.made ?? []
  // The escrow contract offers are held in; null (or paused) while offers aren't open
  const escrow = data?.offers ?? null
  const offersOpen = Boolean(escrow && !escrow.paused)

  /** About how much a wei amount is in USD now, or null without a price. */
  const usdOf = (wei) => (stats?.lyxUsd ? `≈ ${usdFormat.format(toLyx(wei) * stats.lyxUsd)}` : null)

  const run = async (label, work, done) => {
    setBusy(label)
    try {
      const result = await work()
      if (done) toast(typeof done === 'function' ? done(result) : done, result === null ? 'info' : 'success')
      await mutate()
      onChanged?.()
      return true
    } catch (failure) {
      toast(declined(failure) ? 'You declined in the wallet' : islandError(failure), 'error')
      return false
    } finally {
      setBusy(null)
      setStep(null)
    }
  }
  const sign = (fields) => signMarketAction({ config, address, chainId, ...fields })
  const buy = (plot) =>
    run(`buy:${plot}`, () => payIslandTrade({ config, address, walletChainId: chainId, plot, onStep: setStep }), (result) =>
      result ? `${islandName(plot, names)} is yours!` : 'Payment sent. The island will be yours in a moment.',
    )
  const offerFor = (plot, priceWei, replacing) =>
    run(
      `offer:${plot}`,
      () => makeIslandOffer({ config, address, walletChainId: chainId, contract: escrow.address, plot, priceWei, days: OFFER_DAYS, onStep: setStep }),
      replacing ? 'Offer changed. Your last offer’s LYX came back to you.' : 'Offer sent. Your LYX is held until the owner answers.',
    ).then((sent) => sent && setPrices((current) => ({ ...current, [`offer:${plot}`]: '' })))
  const withdraw = (offer) =>
    run(`withdraw:${offer.id}`, () => withdrawIslandOffer({ config, address, walletChainId: chainId, contract: escrow.address, offer: offer.id, onStep: setStep }), `Offer withdrawn. ${lyx(offer.priceWei)} came back to you.`)
  const answer = (offer, action) =>
    run(`${action}:${offer.id}`, () => answerIslandOffer({ config, address, walletChainId: chainId, chainId, action, offer: offer.id, onStep: setStep }), (result) =>
      action === 'decline' ? 'Declined. The buyer got their LYX back.' : result?.status === 'done' ? `Sold! ${sellerGets(offer.priceWei, offer.feeBps) ?? lyx(offer.priceWei)} is in your wallet.` : 'Accepted and paid. The island moves to the buyer in a moment.',
    )
  /** A button's label while its action runs: the wallet step, or `fallback`. */
  const working = (label, fallback) => (busy === label ? <><Spinner size={12} label={step ?? fallback} /> {step ?? fallback}</> : null)
  const visit = (plot) => {
    onVisit(plot)
    setLeaving(true)
  }

  const close = () => dialogRef.current?.close()
  const sellerGets = (wei, bps = fee) => (bps === null || bps === undefined ? null : lyx((BigInt(wei) * BigInt(10_000 - bps)) / 10_000n))

  /** Buy (when listed), "Yours", or "Being bought": a listed island's own action. */
  const buyButton = (listing, label = 'Buy') => {
    if (sameAddress(listing.seller, me)) return <span className={styles.market__chip}>Yours</span>
    if (listing.held) return <span className={styles.market__muted}>Being bought</span>
    return (
      <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} disabled={Boolean(busy) || !market} onClick={() => (address ? buy(listing.plot) : onConnect())}>
        {busy === `buy:${listing.plot}` ? <><Spinner size={12} label={step ?? 'Buying'} /> {step ?? 'Buying…'}</> : label}
      </button>
    )
  }
  const visitButton = (plot) => (
    <button type="button" className={styles.market__icon} title="Visit" aria-label={`Visit ${islandName(plot, names)}`} onClick={() => visit(plot)}>
      <MapPinIcon size={14} weight="bold" aria-hidden="true" />
    </button>
  )

  // --- Sections ---

  /** The market at a glance. */
  const figures = () =>
    stats && (
      <ul className={styles.market__figures} aria-label="The market at a glance">
        <Figure label="Cheapest for sale" value={stats.floorWei ? lyx(stats.floorWei) : '—'} note={stats.floorWei ? usdOf(stats.floorWei) : 'Nothing listed yet'} />
        <Figure
          label="Last sale"
          value={stats.lastSale ? lyx(stats.lastSale.priceWei) : '—'}
          note={stats.lastSale ? `${islandName(stats.lastSale.plot, names)} · ${toRelativeTime(stats.lastSale.at)}` : 'Be the first'}
        />
        <Figure label="Traded" value={`${lyxFormat.format(Math.round(toLyx(stats.volumeWei)))} LYX`} note={`${stats.resales} ${stats.resales === 1 ? 'sale' : 'sales'} between players`} />
        <Figure label="Owners" value={countFormat.format(stats.owners)} note={`${stats.owned} of ${stats.islands} islands owned`} />
      </ul>
    )

  /** The island to buy or make an offer for. */
  const targetSection = () => {
    if (!target || myPlots.some((plot) => plot.id === target)) return null
    const listing = listingOf(target)
    const owner = ownerOf(target)
    const typed = prices[`offer:${target}`] ?? ''
    const wei = toWei(typed)
    const tooSmall = wei !== null && BigInt(wei) < MIN_OFFER_WEI
    const mineOffer = made.find((offer) => offer.plot === target && offer.status === 'open')
    return (
      <section ref={targetRef} className={styles.market__focus}>
        <div className={styles['market__focus-head']}>
          <div className={styles['market__focus-title']}>
            <strong>{islandName(target, names)}</strong>
            <span className={styles.market__muted}>
              <TierSwatch tier={findPlot(target)?.tier} /> {tierName(target)}
            </span>
          </div>
          {visitButton(target)}
          {target !== focus && (
            <button type="button" className={styles.market__icon} aria-label="Close" onClick={() => setTarget(null)}>
              <XIcon size={14} weight="bold" aria-hidden="true" />
            </button>
          )}
        </div>
        {owner && (
          <span className={styles.market__owner}>
            Owned by <Profile creator={owner} variant="compact" size={16} fingerprint={false} minimal badgeSize="xs" />
          </span>
        )}
        {listing && (
          <div className={styles.market__line}>
            <span className={styles.market__price}>{lyx(listing.priceWei)}</span>
            {usdOf(listing.priceWei) && <span className={styles.market__muted}>{usdOf(listing.priceWei)}</span>}
            <span className={styles.market__spacer} />
            {buyButton(listing, 'Buy now')}
          </div>
        )}
        <form
          className={styles.market__line}
          onSubmit={(event) => {
            event.preventDefault()
            if (!address) return onConnect()
            if (wei && !tooSmall && offersOpen) offerFor(target, wei, Boolean(mineOffer))
          }}
        >
          <label className={styles.market__field}>
            <input className={styles.market__input} inputMode="decimal" placeholder={mineOffer ? lyx(mineOffer.priceWei) : 'Your offer'} value={typed} onChange={(event) => setPrices((current) => ({ ...current, [`offer:${target}`]: event.target.value }))} aria-label="Offer in LYX" />
            <span className={styles.market__unit}>LYX</span>
          </label>
          <button type="submit" className={styles.market__btn} disabled={Boolean(busy) || !offersOpen || (address && (!wei || tooSmall))}>
            {working(`offer:${target}`, 'Sending…') ?? (mineOffer ? 'Change offer' : 'Make offer')}
          </button>
        </form>
        {mineOffer && (
          <p className={styles.market__hint}>
            Your offer: {lyx(mineOffer.priceWei)}, held until the owner answers. A new offer replaces it and sends its LYX back.
          </p>
        )}
        {tooSmall && <p className={styles.market__hint}>The smallest offer is 0.01 LYX.</p>}
        <p className={styles.market__hint}>
          {!escrow
            ? 'Offers aren’t open yet.'
            : escrow.paused
              ? 'Offers are paused for now. Offers already made can still be withdrawn.'
              : `Your LYX is held in escrow, not by the owner: they’re paid the moment they accept and the island is yours. You can take it back any time, a declined offer comes straight back, and after ${OFFER_DAYS} days it’s yours to take back.`}
        </p>
      </section>
    )
  }

  const saleTab = () =>
    listings.length ? (
      <ul className={styles.market__grid}>
        {listings.map((listing) => (
          <li key={listing.plot} className={styles.island}>
            <div className={styles.island__head}>
              <strong className={styles.island__name}>{listing.name || `Island #${listing.plot}`}</strong>
              {visitButton(listing.plot)}
            </div>
            <span className={styles.market__muted}>
              <TierSwatch tier={listing.tier} /> {listing.tierName}
              {listing.level > 1 && <span className={styles.island__level}> · {levelStars(listing.level)}</span>} · {listing.objects ? `${listing.objects} decorations` : 'not decorated'}
            </span>
            <span className={styles.market__owner}>
              <Profile creator={listing.seller} variant="compact" size={14} fingerprint={false} minimal badgeSize="xs" />
              <span className={styles.market__muted}>· listed {toRelativeTime(listing.listedAt)}</span>
            </span>
            <div className={styles.island__foot}>
              <span className={styles.island__price}>
                <strong className={styles.market__price}>{lyx(listing.priceWei)}</strong>
                {usdOf(listing.priceWei) && <span className={styles.market__muted}>{usdOf(listing.priceWei)}</span>}
              </span>
              {buyButton(listing)}
            </div>
          </li>
        ))}
      </ul>
    ) : (
      <div className={styles.market__empty}>
        <p>No islands for sale right now.</p>
        <p>Every island has an owner, though, and you can make any of them an offer.</p>
        <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} onClick={() => setTab('owners')}>
          See the owners
        </button>
      </div>
    )

  const ownersTab = () => {
    const shown = owners
      .filter((island) => tierFilter === 'all' || island.tier === tierFilter)
      .map((island) => ({ ...island, listing: listingOf(island.plot) }))
      // Islands you can buy now first, cheapest first; then the most decorated
      .sort((a, b) => {
        const buyA = a.listing && !a.listing.held
        const buyB = b.listing && !b.listing.held
        if (buyA !== buyB) return buyA ? -1 : 1
        if (buyA) return BigInt(a.listing.priceWei) < BigInt(b.listing.priceWei) ? -1 : 1
        return b.objects - a.objects || a.plot - b.plot
      })
    const unsold = stats ? stats.islands - stats.owned : 0
    return (
      <div className={styles.market__stack}>
        <div className={styles.market__bar}>
          <span className={styles.market__muted}>
            {stats ? `${stats.owned} ${stats.owned === 1 ? 'island' : 'islands'}, ${stats.owners} ${stats.owners === 1 ? 'owner' : 'owners'}` : ''}
          </span>
          <SegmentedControl options={TIER_FILTERS} value={tierFilter} onChange={setTierFilter} label="Tier" size="sm" />
        </div>
        {shown.length ? (
          <ul className={styles.market__grid}>
            {shown.map((island) => {
              const own = sameAddress(island.owner, me)
              return (
                <li key={island.plot} className={clsx(styles.island, target === island.plot && styles['island--picked'])}>
                  <div className={styles.island__head}>
                    <strong className={styles.island__name}>{island.name || `Island #${island.plot}`}</strong>
                    {visitButton(island.plot)}
                  </div>
                  <span className={styles.market__muted}>
                    <TierSwatch tier={island.tier} /> {island.tierName}
                    {island.level > 1 && <span className={styles.island__level}> · {levelStars(island.level)}</span>} · {island.objects ? `${island.objects} decorations` : 'not decorated'}
                  </span>
                  <span className={styles.market__owner}>
                    <Profile creator={island.owner} variant="compact" size={14} fingerprint={false} minimal badgeSize="xs" />
                    {island.since && <span className={styles.market__muted}>· since {toRelativeTime(island.since)}</span>}
                  </span>
                  <div className={styles.island__foot}>
                    {island.listing ? (
                      <span className={styles.island__price}>
                        <strong className={styles.market__price}>{lyx(island.listing.priceWei)}</strong>
                        <span className={styles.market__muted}>for sale</span>
                      </span>
                    ) : (
                      <span className={styles.market__muted}>Not listed</span>
                    )}
                    {own ? (
                      <button type="button" className={styles.market__btn} onClick={() => setTab('mine')}>
                        Manage
                      </button>
                    ) : island.listing && !island.listing.held ? (
                      buyButton(island.listing)
                    ) : (
                      <button type="button" className={styles.market__btn} onClick={() => setTarget(island.plot)}>
                        Make offer
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className={styles.market__empty}>No {tierFilter === 'all' ? '' : `${TIER_FILTERS.find((entry) => entry.value === tierFilter)?.label} `}islands have an owner yet.</p>
        )}
        {unsold > 0 && <p className={styles.market__hint}>{unsold} islands haven&apos;t been bought yet: walk onto one to buy it from Hup.</p>}
      </div>
    )
  }

  /** About how much an island like `plot` would fetch, in LYX: its tier's last sale at today's LYX price. */
  const worthOf = (plot) => {
    const tier = findPlot(plot)?.tier
    const lastUsd = history?.tiers?.[tier]?.lastUsd
    return lastUsd && stats?.lyxUsd ? lastUsd / stats.lyxUsd : null
  }

  /** Sends one of your islands to the wallet picked for it, once confirmed. */
  const transferIsland = (plot, recipient) =>
    run(`gift:${plot.id}`, () => sign({ action: 'gift', plot: plot.id, to: recipient.address }), `${plot.name || `Island #${plot.id}`} is on its way to ${recipient.input}`).then((done) => {
      if (!done) return
      rememberRecipient(address, recipient)
      setTransfers(({ [plot.id]: _sent, ...rest }) => rest)
      setConfirming(null)
    })

  /** Transfer to another wallet: a link, then the wallet field, Transfer, and a last confirm. */
  const transferForm = (plot) => {
    const recipient = transfers[plot.id]
    if (!recipient) {
      return (
        <button type="button" className={styles.market__link} onClick={() => setTransfers((current) => ({ ...current, [plot.id]: EMPTY_RECIPIENT }))}>
          <ArrowsLeftRightIcon size={13} weight="bold" aria-hidden="true" /> Transfer to another wallet
        </button>
      )
    }
    const self = Boolean(recipient.address) && sameAddress(recipient.address, me)
    const sure = confirming === plot.id
    return (
      <div className={styles.market__transfer}>
        <RecipientField
          id={`islandTransfer${plot.id}`}
          label="Wallet to transfer it to"
          value={recipient}
          onChange={(next) => {
            setConfirming(null)
            setTransfers((current) => ({ ...current, [plot.id]: next }))
          }}
          viewer={address}
          exclude={me ? [me] : undefined}
          disabled={Boolean(busy)}
        />
        {self && <p className={styles.market__hint}>That&apos;s you. Pick another wallet.</p>}
        {sure && <p className={styles.market__hint}>{plot.name || `Island #${plot.id}`} goes to {recipient.input} for free, furnished, and only they can send it back. Legendary finds on it stay yours.</p>}
        <div className={styles.market__line}>
          {sure ? (
            <button type="button" className={clsx(styles.market__btn, styles['market__btn--danger'])} disabled={Boolean(busy)} onClick={() => transferIsland(plot, recipient)}>
              {busy === `gift:${plot.id}` ? <><Spinner size={12} label="Signing" /> Sign…</> : 'Yes, transfer it'}
            </button>
          ) : (
            <button type="button" className={styles.market__btn} disabled={Boolean(busy) || !recipient.address || self} onClick={() => setConfirming(plot.id)}>
              Transfer
            </button>
          )}
          <button
            type="button"
            className={styles.market__btn}
            disabled={Boolean(busy)}
            onClick={() => {
              setConfirming(null)
              setTransfers(({ [plot.id]: _gone, ...rest }) => rest)
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  const plotCard = (plot) => {
    const listing = listingOf(plot.id)
    const listed = listing && sameAddress(listing.seller, me)
    const offers = received.filter((offer) => offer.plot === plot.id)
    const typed = prices[plot.id] ?? ''
    const wei = toWei(typed)
    const worth = worthOf(plot.id)
    return (
      <li key={plot.id} className={clsx(styles.card, focus === plot.id && styles['card--focus'])}>
        <div className={styles.card__head}>
          <strong className={styles.island__name}>{plot.name || `Island #${plot.id}`}</strong>
          <span className={listed ? styles.market__chip : styles.market__muted}>{listed ? `For sale · ${lyx(listing.priceWei)}` : 'Not for sale'}</span>
        </div>
        {!listed && worth && <p className={styles.market__nudge}>{tierName(plot.id)}s last sold for about {lyxFormat.format(Math.round(worth))} LYX. Buyers are looking: list yours.</p>}
        <form
          className={styles.market__line}
          onSubmit={(event) => {
            event.preventDefault()
            if (wei) run(`list:${plot.id}`, () => sign({ action: 'list', plot: plot.id, priceWei: wei }), listed ? 'Price updated' : 'Listed for sale')
          }}
        >
          <label className={styles.market__field}>
            <input className={styles.market__input} inputMode="decimal" placeholder={listed ? lyx(listing.priceWei) : worth ? `About ${lyxFormat.format(Math.round(worth))}` : 'Price'} value={typed} onChange={(event) => setPrices((current) => ({ ...current, [plot.id]: event.target.value }))} aria-label="Price in LYX" />
            <span className={styles.market__unit}>LYX</span>
          </label>
          <button type="submit" className={clsx(styles.market__btn, styles['market__btn--primary'])} disabled={Boolean(busy) || !wei}>
            {busy === `list:${plot.id}` ? <><Spinner size={12} label="Signing" /> Sign…</> : listed ? 'Update' : 'List for sale'}
          </button>
          {listed && (
            <button type="button" className={styles.market__btn} disabled={Boolean(busy)} onClick={() => run(`delist:${plot.id}`, () => sign({ action: 'delist', plot: plot.id }), 'Taken off the market')}>
              Delist
            </button>
          )}
        </form>
        {wei && fee !== null && <p className={styles.market__hint}>You get {sellerGets(wei)} after Hup&apos;s {fee / 100}% fee.</p>}
        {data?.transfers && transferForm(plot)}
        {offers.length > 0 && (
          <>
            <ul className={styles.card__offers}>
              {offers.map((offer) => (
                <li key={offer.id} className={styles.offer}>
                  <span className={styles.market__price}>{lyx(offer.priceWei)}</span>
                  <Profile creator={offer.buyer} variant="compact" size={14} fingerprint={false} minimal badgeSize="xs" />
                  <span className={styles.offer__actions}>
                    <button
                      type="button"
                      className={clsx(styles.market__btn, styles['market__btn--primary'])}
                      disabled={Boolean(busy) || !offersOpen}
                      title={sellerGets(offer.priceWei, offer.feeBps) ? `You get ${sellerGets(offer.priceWei, offer.feeBps)} now` : undefined}
                      onClick={() => answer(offer, 'accept')}
                    >
                      {working(`accept:${offer.id}`, 'Accepting…') ?? 'Accept'}
                    </button>
                    <button type="button" className={styles.market__btn} disabled={Boolean(busy) || !escrow} onClick={() => answer(offer, 'decline')}>
                      {working(`decline:${offer.id}`, 'Declining…') ?? 'Decline'}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <p className={styles.market__hint}>Offers hold their LYX in escrow: accept one and you’re paid on the spot, less Hup&apos;s fee, and the island goes to the buyer.</p>
          </>
        )}
      </li>
    )
  }

  const madeOffers = () => (
    <ul className={styles.market__list}>
      {made.map((offer) => (
        <li key={offer.id} className={styles.row}>
          <div className={styles.row__main}>
            <strong className={styles.island__name}>{islandName(offer.plot, names)}</strong>
            <span className={styles.market__muted}>{offer.status === 'expired' ? 'Expired: take your LYX back' : `Held in escrow · ends ${timeLeft(offer.expiresAt)}`}</span>
          </div>
          <div className={styles.row__side}>
            <span className={styles.market__price}>{lyx(offer.priceWei)}</span>
            <div className={styles.row__actions}>
              <button type="button" className={clsx(styles.market__btn, offer.status === 'expired' && styles['market__btn--primary'])} disabled={Boolean(busy) || !escrow} onClick={() => withdraw(offer)}>
                {working(`withdraw:${offer.id}`, 'Withdrawing…') ?? (offer.status === 'expired' ? 'Take back' : 'Withdraw')}
              </button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  )

  const mineTab = () =>
    !address ? (
      <div className={styles.market__empty}>
        <p>Connect your wallet to sell your islands and see your offers.</p>
        <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} onClick={onConnect}>
          Connect wallet
        </button>
      </div>
    ) : (
      <div className={styles.market__stack}>
        <section className={styles.market__section}>
          <h3 className={styles.market__subtitle}>Your islands</h3>
          {myPlots.length ? (
            <ul className={styles.market__list}>{myPlots.map(plotCard)}</ul>
          ) : (
            <p className={styles.market__hint}>
              You don&apos;t own an island yet. Buy one from another player under For sale or Owners, or walk onto an island nobody owns to buy it from Hup.
            </p>
          )}
        </section>
        <section className={styles.market__section}>
          <h3 className={styles.market__subtitle}>Your offers</h3>
          {made.length ? (
            madeOffers()
          ) : (
            <p className={styles.market__hint}>
              No offers yet.{' '}
              <button type="button" className={styles.market__link} onClick={() => setTab('owners')}>
                Pick an island to make an offer
              </button>
            </p>
          )}
        </section>
      </div>
    )

  /** The side panel (and, on a phone, what follows For sale): the chart, the latest deals and a nudge. */
  const aside = () => {
    const unlisted = myPlots.filter((plot) => !sameAddress(listingOf(plot.id)?.seller, me)).length
    return (
      <aside className={styles.market__aside} aria-label="Island prices and latest deals">
        {wide && tab !== 'history' && history && <IslandPriceChart history={history} names={names} height={170} title="Island prices, in USD" />}
        {data?.sales?.length > 0 && (
          <section className={styles.market__section}>
            <h3 className={styles.market__subtitle}>Latest deals</h3>
            <ul className={styles.market__recent}>
              {data.sales.slice(0, 6).map((sale, i) => (
                <li key={`${sale.plot}:${sale.at}:${i}`}>
                  <span>
                    <strong>{islandName(sale.plot, names)}</strong> {recentLine(sale)}
                  </span>
                  <span className={styles.market__muted}>{toRelativeTime(sale.at)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {address && unlisted > 0 ? (
          <div className={styles.market__cta}>
            <strong>Got an island to sell?</strong>
            <span>{unlisted === 1 ? 'Your island isn’t' : `${unlisted} of your islands aren’t`} listed. Name a price and buyers can take it at once.</span>
            <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} onClick={() => setTab('mine')}>
              List an island
            </button>
          </div>
        ) : (
          <div className={styles.market__cta}>
            <strong>Want a particular island?</strong>
            <span>Every island can be offered for, listed or not. If the owner accepts, it&apos;s yours.</span>
            <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} onClick={() => setTab('owners')}>
              Make an offer
            </button>
          </div>
        )}
      </aside>
    )
  }

  // Your attention: offers on your islands, and offers of yours that expired and wait to be taken back
  const waiting = received.length + made.filter((offer) => offer.status === 'expired').length
  const tabs = TABS.map((option) => (option.value === 'mine' && waiting ? { ...option, label: `Mine (${waiting})` } : option))

  return (
    <IslandSheet ref={dialogRef} lightDismiss className={styles.market} aria-label="Real estate" onExited={() => { setLeaving(false); onExited() }}>
      {open && (
        <>
          <header className={styles.market__head}>
            <StorefrontIcon size={22} weight="bold" aria-hidden="true" />
            <div className={styles.market__title}>
              <strong>Real estate</strong>
              <span className={styles.market__muted}>Own a piece of Hup Island. Buy, sell and make offers in LYX.</span>
            </div>
            <button type="button" className={styles.market__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>
          {figures()}
          {targetSection()}
          <div className={styles.market__layout}>
            <div className={styles.market__main}>
              <SegmentedControl options={tabs} value={tab} onChange={setTab} label="Real estate" as="tabs" size="sm" fullWidth />
              <div className={styles.market__body}>
                {tab === 'history' ? (
                  <IslandHistory focus={focus} names={names} wide={wide} />
                ) : error ? (
                  <p className={styles.market__empty}>{error.message}</p>
                ) : !data ? (
                  <ContentSpinner />
                ) : tab === 'sale' ? (
                  saleTab()
                ) : tab === 'owners' ? (
                  ownersTab()
                ) : (
                  mineTab()
                )}
              </div>
              {data && !market && <p className={styles.market__hint}>Buying opens soon: you can already list islands.</p>}
            </div>
            {data && (wide || tab === 'sale') && aside()}
          </div>
          {fee !== null && <p className={styles.market__fine}>Sellers get the price less Hup&apos;s {fee / 100}% fee. Islands are sold furnished; legendary finds stay with the seller.</p>}
        </>
      )}
    </IslandSheet>
  )
}
