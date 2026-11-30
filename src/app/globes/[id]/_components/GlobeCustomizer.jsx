'use client'

/**
 * @file GlobeCustomizer.jsx
 * @description Dress a globe: tabs of decor (things for the sand, sand writing, backdrops,
 * glass), where tapping a tile shows it on the globe at once, and a basket bar that adds up
 * everything being tried and buys it in one transaction (HupGlobeDecor.buyBatch) — for the
 * viewer's own globe, or as a gift to this one. Owned pieces are always on; a globe wears one
 * backdrop, one glass and one weather, so those tabs pick rather than toggle. Until the decor contract is
 * deployed everything previews and nothing is for sale.
 */

import { useId, useMemo, useState } from 'react'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { CheckIcon } from '@phosphor-icons/react'
import { DECOR_CATEGORIES, GLOBE_DECOR, GLOBE_DECOR_ADDRESS, SAND_WRITING } from '@/config/globes'
import { GLOBE_DECOR_ABI } from '@/lib/globeContracts'
import { BACKDROPS, GLASS_FINISHES } from '@/lib/globeLooks'
import { DEFAULT_WRITING, MAX_WRITING_BYTES, cleanWriting } from '@/lib/globeSeed'
import { shortTxError } from '@/lib/utils'
import { toast } from '@/components/NextToast'
import { Spinner } from '@/components/Loading'
import { formatLyx, sendGlobeTx } from '@/lib/globeTx'
import styles from './GlobeCustomizer.module.scss'

const count = new Intl.NumberFormat('en')
const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const encoder = new TextEncoder()

/** A short and a long word on a piece's sale, from its onchain terms. */
const saleOf = (configured, terms, nowSeconds) => {
  if (!configured) return { open: false, chip: 'Soon', detail: 'The shop opens soon. Previews are free.' }
  if (!terms) return { open: false, chip: 'Soon', detail: 'Not on sale yet.' }
  if (terms.onSale) {
    const left = terms.maxSupply ? terms.maxSupply - terms.minted : null
    const parts = [formatLyx(terms.price)]
    if (left !== null) parts.push(`${count.format(left)} of ${count.format(terms.maxSupply)} left`)
    if (terms.saleEndsAt) parts.push(`until ${day.format(terms.saleEndsAt * 1000)}`)
    return { open: true, chip: formatLyx(terms.price), detail: parts.join(' · ') }
  }
  if (terms.maxSupply && terms.minted >= terms.maxSupply) return { open: false, chip: 'Sold out', detail: 'Sold out.' }
  if (terms.saleStartsAt && nowSeconds < terms.saleStartsAt) {
    return { open: false, chip: day.format(terms.saleStartsAt * 1000), detail: `On sale ${day.format(terms.saleStartsAt * 1000)}.` }
  }
  return { open: false, chip: 'Closed', detail: 'Not on sale right now.' }
}

function TileArt({ item }) {
  if (item.category === 'backdrop') {
    return <span className={styles.tile__swatch} style={{ background: BACKDROPS[item.kind]?.swatch }} aria-hidden="true" />
  }
  if (item.category === 'glass') {
    return (
      <span className={clsx(styles.tile__swatch, styles['tile__swatch--glass'])} aria-hidden="true">
        <span className={styles.tile__orb} style={{ background: GLASS_FINISHES[item.kind]?.swatch }} />
      </span>
    )
  }
  if (item.image) {
    // A small static logo from /public; nothing for next/image to optimise
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={styles.tile__image} src={item.image} alt="" width={40} height={40} />
  }
  return <span className={styles.tile__icon} aria-hidden="true">{item.icon}</span>
}

/**
 * @param {string|null} props.owner who holds this globe; a purchase lands in their wallet (null
 *   while it isn't minted, when the shop only previews)
 * @param {boolean} props.isOwner
 * @param {ReturnType<import('@/hooks/useGlobeChain').useGlobeChain>['decor']} props.decor
 * @param {{ things: Set<string>, backdrop: string|null|undefined, glass: string|null|undefined, weather: string|null|undefined, writing: string|null }} props.trying
 *   what is being tried on; for backdrop, glass and weather, undefined means "what the globe
 *   wears" and null the room, glass and clear sky it rolled
 * @param {(next: object) => void} props.onTry merges into `trying`
 * @param {() => void} props.onReset
 */
