'use client'

/**
 * @file GlobeView.jsx
 * @description One globe's page: the globe to spin (and open full screen), beside a customizer
 * that previews decor on it as it's tapped, plus its rarity and traits, who holds it, revealing
 * and the published odds. A revealed globe draws from its onchain seed; before HupGlobes is
 * deployed the page shows a preview, and once it is, an unrevealed or unminted globe stays
 * frosted so nobody mistakes a preview for the real roll. Decor is held by wallets, so a globe
 * wears what its holder owns. The globe stays in view (sticky) while the customizer scrolls.
 */

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { ArrowLeftIcon, ArrowsOutIcon, ChartBarIcon } from '@phosphor-icons/react'
import { GLOBE_MAX_SUPPLY } from '@/config/globes'
import { sameAddress } from '@/lib/address'
import { GLOBE_STATUS } from '@/lib/globeContracts'
import { globeKey, placeDecor, rollGlobe } from '@/lib/globeSeed'
import { useGlobeDecor, useGlobeToken } from '@/hooks/useGlobeChain'
import Globe from '@/components/globe/Globe'
import GlobeTier from '@/components/globe/GlobeTier'
import GlobeCustomizer from './GlobeCustomizer'
import GlobeFullscreen from './GlobeFullscreen'
import GlobeOddsDialog from './GlobeOddsDialog'
import GlobeRevealPanel from './GlobeRevealPanel'
import styles from './GlobeView.module.scss'

const NOTHING_TRIED = { things: new Set(), backdrop: undefined, glass: undefined, weather: undefined, writing: null }
const count = new Intl.NumberFormat('en')

export default function GlobeView({ number }) {
  const { address: wallet } = useConnection()
  const chain = useGlobeToken(number)
  const decor = useGlobeDecor(chain.owner)
  const [trying, setTrying] = useState(NOTHING_TRIED)
  // Typed words reach the scene once typing pauses, so the globe rebuilds once, not per key
  const [settledWriting, setSettledWriting] = useState(null)
  const [dialog, setDialog] = useState(null)

  useEffect(() => {
    const id = setTimeout(() => setSettledWriting(trying.writing), 350)
    return () => clearTimeout(id)
  }, [trying.writing])

  const isOwner = Boolean(chain.owner) && sameAddress(wallet, chain.owner)
  const revealed = chain.status === GLOBE_STATUS.REVEALED
  // Once the contract is live, only a revealed globe is the real thing
  const frosted = chain.configured && !revealed
  const minted = chain.configured && chain.status !== undefined && chain.status !== GLOBE_STATUS.NONE

  const rolled = useMemo(() => rollGlobe(globeKey(number), { seed: chain.seed || undefined }), [number, chain.seed])
  const kinds = [...decor.ownedKinds, ...trying.things]
  const kindsKey = kinds.join(',')
  const backdrop = trying.backdrop === undefined ? decor.backdrop : trying.backdrop
  const glass = trying.glass === undefined ? decor.glass : trying.glass
  const weather = trying.weather === undefined ? decor.weather : trying.weather
  const writing = settledWriting ?? decor.writing?.text
  const globe = useMemo(
    () => placeDecor(rolled, kinds, { writing, backdrop, glass, weather }),
    // The key stands in for the array, so a refetch with the same pieces doesn't rebuild the scene
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rolled, kindsKey, writing, backdrop, glass, weather],
  )
  const traits = globe.traits.filter((t) => t.trait_type !== 'Rarity')
  const ownerLabel = isOwner ? 'Yours' : chain.owner ? `${chain.owner.slice(0, 6)}…${chain.owner.slice(-4)}` : null

  return (
    <section className={styles.view}>
      <Link href="/globes" className={styles.view__back}>
        <ArrowLeftIcon size={14} weight="bold" aria-hidden="true" />
        Globes
      </Link>

      <div className={styles.view__layout}>
        <div className={styles.view__stage}>
          <Globe globe={globe} className={clsx(styles.view__globe, frosted && styles['view__globe--frosted'])} sound={!frosted} />
          {frosted ? (
            <p className={styles.view__veil}>{minted ? 'Rolling…' : 'Not minted yet'}</p>
          ) : (
            <p className={styles.view__hint}>Drag to spin</p>
          )}
          {!chain.configured && <span className={styles.view__chip}>Preview</span>}
          {!frosted && (
            <button type="button" className={styles.view__expand} onClick={() => setDialog('fullscreen')} aria-label="Full screen" title="Full screen">
              <ArrowsOutIcon size={18} weight="bold" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className={styles.view__info}>
          <header className={styles.view__header}>
            {!frosted && <GlobeTier tier={globe.rarity.tier} />}
            <h1 className={styles.view__title}>{frosted ? `Globe #${number}` : globe.biome.name}</h1>
            <p className={styles.view__number}>
              #{number} of {count.format(GLOBE_MAX_SUPPLY)}
              {ownerLabel && (
                <>
                  {' · '}
                  <Link href={`/${chain.owner}`} className={styles.view__owner}>{ownerLabel}</Link>
                </>
              )}
            </p>
          </header>

          <div className={styles.view__actions}>
            <button type="button" className={styles.view__action} onClick={() => setDialog('odds')}>
              <ChartBarIcon size={16} weight="bold" aria-hidden="true" />
              Rarity odds
            </button>
          </div>

          {!frosted && (
            <dl className={styles.view__traits}>
              {traits.map((trait) => (
                <div key={trait.trait_type} className={styles.view__trait}>
                  <dt className={styles['view__trait-name']}>{trait.trait_type}</dt>
                  <dd className={styles['view__trait-value']}>{trait.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <div className={styles.view__side}>
          <GlobeRevealPanel number={number} isOwner={isOwner} chain={chain} onShowOdds={() => setDialog('odds')} />
          <GlobeCustomizer
            owner={chain.owner}
            isOwner={isOwner}
            decor={decor}
            trying={trying}
            onTry={(next) => setTrying((current) => ({ ...current, ...next }))}
            onReset={() => setTrying(NOTHING_TRIED)}
          />
        </div>
      </div>

      {dialog === 'odds' && <GlobeOddsDialog onClose={() => setDialog(null)} />}
      {dialog === 'fullscreen' && <GlobeFullscreen globe={globe} onClose={() => setDialog(null)} />}
    </section>
  )
}
