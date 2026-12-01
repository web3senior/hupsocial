'use client'

/**
 * @file GlobeHome.jsx
 * @description The Globes landing: mint up to ten globes at a time from the 4,000, the viewer's
 * own globes (revealing any still rolling in one go), every globe minted so far (newest first, to
 * visit), a box to open any globe by its number, and how it works. Before HupGlobes is deployed the mint card says so and shows a sample globe.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { useBlockNumber, useConnection } from 'wagmi'
import { HourglassMediumIcon, MagnifyingGlassIcon, MinusIcon, PlusIcon, SparkleIcon } from '@phosphor-icons/react'
import { GLOBE_MAX_PER_MINT, GLOBE_MAX_SUPPLY, GLOBE_REVEAL_MINUTES, GLOBES_ADDRESS, GLOBES_CHAIN_ID, GLOBES_MINT_PAUSED, GLOBES_PAUSED_NOTICE, parseGlobeNumber, revealMinutesLeft } from '@/config/globes'
import { openConnect } from '@/lib/connectDialog'
import { GLOBE_STATUS, GLOBES_ABI } from '@/lib/globeContracts'
import { globeKey, rollGlobe } from '@/lib/globeSeed'
import { cachedGlobeStill, requestGlobeStill } from '@/lib/globeStills'
import { formatLyx, sendGlobeTx } from '@/lib/globeTx'
import { shortTxError } from '@/lib/utils'
import { useGlobeCollection, useMintedGlobes } from '@/hooks/useGlobeChain'
import { toast } from '@/components/NextToast'
import { Spinner } from '@/components/Loading'
import Shimmer from '@/components/ui/Shimmer'
import Profile from '@/components/Profile'
import Globe from '@/components/globe/Globe'
import GlobeTier from '@/components/globe/GlobeTier'
import styles from './GlobeHome.module.scss'

const count = new Intl.NumberFormat('en')
// Globes added to the "All globes" list per page
const PAGE = 24

const STEPS = [
  { title: 'Mint', text: 'Each globe is rolled from the block after you mint, so nobody knows what you’ll get. 4,000 in all.' },
  { title: 'Dress it', text: 'Things for the sand, your own words in it, a backdrop, frosted or tinted glass. Try anything on first.' },
  { title: 'Keep or trade', text: 'Your globe is yours to keep, give away or sell. Its look and rarity go with it.' },
]

const STATUS_LABEL = {
  [GLOBE_STATUS.COMMITTED]: 'Rolling…',
  [GLOBE_STATUS.REVEALABLE]: 'Ready to reveal',
  [GLOBE_STATUS.EXPIRED]: 'Roll expired',
}

/**
 * One globe: its picture (frosted until revealed), number and tier or state. `owner` adds the
 * holder's profile, for the list of everyone's globes; it sits beside the card's link, not in it,
 * because the profile carries links of its own.
 */
function GlobeCard({ entry, owner = null }) {
  const ref = useRef(null)
  const revealed = entry.status === GLOBE_STATUS.REVEALED
  const globe = useMemo(() => rollGlobe(globeKey(entry.number), { seed: entry.seed || undefined }), [entry.number, entry.seed])
  const [still, setStill] = useState(() => cachedGlobeStill(globe))

  useEffect(() => {
    if (cachedGlobeStill(globe) || !ref.current) return
    let controller = null
    const observer = new IntersectionObserver(([seen]) => {
      if (seen.isIntersecting && !controller) {
        controller = new AbortController()
        requestGlobeStill(globe, { signal: controller.signal })
          .then(setStill)
          .catch((error) => {
            if (error?.name !== 'AbortError') console.error('Globe still failed', error)
          })
      } else if (!seen.isIntersecting && controller) {
        controller.abort()
        controller = null
      }
    }, { rootMargin: '240px' })
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      controller?.abort()
    }
  }, [globe])

  return (
    <li ref={ref} className={styles.card}>
      <Link href={`/globes/${entry.number}`} className={styles.card__link}>
        <div className={styles.card__picture}>
          {still ? (
            // A data URL rendered in this browser; there is nothing for next/image to optimise
            // eslint-disable-next-line @next/next/no-img-element
            <img src={still} alt="" width={240} height={240} className={clsx(styles.card__image, !revealed && styles['card__image--frosted'])} />
          ) : (
            <Shimmer className={styles.card__shimmer} />
          )}
        </div>
        <span className={styles.card__name}>{revealed ? globe.biome.name : `Globe #${entry.number}`}</span>
        <span className={styles.card__meta}>
          <span>#{entry.number}</span>
          {revealed ? <GlobeTier tier={globe.rarity.tier} /> : <span>{STATUS_LABEL[entry.status] || 'Checking…'}</span>}
        </span>
      </Link>
      {owner && <Profile creator={owner} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" className={styles.card__owner} />}
    </li>
  )
}

