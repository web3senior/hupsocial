'use client'

/**
 * @file components/island/Wardrobe.jsx
 * @description The look panel's Closet (the code's wardrobe), under the free basics: everything
 * else islanders wear (config/islandWardrobe.js), by slot, each card with a picture of the item
 * (wearThumbs). Tapping a card tries it on, on your figure in the panel only; tapping it again
 * takes it off. Buy pays the treasury like the islands do (lib/islandClient's buyIsland, kind
 * 'wear') and puts the item on; everything being tried on can be bought at once from the bar at
 * the bottom, one wallet payment. What you own, a tap wears or takes off, and everyone sees it.
 */

import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import { GiftIcon } from '@phosphor-icons/react'
import { useConfig, useConnection } from 'wagmi'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { openConnect } from '@/lib/connectDialog'
import { buyIsland, declined, islandError, shortStep } from '@/lib/islandClient'
import { RARITY, SLOT_ORDER, WARDROBE, WARDROBE_SLOTS, findWear } from '@/config/islandWardrobe'
import { TATTOO_SPOTS } from './islanderFigure'
import PayWith from './PayWith'
import useCoinPrice from './useCoinPrice'
import usePayChain from './usePayChain'
import WearGiftDialog from './WearGiftDialog'
import { useWearThumb } from './wearThumbs'
import styles from './Wardrobe.module.scss'

// How many items one payment may carry (lib/islandWardrobe's MAX_ITEMS_PER_ORDER)
const MAX_AT_ONCE = 6
// The tattoo spots' names on their chips (islanderFigure's TATTOO_SPOTS)
const SPOT_NAMES = { arm: 'Upper arm', forearm: 'Forearm', chest: 'Chest', back: 'Back', neck: 'Neck', leg: 'Thigh', ankle: 'Ankle' }

/** The item's picture, its colour dots until it's drawn (or when it can't be). */
function Picture({ item, gender }) {
  const url = useWearThumb(item, WARDROBE_SLOTS[item.slot], gender)
  if (url) return <img className={styles.wardrobe__picture} src={url} alt="" width={240} height={180} draggable={false} />
  return (
    <span className={clsx(styles.wardrobe__picture, styles['wardrobe__picture--dots'])} aria-hidden="true">
      {[...new Set(Object.values(item.colors))].slice(0, 3).map((color) => (
        <span key={color} className={styles.wardrobe__colour} style={{ '--colour': color }} />
      ))}
    </span>
  )
}

/**
 * @param {{ gender: 'girl'|'boy', worn: Record<string, string>, tried: Record<string, string|null>, onTry: (slot: string, id: string|undefined) => void, onClearTried: () => void, onWear: (items: Record<string, string|undefined>) => void, tattooAt?: string, onTattooAt: (spot: string) => void }} props
 * `worn` is what your look wears now, by slot. `tried` is what you're trying on in the panel;
 * `onTry` changes one slot of it and `onClearTried` empties it. `onWear` puts items on (or, with
 * undefined, takes a slot's off) for real, several slots at once.
 */
