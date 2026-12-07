'use client'

/**
 * @file components/island/IslandMarket.jsx
 * @description Hup Island real estate, opened from the island menu or an island's pill:
 *   For sale   islands players have listed: price in LYX, tier, how furnished, seller; Buy or Visit
 *   Mine       your islands: list or reprice, delist, give away, and the offers on each (accept,
 *              decline)
 *   Offers     the offers you've made: withdraw, or pay once accepted (you have a day)
 *   History    past deals, from each island's first sale to resales and gifts, with a price chart
 *              (IslandHistory)
 * Opened on someone else's island (`focus`), it starts with that island: buy it if it's listed,
 * or offer a price. Every change is signed in the wallet; buying pays the seller through the market
 * contract on LUKSO, Hup's fee coming out of the price (lib/islandClient's payIslandTrade).
 */

import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatEther, parseEther } from 'viem'
import { GiftIcon, MapPinIcon, StorefrontIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Profile from '@/components/Profile'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { PLOT_TIERS, findPlot } from '@/config/islandPlots'
import { isEvmAddress, sameAddress } from '@/lib/address'
import { declined, islandError, payIslandTrade, signMarketAction } from '@/lib/islandClient'
import IslandHistory from './IslandHistory'
import styles from './IslandMarket.module.scss'

const TABS = [
  { value: 'sale', label: 'For sale' },
  { value: 'mine', label: 'My islands' },
  { value: 'offers', label: 'My offers' },
  { value: 'history', label: 'History' },
]

const lyxFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const whenFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

/** A wei amount as "12.5 LYX". */
const lyx = (wei) => `${lyxFormat.format(Number(formatEther(BigInt(wei ?? 0))))} LYX`

/** "in 23 hours", "in 40 minutes": how long a buyer has left to pay. */
const timeLeft = (at) => {
  const minutes = Math.max(1, Math.round((at * 1000 - Date.now()) / 60_000))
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

const islandName = (plot, names) => names?.get(plot) || `Island #${plot}`

const usdFormat = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
/** What happened in one recent deal, after the island's name. */
const recentLine = (sale) => {
  if (sale.kind === 'sale') return `sold for ${lyx(sale.priceWei)}`
  if (sale.kind === 'first') return sale.priceUsd === null ? 'bought from Hup' : `bought from Hup for ${usdFormat.format(sale.priceUsd)}`
  return 'given away'
}
const tierName = (plot) => PLOT_TIERS[findPlot(plot)?.tier]?.name ?? 'Island'

/**
 * @param {{ open: boolean, focus: number|null, address: string|undefined, config: object, chainId?: number, myPlots: Array<{ id: number, name: string }>, names: Map<number, string>, onChanged: () => void, onVisit: (plot: number) => void, onConnect: () => void, onExited: () => void }} props
 */
export default function IslandMarket({ open, focus, address, config, chainId, myPlots, names, onChanged, onVisit, onConnect, onExited }) {
  const dialogRef = useRef(null)
  const me = address?.toLowerCase()
  const focusMine = focus ? myPlots.some((plot) => plot.id === focus) : false
  const [tab, setTab] = useState(focusMine ? 'mine' : 'sale')
  const [busy, setBusy] = useState(null)
  const [step, setStep] = useState(null)
  const [prices, setPrices] = useState({})
  const [gifts, setGifts] = useState({})
  const [confirming, setConfirming] = useState(null)
  const key = open ? `/api/v1/islands/market${me ? `?wallet=${me}` : ''}` : null
  const { data, error, mutate } = useSWR(key, fetcher, { refreshInterval: 20_000 })

  // Set by Visit: the dialog closes so the walk to that island can be seen
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  useEffect(() => {
    if (leaving) dialogRef.current?.close()
  }, [leaving])

  const market = data?.market ?? null
  const fee = market?.feeBps ?? null
  const listings = data?.listings ?? []
  const listingOf = (plot) => listings.find((listing) => listing.plot === plot) ?? null
  const received = data?.mine?.received ?? []
  const made = data?.mine?.made ?? []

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
      setConfirming(null)
    }
  }
  const sign = (fields) => signMarketAction({ config, address, chainId, ...fields })
  const buy = (plot) =>
    run(`buy:${plot}`, () => payIslandTrade({ config, address, walletChainId: chainId, plot, onStep: setStep }), (result) =>
      result ? `${islandName(plot, names)} is yours!` : 'Payment sent. The island will be yours in a moment.',
    )
  const payOffer = (offer) =>
    run(`pay:${offer.id}`, () => payIslandTrade({ config, address, walletChainId: chainId, offer: offer.id, onStep: setStep }), (result) =>
      result ? `${islandName(offer.plot, names)} is yours!` : 'Payment sent. The island will be yours in a moment.',
    )

  const close = () => dialogRef.current?.close()
  const sellerGets = (wei) => (fee === null ? null : lyx((BigInt(wei) * BigInt(10_000 - fee)) / 10_000n))

  // --- Sections ---

  const focusSection = () => {
    if (!focus || focusMine) return null
    const listing = listingOf(focus)
    const typed = prices[`offer:${focus}`] ?? ''
    const wei = toWei(typed)
    const mineOffer = made.find((offer) => offer.plot === focus && offer.status === 'open')
    return (
      <section className={styles.market__focus}>
        <div className={styles['market__focus-head']}>
          <strong>{islandName(focus, names)}</strong>
          <span className={styles.market__muted}>{tierName(focus)}</span>
        </div>
        {listing && (
          <div className={styles.market__line}>
            <span className={styles.market__price}>{lyx(listing.priceWei)}</span>
            {listing.held ? (
              <span className={styles.market__muted}>Someone is buying it right now</span>
            ) : (
              <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} disabled={Boolean(busy) || !market} onClick={() => (address ? buy(focus) : onConnect())}>
                {busy === `buy:${focus}` ? <><Spinner size={12} label={step ?? 'Buying'} /> {step ?? 'Buying…'}</> : 'Buy now'}
              </button>
            )}
          </div>
        )}
        <form
          className={styles.market__line}
          onSubmit={(event) => {
            event.preventDefault()
            if (!address) return onConnect()
            if (wei) run(`offer:${focus}`, () => sign({ action: 'offer', plot: focus, priceWei: wei }), mineOffer ? 'Offer updated' : 'Offer sent. The owner can accept it.')
          }}
        >
          <label className={styles.market__field}>
            <input className={styles.market__input} inputMode="decimal" placeholder={mineOffer ? lyx(mineOffer.priceWei) : 'Your offer'} value={typed} onChange={(event) => setPrices((current) => ({ ...current, [`offer:${focus}`]: event.target.value }))} aria-label="Offer in LYX" />
            <span className={styles.market__unit}>LYX</span>
          </label>
          <button type="submit" className={styles.market__btn} disabled={Boolean(busy) || (address && !wei)}>
            {busy === `offer:${focus}` ? <><Spinner size={12} label="Sending" /> Sending…</> : mineOffer ? 'Update offer' : 'Make offer'}
          </button>
        </form>
        <p className={styles.market__hint}>An offer is a promise: you pay only if the owner accepts, then you have a day to pay.</p>
      </section>
    )
  }

  const saleTab = () =>
    listings.length ? (
      <ul className={styles.market__list}>
        {listings.map((listing) => {
          const own = sameAddress(listing.seller, me)
          return (
            <li key={listing.plot} className={styles.row}>
              <div className={styles.row__main}>
                <strong className={styles.row__name}>{listing.name || `Island #${listing.plot}`}</strong>
                <span className={styles.market__muted}>
                  {listing.tierName} · {listing.objects ? `${listing.objects} decorations` : 'not decorated'}
                </span>
                <Profile creator={listing.seller} variant="compact" size={14} fingerprint={false} minimal badgeSize="xs" />
              </div>
              <div className={styles.row__side}>
                <span className={styles.market__price}>{lyx(listing.priceWei)}</span>
                <div className={styles.row__actions}>
                  <button type="button" className={styles.market__icon} title="Visit" aria-label={`Visit island ${listing.plot}`} onClick={() => { onVisit(listing.plot); setLeaving(true) }}>
                    <MapPinIcon size={14} weight="bold" aria-hidden="true" />
                  </button>
                  {own ? (
                    <span className={styles.market__muted}>Yours</span>
                  ) : listing.held ? (
                    <span className={styles.market__muted}>Being bought</span>
                  ) : (
                    <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} disabled={Boolean(busy) || !market} onClick={() => (address ? buy(listing.plot) : onConnect())}>
                      {busy === `buy:${listing.plot}` ? <><Spinner size={12} label={step ?? 'Buying'} /> {step ?? 'Buying…'}</> : 'Buy'}
                    </button>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    ) : (
      <p className={styles.market__empty}>No islands for sale right now. Own one? List it from My islands.</p>
    )

  const plotCard = (plot) => {
    const listing = listingOf(plot.id)
    const listed = listing && sameAddress(listing.seller, me)
    const offers = received.filter((offer) => offer.plot === plot.id)
    const pending = offers.find((offer) => offer.status === 'accepted')
    const typed = prices[plot.id] ?? ''
    const wei = toWei(typed)
    const gift = gifts[plot.id]
    const giftTo = (gift ?? '').trim().toLowerCase()
    return (
      <li key={plot.id} className={clsx(styles.card, focus === plot.id && styles['card--focus'])}>
        <div className={styles.card__head}>
          <strong className={styles.row__name}>{plot.name || `Island #${plot.id}`}</strong>
          <span className={styles.market__muted}>{listed ? `For sale at ${lyx(listing.priceWei)}` : 'Not for sale'}</span>
        </div>
        {pending ? (
          <p className={styles.market__hint}>
            You accepted {lyx(pending.priceWei)}. The buyer has until {pending.trade ? timeLeft(pending.trade.expiresAt) : 'soon'} to pay; the island is held for them until then.
          </p>
        ) : (
          <>
            <form
              className={styles.market__line}
              onSubmit={(event) => {
                event.preventDefault()
                if (wei) run(`list:${plot.id}`, () => sign({ action: 'list', plot: plot.id, priceWei: wei }), listed ? 'Price updated' : 'Listed for sale')
              }}
            >
              <label className={styles.market__field}>
                <input className={styles.market__input} inputMode="decimal" placeholder={listed ? lyx(listing.priceWei) : 'Price'} value={typed} onChange={(event) => setPrices((current) => ({ ...current, [plot.id]: event.target.value }))} aria-label="Price in LYX" />
                <span className={styles.market__unit}>LYX</span>
              </label>
              <button type="submit" className={clsx(styles.market__btn, styles['market__btn--primary'])} disabled={Boolean(busy) || !wei}>
                {busy === `list:${plot.id}` ? <><Spinner size={12} label="Signing" /> Sign…</> : listed ? 'Update' : 'List'}
              </button>
              {listed && (
                <button type="button" className={styles.market__btn} disabled={Boolean(busy)} onClick={() => run(`delist:${plot.id}`, () => sign({ action: 'delist', plot: plot.id }), 'Taken off the market')}>
                  Delist
                </button>
              )}
            </form>
            {wei && fee !== null && <p className={styles.market__hint}>You get {sellerGets(wei)} after Hup&apos;s {fee / 100}% fee.</p>}
            {gift === undefined ? (
              <button type="button" className={styles.market__link} onClick={() => setGifts((current) => ({ ...current, [plot.id]: '' }))}>
                <GiftIcon size={13} weight="bold" aria-hidden="true" /> Give it away
              </button>
            ) : (
              <div className={styles.market__line}>
                <input className={clsx(styles.market__input, styles['market__input--wide'])} placeholder="Wallet to give it to (0x…)" value={gift} onChange={(event) => setGifts((current) => ({ ...current, [plot.id]: event.target.value }))} spellCheck={false} aria-label="Wallet to give it to" />
                {confirming === `gift:${plot.id}` ? (
                  <button type="button" className={clsx(styles.market__btn, styles['market__btn--danger'])} disabled={Boolean(busy)} onClick={() => run(`gift:${plot.id}`, () => sign({ action: 'gift', plot: plot.id, to: giftTo }), 'Island given away').then((done) => done && setGifts(({ [plot.id]: _gone, ...rest }) => rest))}>
                    {busy === `gift:${plot.id}` ? <><Spinner size={12} label="Signing" /> Sign…</> : 'Yes, give it'}
                  </button>
                ) : (
                  <button type="button" className={styles.market__btn} disabled={Boolean(busy) || !isEvmAddress(giftTo) || sameAddress(giftTo, me)} onClick={() => setConfirming(`gift:${plot.id}`)}>
                    Give
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {offers.filter((offer) => offer.status === 'open').length > 0 && (
          <ul className={styles.card__offers}>
            {offers
              .filter((offer) => offer.status === 'open')
              .map((offer) => (
                <li key={offer.id} className={styles.offer}>
                  <span className={styles.market__price}>{lyx(offer.priceWei)}</span>
                  <Profile creator={offer.buyer} variant="compact" size={14} fingerprint={false} minimal badgeSize="xs" />
                  <span className={styles.offer__actions}>
                    <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} disabled={Boolean(busy) || Boolean(pending) || !market} onClick={() => run(`accept:${offer.id}`, () => sign({ action: 'accept', offer: offer.id }), 'Accepted. The buyer has a day to pay.')}>
                      {busy === `accept:${offer.id}` ? <Spinner size={12} label="Signing" /> : 'Accept'}
                    </button>
                    <button type="button" className={styles.market__btn} disabled={Boolean(busy)} onClick={() => run(`decline:${offer.id}`, () => sign({ action: 'decline', offer: offer.id }), 'Declined')}>
                      Decline
                    </button>
                  </span>
                </li>
              ))}
          </ul>
        )}
      </li>
    )
  }

  const mineTab = () =>
    !address ? (
      <p className={styles.market__empty}>
        <button type="button" className={styles.market__link} onClick={onConnect}>Connect your wallet</button> to sell your islands.
      </p>
    ) : myPlots.length ? (
      <ul className={styles.market__list}>{myPlots.map(plotCard)}</ul>
    ) : (
      <p className={styles.market__empty}>You don&apos;t own an island yet. Buy one from the island shop, or from another player under For sale.</p>
    )

  const offersTab = () => {
    if (!address) return <p className={styles.market__empty}>Connect your wallet to see your offers.</p>
    if (!made.length) return <p className={styles.market__empty}>No offers yet. Walk onto someone&apos;s island and tap its name to make one.</p>
    return (
      <ul className={styles.market__list}>
        {made.map((offer) => (
          <li key={offer.id} className={styles.row}>
            <div className={styles.row__main}>
              <strong className={styles.row__name}>{islandName(offer.plot, names)}</strong>
              <span className={styles.market__muted}>
                {offer.status === 'accepted' ? `Accepted! Pay ${offer.trade ? timeLeft(offer.trade.expiresAt) : 'soon'}` : offer.status === 'lapsed' ? 'Accepted, but the day to pay ran out' : 'Waiting for the owner'}
              </span>
            </div>
            <div className={styles.row__side}>
              <span className={styles.market__price}>{lyx(offer.priceWei)}</span>
              <div className={styles.row__actions}>
                {offer.status === 'accepted' && (
                  <button type="button" className={clsx(styles.market__btn, styles['market__btn--primary'])} disabled={Boolean(busy)} onClick={() => payOffer(offer)}>
                    {busy === `pay:${offer.id}` ? <><Spinner size={12} label={step ?? 'Paying'} /> {step ?? 'Paying…'}</> : 'Pay'}
                  </button>
                )}
                <button type="button" className={styles.market__btn} disabled={Boolean(busy)} onClick={() => run(`withdraw:${offer.id}`, () => sign({ action: 'withdraw', offer: offer.id }), 'Offer withdrawn')}>
                  {offer.status === 'lapsed' ? 'Clear' : 'Withdraw'}
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    )
  }

  const offerCount = received.filter((offer) => offer.status === 'open').length
  const tabs = TABS.map((option) => (option.value === 'mine' && offerCount ? { ...option, label: `My islands (${offerCount})` } : option))

  return (
    <NativeDialog ref={dialogRef} lightDismiss className={styles.market} aria-label="Real estate" onExited={() => { setLeaving(false); onExited() }}>
      {open && (
        <>
          <header className={styles.market__head}>
            <StorefrontIcon size={20} weight="bold" aria-hidden="true" />
            <div className={styles.market__title}>
              <strong>Real estate</strong>
              <span className={styles.market__muted}>Buy and sell islands with other players, in LYX on LUKSO</span>
            </div>
            <button type="button" className={styles.market__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>
          {focusSection()}
          <SegmentedControl options={tabs} value={tab} onChange={setTab} label="Real estate" as="tabs" size="sm" fullWidth />
          <div className={styles.market__body}>
            {tab === 'history' ? (
              <IslandHistory focus={focus} names={names} />
            ) : error ? (
              <p className={styles.market__empty}>{error.message}</p>
            ) : !data ? (
              <ContentSpinner />
            ) : tab === 'sale' ? (
              saleTab()
            ) : tab === 'mine' ? (
              mineTab()
            ) : (
              offersTab()
            )}
          </div>
          {data && !market && <p className={styles.market__hint}>Buying opens soon: you can already list islands and make offers.</p>}
          {data?.sales?.length > 0 && tab === 'sale' && (
            <section className={styles.market__history}>
              <h3 className={styles.market__subtitle}>Recently</h3>
              <ul className={styles['market__history-list']}>
                {data.sales.slice(0, 6).map((sale, i) => (
                  <li key={`${sale.plot}:${sale.at}:${i}`} className={styles.market__muted}>
                    {islandName(sale.plot, names)} {recentLine(sale)}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {fee !== null && <p className={styles.market__fine}>Sellers get the price less Hup&apos;s {fee / 100}% fee. Islands are sold furnished; legendary finds stay with the seller.</p>}
        </>
      )}
    </NativeDialog>
  )
}