export default function GlobeHome() {
  const router = useRouter()
  const { address: wallet, chain: walletChain } = useConnection()
  const collection = useGlobeCollection(wallet)
  const searchId = useId()
  const [amount, setAmount] = useState(1)
  const [busy, setBusy] = useState(null)
  const [query, setQuery] = useState('')
  const [queryError, setQueryError] = useState('')
  const [shown, setShown] = useState(PAGE)
  const minted = useMintedGlobes(collection.totalMinted, shown)

  const sample = useMemo(() => rollGlobe('globe:sample'), [])
  const left = collection.totalMinted !== undefined ? GLOBE_MAX_SUPPLY - collection.totalMinted : null
  const soldOut = left === 0
  const most = Math.max(1, Math.min(GLOBE_MAX_PER_MINT, left ?? GLOBE_MAX_PER_MINT))
  const total = collection.mintPrice !== undefined ? collection.mintPrice * BigInt(amount) : undefined
  const revealable = collection.globes.filter((g) => g.status === GLOBE_STATUS.REVEALABLE)
  // Globes minted but not revealed yet: a roll left past its window expires, and rolling again
  // costs another mint, so the page warns with the time left on the soonest one
  const waiting = collection.globes.filter((g) => g.status === GLOBE_STATUS.COMMITTED || g.status === GLOBE_STATUS.REVEALABLE)
  const { data: blockNumber } = useBlockNumber({ chainId: GLOBES_CHAIN_ID, watch: waiting.length > 0, query: { enabled: waiting.length > 0 } })
  const minutesLeft = waiting.reduce((least, g) => {
    const left = revealMinutesLeft(g.commitBlock, blockNumber)
    return left === null ? least : least === null ? left : Math.min(least, left)
  }, null)

  const mint = async () => {
    setBusy('Minting…')
    try {
      await sendGlobeTx({ account: wallet, walletChainId: walletChain?.id, address: GLOBES_ADDRESS, abi: GLOBES_ABI, functionName: 'mint', args: [BigInt(amount)], value: total })
      toast(amount === 1 ? 'Minted! Now reveal your globe below.' : `Minted ${amount} globes! Now reveal them below.`, 'success')
      setAmount(1)
      await collection.refetch()
      await minted.refetch()
    } catch (error) {
      toast(shortTxError(error, 'The mint did not go through'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const revealAll = async () => {
    setBusy('Revealing…')
    try {
      await sendGlobeTx({ account: wallet, walletChainId: walletChain?.id, address: GLOBES_ADDRESS, abi: GLOBES_ABI, functionName: 'revealBatch', args: [revealable.map((g) => g.tokenId)] })
      toast('Revealed!', 'success')
      await collection.refetch()
      await minted.refetch()
    } catch (error) {
      toast(shortTxError(error, 'The reveal did not go through'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const onSearch = (event) => {
    event.preventDefault()
    const number = parseGlobeNumber(query)
    if (!number) {
      setQueryError(`Enter a globe number from 1 to ${count.format(GLOBE_MAX_SUPPLY)}`)
      return
    }
    setQueryError('')
    router.push(`/globes/${number}`)
  }

  return (
    <section className={styles.home}>
      <header className={styles.home__header}>
        <h1 className={styles.home__title}>Hup Globes</h1>
        <p className={styles.home__lede}>
          {count.format(GLOBE_MAX_SUPPLY)} little worlds in glass globes, and no two are alike. Mint one, dress it up, write in its sand, and keep it or trade it.
        </p>
      </header>

      {GLOBES_MINT_PAUSED && (
        <div className={clsx(styles.alert, styles['alert--info'])} role="status">
          <SparkleIcon size={22} weight="duotone" className={styles.alert__icon} aria-hidden="true" />
          <div className={styles.alert__body}>
            <p className={styles.alert__title}>Next version coming soon</p>
            <p className={styles.alert__text}>{GLOBES_PAUSED_NOTICE}</p>
          </div>
        </div>
      )}

      {waiting.length > 0 && (
        <div className={styles.alert} role="alert">
          <HourglassMediumIcon size={22} weight="duotone" className={styles.alert__icon} aria-hidden="true" />
          <div className={styles.alert__body}>
            <p className={styles.alert__title}>
              {waiting.length === 1 ? 'Your globe is waiting to be revealed' : `${waiting.length} of your globes are waiting to be revealed`}
            </p>
            <p className={styles.alert__text}>
              {minutesLeft === null
                ? `Reveal within about ${GLOBE_REVEAL_MINUTES} minutes of minting.`
                : minutesLeft < 1
                  ? 'Less than a minute left to reveal.'
                  : `About ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'} left to reveal.`}{' '}
              After that the roll expires, and rolling again costs another mint.
            </p>
          </div>
          {revealable.length > 0 ? (
            <button type="button" className={styles.alert__button} onClick={revealAll} disabled={Boolean(busy)}>
              {busy === 'Revealing…' ? <><Spinner size={14} label="Revealing" /> Revealing…</> : revealable.length === 1 ? 'Reveal now' : `Reveal all ${revealable.length}`}
            </button>
          ) : (
            <span className={styles.alert__wait}><Spinner size={14} label="Rolling" /> Rolling…</span>
          )}
        </div>
      )}

      <div className={styles.mint}>
        <div className={styles.mint__stage} aria-hidden="true">
          <Globe globe={sample} interactive={false} className={styles.mint__globe} label="A sample globe" />
        </div>
        <div className={styles.mint__body}>
          <h2 className={styles.mint__title}>Mint a globe</h2>
          {collection.configured ? (
            <>
              <p className={styles.mint__supply}>
                {collection.totalMinted === undefined
                  ? 'Checking supply…'
                  : `${count.format(collection.totalMinted)} of ${count.format(GLOBE_MAX_SUPPLY)} minted`}
              </p>
              {left !== null && (
                <div className={styles.mint__meter} aria-hidden="true">
                  <span className={styles['mint__meter-fill']} style={{ width: `${(collection.totalMinted / GLOBE_MAX_SUPPLY) * 100}%` }} />
                </div>
              )}
              {soldOut ? (
                <p className={styles.mint__text}>Sold out. Globes can still be bought from their owners.</p>
              ) : (
                <>
                  <div className={styles.mint__row}>
                    <div className={styles.stepper} role="group" aria-label="How many">
                      <button type="button" className={styles.stepper__button} onClick={() => setAmount((n) => Math.max(1, n - 1))} disabled={amount <= 1 || Boolean(busy)} aria-label="One fewer">
                        <MinusIcon size={14} weight="bold" aria-hidden="true" />
                      </button>
                      <span className={styles.stepper__value} aria-live="polite">{amount}</span>
                      <button type="button" className={styles.stepper__button} onClick={() => setAmount((n) => Math.min(most, n + 1))} disabled={amount >= most || Boolean(busy)} aria-label="One more">
                        <PlusIcon size={14} weight="bold" aria-hidden="true" />
                      </button>
                    </div>
                    <span className={styles.mint__price}>{total !== undefined ? formatLyx(total) : '…'}</span>
                  </div>
                  {GLOBES_MINT_PAUSED ? (
                    <button type="button" className={styles.mint__button} disabled>Minting paused</button>
                  ) : wallet ? (
                    <button type="button" className={styles.mint__button} onClick={mint} disabled={total === undefined || Boolean(busy)}>
                      {busy === 'Minting…' ? <><Spinner size={16} label="Minting" /> Minting…</> : amount === 1 ? 'Mint 1 globe' : `Mint ${amount} globes`}
                    </button>
                  ) : (
                    <button type="button" className={styles.mint__button} onClick={() => openConnect()}>Connect wallet to mint</button>
                  )}
                  {!GLOBES_MINT_PAUSED && (
                    <p className={styles.mint__note}>
                      After minting, reveal your globe within about {GLOBE_REVEAL_MINUTES} minutes, or the roll expires and rolling again costs another mint.
                    </p>
                  )}
                </>
              )}
            </>
          ) : (
            <p className={styles.mint__text}>Minting opens soon: {count.format(GLOBE_MAX_SUPPLY)} globes, each rolled from the block after it&apos;s minted.</p>
          )}
        </div>
      </div>

      {collection.configured && wallet && (
        <section className={styles.shelf} aria-labelledby="yourGlobesTitle">
          <div className={styles.shelf__header}>
            <h2 id="yourGlobesTitle" className={styles.shelf__title}>Your globes</h2>
            {revealable.length > 0 && (
              <button type="button" className={styles.shelf__reveal} onClick={revealAll} disabled={Boolean(busy)}>
                {busy === 'Revealing…' ? <><Spinner size={14} label="Revealing" /> Revealing…</> : `Reveal ${revealable.length === 1 ? 'it' : `all ${revealable.length}`}`}
              </button>
            )}
          </div>
          {collection.globes.length ? (
            <ul className={styles.shelf__grid}>
              {collection.globes.map((entry) => <GlobeCard key={entry.number} entry={entry} />)}
            </ul>
          ) : (
            <p className={styles.shelf__empty}>No globes yet. Mint one above, or buy one from its owner.</p>
          )}
        </section>
      )}

      {collection.configured && collection.totalMinted > 0 && (
        <section className={styles.shelf} aria-labelledby="allGlobesTitle">
          <div className={styles.shelf__header}>
            <h2 id="allGlobesTitle" className={styles.shelf__title}>
              All globes
              <span className={styles.shelf__count}>{count.format(collection.totalMinted)}</span>
            </h2>
          </div>
          <ul className={styles.shelf__grid}>
            {minted.globes.map((entry) => (
              <GlobeCard key={entry.number} entry={entry} owner={entry.owner} />
            ))}
          </ul>
          {shown < collection.totalMinted && (
            <button type="button" className={styles.shelf__more} onClick={() => setShown((n) => n + PAGE)} disabled={minted.loading}>
              {minted.loading ? <><Spinner size={14} label="Loading" /> Loading…</> : 'Show more'}
            </button>
          )}
        </section>
      )}

      <form className={styles.search} onSubmit={onSearch} role="search">
        <label htmlFor={searchId} className={styles.search__label}>Open a globe by its number</label>
        <div className={styles.search__row}>
          <input
            id={searchId}
            className={styles.search__input}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="#1234"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={Boolean(queryError)}
            aria-describedby={queryError ? `${searchId}-error` : undefined}
          />
          <button type="submit" className={styles.search__button}>
            <MagnifyingGlassIcon size={16} weight="bold" aria-hidden="true" />
            Open
          </button>
        </div>
        {queryError && <p id={`${searchId}-error`} className={styles.search__error}>{queryError}</p>}
      </form>

      <ol className={styles.steps}>
        {STEPS.map((step, i) => (
          <li key={step.title} className={styles.steps__item}>
            <span className={styles.steps__number} aria-hidden="true">{i + 1}</span>
            <h3 className={styles.steps__title}>{step.title}</h3>
            <p className={styles.steps__text}>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