export default function Wardrobe({ gender, worn, tried, onTry, onClearTried, onWear, tattooAt, onTattooAt }) {
  const config = useConfig()
  const { address, chain } = useConnection()
  const { chain: payChain } = usePayChain()
  // Prices are set in dollars and shown in the coin you pay with
  const { format: price } = useCoinPrice()
  const [owned, setOwned] = useState(() => new Set())
  // What's being bought ({ ids, step }), or null
  const [busy, setBusy] = useState(null)
  // The item being bought as a gift, while its dialog is open
  const [giving, setGiving] = useState(null)

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/v1/islands/wardrobe?address=${encodeURIComponent(address ?? '')}`, { cache: 'no-store' })
      const result = await response.json().catch(() => null)
      if (!result?.success) return
      setOwned(new Set(result.data.owned))
    } catch {
      // The shop still shows; owned items come back on the next open
    }
  }, [address])

  useEffect(() => {
    const first = window.setTimeout(refresh, 0)
    return () => window.clearTimeout(first)
  }, [refresh])

  // Being tried on and not yours yet: what the bar offers to buy
  const trying = Object.values(tried)
    .map(findWear)
    .filter((item) => item && !item.free && !owned.has(item.id))
  const total = trying.reduce((sum, item) => sum + item.priceUsd, 0)

  const buy = async (items) => {
    if (!address) return openConnect()
    const ids = items.map((item) => item.id)
    setBusy({ ids, step: 'Pricing…' })
    try {
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: payChain.id, kind: 'wear', items: ids, onStep: (step) => setBusy({ ids, step }) })
      await refresh()
      if (result) {
        for (const item of items) onTry(item.slot, undefined)
        onWear(Object.fromEntries(items.map((item) => [item.slot, item.id])))
        toast(items.length === 1 ? `${items[0].name}: yours. Looking good!` : `${items.length} items: yours. Looking good!`, 'success')
      } else {
        toast(items.length === 1 ? 'Payment sent. Your item will arrive shortly.' : 'Payment sent. Your items will arrive shortly.', 'info')
      }
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  // A tap on a card: wear or take off what you own, try on or off what you don't
  const tap = (item, mine, wearing, tryingIt) => {
    if (mine) return onWear({ [item.slot]: wearing ? undefined : item.id })
    onTry(item.slot, tryingIt ? undefined : item.id)
  }

  return (
    <div className={styles.wardrobe}>
      <PayWith className={styles.wardrobe__pay} />
      {SLOT_ORDER.map(({ slot, name, note }) => (
        <section key={slot} className={styles.wardrobe__slot} aria-label={name} data-slot={slot}>
          <h4 className={styles.wardrobe__legend}>
            {name}
            {note && <span className={styles.wardrobe__slotNote}>{note}</span>}
          </h4>
          <ul className={styles.wardrobe__items}>
            {WARDROBE.filter((item) => item.slot === slot).map((item) => {
              // Free pieces (Christmas hats) are everyone's: worn straight away, nothing to buy or give
              const mine = item.free || owned.has(item.id)
              const wearing = worn[slot] === item.id
              const tryingIt = tried[slot] === item.id
              const working = busy?.ids.length === 1 && busy.ids[0] === item.id
              // A boat isn't worn: it's the one you take out from the pier
              const boat = slot === 'boat'
              const badge = wearing ? (boat ? 'Your boat' : 'Wearing') : tryingIt ? (boat ? 'Picked' : 'Trying on') : null
              return (
                <li key={item.id} className={clsx(styles.wardrobe__item, (wearing || tryingIt) && styles['wardrobe__item--on'])} style={{ '--rarity': RARITY[item.rarity].color }}>
                  <button
                    type="button"
                    className={styles.wardrobe__tap}
                    aria-pressed={mine ? wearing : tryingIt}
                    aria-label={`${item.name}: ${mine ? (wearing ? 'take off' : 'wear') : tryingIt ? 'stop trying on' : 'try on'}`}
                    onClick={() => tap(item, mine, wearing, tryingIt)}
                  >
                    <span className={styles.wardrobe__frame}>
                      <Picture item={item} gender={gender} />
                      <span className={styles.wardrobe__rarity}>{item.free ? 'Free' : RARITY[item.rarity].name}</span>
                      {badge && <span className={styles.wardrobe__badge}>{badge}</span>}
                    </span>
                    <span className={styles.wardrobe__name}>{item.name}</span>
                  </button>
                  <div className={styles.wardrobe__actions}>
                    {mine ? (
                      <button type="button" className={clsx(styles.wardrobe__button, !wearing && styles['wardrobe__button--main'])} onClick={() => onWear({ [slot]: wearing ? undefined : item.id })}>
                        {wearing ? (boat ? 'Plain boat' : 'Take off') : boat ? 'Use' : 'Wear'}
                      </button>
                    ) : (
                      <button type="button" className={clsx(styles.wardrobe__button, styles['wardrobe__button--main'])} onClick={() => buy([item])} disabled={Boolean(busy)}>
                        {working ? (
                          <>
                            <Spinner size={12} label={busy.step} />
                            <span className={styles.wardrobe__label}>{shortStep(busy.step)}</span>
                          </>
                        ) : (
                          `Buy ${price(item.priceUsd)}`
                        )}
                      </button>
                    )}
                    {!item.free && (
                      <button type="button" className={styles.wardrobe__gift} aria-label={`Send the ${item.name} as a gift`} title="Send as a gift" onClick={() => (address ? setGiving(item) : openConnect())} disabled={Boolean(busy)}>
                        <GiftIcon size={15} weight="bold" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {slot === 'tattoo' && (
            // Where the tattoo goes: free to change any time, on what you own or are trying on
            <div className={styles.wardrobe__spots} role="radiogroup" aria-label="Where your tattoo goes">
              {TATTOO_SPOTS.map((spot) => (
                <button
                  key={spot}
                  type="button"
                  role="radio"
                  aria-checked={(tattooAt ?? TATTOO_SPOTS[0]) === spot}
                  className={clsx(styles.wardrobe__spot, (tattooAt ?? TATTOO_SPOTS[0]) === spot && styles['wardrobe__spot--on'])}
                  onClick={() => onTattooAt(spot)}
                >
                  {SPOT_NAMES[spot]}
                </button>
              ))}
            </div>
          )}
        </section>
      ))}
      {giving && <WearGiftDialog item={giving} gender={gender} onClose={() => setGiving(null)} />}
      <p className={styles.wardrobe__note}>Tap the gift on any card to buy it for a friend. Trying on shows only here. Bought items are yours on every device, paid in the coin you pick, at its price of the moment.</p>
      {/* Everything being tried on, bought in one payment; stays at the bottom of the scroll */}
      {trying.length > 0 && (
        <div className={styles.wardrobe__bar} role="region" aria-label="Trying on">
          <span className={styles.wardrobe__barText}>
            <strong>{trying.length === 1 ? trying[0].name : `${trying.length} items`}</strong>
            <span className={styles.wardrobe__barSub}>{busy ? busy.step : `Trying on · ${price(total)}`}</span>
          </span>
          <button type="button" className={styles.wardrobe__button} onClick={onClearTried} disabled={Boolean(busy)}>
            Clear
          </button>
          <button type="button" className={clsx(styles.wardrobe__button, styles['wardrobe__button--main'], styles['wardrobe__button--wide'])} onClick={() => buy(trying)} disabled={Boolean(busy) || trying.length > MAX_AT_ONCE}>
            {busy ? (
              <>
                <Spinner size={12} label={busy.step} />
                <span className={styles.wardrobe__label}>{shortStep(busy.step)}</span>
              </>
            ) : trying.length > MAX_AT_ONCE ? (
              `Up to ${MAX_AT_ONCE} at once`
            ) : (
              `Buy ${trying.length === 1 ? '' : 'all '}${price(total)}`
            )}
          </button>
        </div>
      )}
    </div>
  )
}