export default function GlobeCustomizer({ owner, isOwner, decor, trying, onTry, onReset }) {
  const { address, chain: walletChain } = useConnection()
  const writingId = useId()
  const [tab, setTab] = useState('things')
  const [focused, setFocused] = useState(null)
  const [busy, setBusy] = useState(null)
  const [nowSeconds] = useState(() => Math.floor(Date.now() / 1000))

  const owned = (item) => decor.ownedTypeIds.has(item.typeId)
  const termsOf = (item) => saleOf(decor.configured, decor.shop.get(item.typeId), nowSeconds)

  // --- What the basket holds ---
  const wornBackdrop = trying.backdrop === undefined ? decor.backdrop : trying.backdrop
  const wornGlass = trying.glass === undefined ? decor.glass : trying.glass
  const wornWeather = trying.weather === undefined ? decor.weather : trying.weather
  const writingWords = cleanWriting(trying.writing ?? '')

  const tried = useMemo(() => {
    const items = GLOBE_DECOR.filter((item) => {
      if (owned(item)) return false
      if (item.category === 'things') return trying.things.has(item.kind)
      if (item.category === 'backdrop') return trying.backdrop === item.kind
      if (item.category === 'glass') return trying.glass === item.kind
      if (item.category === 'weather') return trying.weather === item.kind
      if (item.category === 'writing') return Boolean(writingWords)
      return false
    })
    return items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trying, writingWords, decor.ownedTypeIds])
  // Nothing can be bought for a globe nobody holds yet
  const basket = owner ? tried.filter((item) => termsOf(item).open) : []
  const total = basket.reduce((sum, item) => sum + decor.shop.get(item.typeId).price, 0n)
  const previewOnly = tried.length - basket.length
  const anythingTried = trying.things.size > 0 || trying.backdrop !== undefined || trying.glass !== undefined || trying.weather !== undefined || trying.writing !== null

  // --- Actions ---
  const buyBasket = async () => {
    setBusy('basket')
    try {
      await sendGlobeTx({
        account: address,
        walletChainId: walletChain?.id,
        address: GLOBE_DECOR_ADDRESS,
        abi: GLOBE_DECOR_ABI,
        functionName: 'buyBatch',
        args: [basket.map((item) => BigInt(item.typeId)), owner],
        value: total,
      })
      toast(isOwner ? `${basket.length === 1 ? basket[0].name : `${basket.length} pieces`} added to your globe` : 'Sent as a gift', 'success')
      await decor.refetch()
      // Bought words still need writing onchain; keep them in the box for the Write button
      onTry({ things: new Set(), backdrop: undefined, glass: undefined, weather: undefined })
    } catch (error) {
      toast(shortTxError(error, 'The purchase did not go through'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const savedWords = decor.writing?.text || ''
  const draftWords = trying.writing ?? savedWords
  const draftBytes = encoder.encode(draftWords).length
  const canWrite = Boolean(isOwner && decor.writing && trying.writing !== null && cleanWriting(draftWords) !== savedWords && draftBytes <= MAX_WRITING_BYTES)

  const writeWords = async () => {
    setBusy('writing')
    try {
      await sendGlobeTx({
        account: address,
        walletChainId: walletChain?.id,
        address: GLOBE_DECOR_ADDRESS,
        abi: GLOBE_DECOR_ABI,
        functionName: 'inscribe',
        args: [decor.writing.tokenId, cleanWriting(draftWords)],
      })
      toast(cleanWriting(draftWords) ? 'Written in your sand' : 'Back to hup.social', 'success')
      await decor.refetch()
      onTry({ writing: null })
    } catch (error) {
      toast(shortTxError(error, 'The writing was not saved'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const pick = (item) => {
    setFocused(item.typeId)
    if (owned(item) && item.category === 'things') return
    if (item.category === 'things') {
      const things = new Set(trying.things)
      if (things.has(item.kind)) things.delete(item.kind)
      else things.add(item.kind)
      onTry({ things })
    } else if (item.category === 'backdrop' || item.category === 'glass' || item.category === 'weather') {
      const worn = { backdrop: wornBackdrop, glass: wornGlass, weather: wornWeather }[item.category]
      onTry({ [item.category]: worn === item.kind ? null : item.kind })
    }
  }

  const items = GLOBE_DECOR.filter((item) => item.category === tab)
  const focusedItem = GLOBE_DECOR.find((item) => item.typeId === focused && item.category === tab) || null
  const picksOne = tab === 'backdrop' || tab === 'glass' || tab === 'weather'
  const wornInTab = { backdrop: wornBackdrop, glass: wornGlass, weather: wornWeather }[tab]

  return (
    <section className={styles.customizer} aria-labelledby="globeCustomizeTitle">
      <header className={styles.customizer__header}>
        <h2 id="globeCustomizeTitle" className={styles.customizer__title}>{isOwner ? 'Dress your globe' : 'Dress this globe'}</h2>
        <p className={styles.customizer__lede}>Tap anything to see it on the globe. Decor is just for looks: it never changes rarity.</p>
      </header>

      <div className={styles.customizer__tabs} role="tablist" aria-label="Decor">
        {DECOR_CATEGORIES.map((category) => (
          <button
            key={category.id}
            type="button"
            role="tab"
            id={`globe-tab-${category.id}`}
            aria-selected={tab === category.id}
            aria-controls="globe-tab-panel"
            className={clsx(styles.customizer__tab, tab === category.id && styles['customizer__tab--active'])}
            onClick={() => setTab(category.id)}
          >
            {category.name}
          </button>
        ))}
      </div>

      <div id="globe-tab-panel" role="tabpanel" aria-labelledby={`globe-tab-${tab}`} className={styles.customizer__panel}>
        {tab === 'writing' && (
          <div className={styles.writing}>
            <label className={styles.writing__label} htmlFor={writingId}>
              {decor.writing && isOwner ? 'Your words in the sand' : 'Try your words in the sand'}
            </label>
            <div className={styles.writing__row}>
              <input
                id={writingId}
                className={styles.writing__input}
                value={draftWords}
                onChange={(event) => onTry({ writing: event.target.value })}
                placeholder={DEFAULT_WRITING}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={draftBytes > MAX_WRITING_BYTES}
                aria-describedby={`${writingId}-count`}
                disabled={busy === 'writing'}
              />
              {decor.writing && isOwner && decor.configured && (
                <button type="button" className={styles.writing__button} disabled={!canWrite || Boolean(busy)} onClick={writeWords}>
                  {busy === 'writing' ? <Spinner size={14} label="Writing" /> : 'Write it'}
                </button>
              )}
            </div>
            <span id={`${writingId}-count`} className={styles.writing__count}>
              {draftBytes > MAX_WRITING_BYTES ? 'Too long' : `${MAX_WRITING_BYTES - draftBytes} left`}
              {!decor.writing && ` · ${termsOf(SAND_WRITING).detail}`}
            </span>
          </div>
        )}

        {tab !== 'writing' && (
          <ul className={styles.customizer__grid}>
            {picksOne && (
              <li>
                <button
                  type="button"
                  className={clsx(styles.tile, !wornInTab && styles['tile--on'])}
                  aria-pressed={!wornInTab}
                  onClick={() => {
                    setFocused(null)
                    onTry({ [tab]: null })
                  }}
                >
                  <span className={clsx(styles.tile__swatch, styles['tile__swatch--original'])} aria-hidden="true" />
                  <span className={styles.tile__name}>{tab === 'weather' ? 'Clear' : 'Original'}</span>
                  <span className={styles.tile__chip}>Free</span>
                </button>
              </li>
            )}
            {items.map((item) => {
              const isOwned = owned(item)
              const on = item.category === 'things' ? isOwned || trying.things.has(item.kind) : wornInTab === item.kind
              return (
                <li key={item.typeId}>
                  <button
                    type="button"
                    className={clsx(styles.tile, on && styles['tile--on'], isOwned && styles['tile--owned'])}
                    aria-pressed={on}
                    aria-label={`${item.name}${isOwned ? ', owned' : ''}`}
                    onClick={() => pick(item)}
                  >
                    <TileArt item={item} />
                    <span className={styles.tile__name}>{item.name}</span>
                    <span className={styles.tile__chip}>
                      {isOwned ? (
                        <>
                          <CheckIcon size={11} weight="bold" aria-hidden="true" /> Owned
                        </>
                      ) : termsOf(item).chip}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {focusedItem && (
          <p className={styles.customizer__detail}>
            <strong>{focusedItem.name}.</strong> {focusedItem.blurb} {!owned(focusedItem) && termsOf(focusedItem).detail}
          </p>
        )}
      </div>

      <footer className={styles.basket} aria-live="polite">
        <div className={styles.basket__summary}>
          {basket.length > 0 ? (
            <>
              <span className={styles.basket__count}>{basket.length === 1 ? basket[0].name : `${basket.length} pieces`}</span>
              <span className={styles.basket__total}>{formatLyx(total)}</span>
            </>
          ) : (
            <span className={styles.basket__hint}>
              {previewOnly > 0 ? (owner ? 'Previewing. Not on sale yet.' : 'Previewing. This globe isn’t minted yet.') : 'Nothing picked yet'}
            </span>
          )}
        </div>
        <div className={styles.basket__actions}>
          {anythingTried && (
            <button type="button" className={styles.basket__reset} onClick={onReset} disabled={Boolean(busy)}>
              Reset
            </button>
          )}
          {basket.length > 0 && (
            <button
              type="button"
              className={styles.basket__buy}
              disabled={!address || Boolean(busy)}
              title={address ? undefined : 'Connect a wallet to buy'}
              onClick={buyBasket}
            >
              {busy === 'basket' ? <Spinner size={16} label="Buying" /> : isOwner || !address ? 'Buy' : 'Gift'}
            </button>
          )}
        </div>
      </footer>
    </section>
  )
}
