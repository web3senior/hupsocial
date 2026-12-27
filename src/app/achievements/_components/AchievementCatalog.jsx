'use client'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import useSWR from 'swr'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { COMMUNITY_STANDING, RARITY_LABELS, rarestFirst } from '@/config/achievements'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import useAchievementCatalog from '@/hooks/useAchievementCatalog'
import { useClientMounted } from '@/hooks/useClientMount'
import useFeatureAchievement from '@/hooks/useFeatureAchievement'
import { useProfile } from '@/hooks/useProfile'
import { getUserAchievements } from '@/lib/api'
import { openConnect } from '@/lib/connectDialog'
import AchievementDialog from '@/components/achievements/AchievementDialog'
import AchievementEmblem from '@/components/achievements/AchievementEmblem'
import { awardText, holdersText, progressShare } from '@/components/achievements/achievementWords'
import ProgressBar from '@/components/ui/ProgressBar'
import CatalogPlaceholder from './CatalogPlaceholder'
import { WHERE_TO_EARN, earnNote, nearness, standingText } from './howToEarn'
import styles from './AchievementCatalog.module.scss'

const NBSP = '\u00a0'

/**
 * The /achievements page. Signed out, every achievement in full colour, rarest first. Signed in,
 * what the reader has, then what is left with how far along they are, the nearest first. Either
 * way a press opens the details. The list paints from the catalog at once and its holder counts fill
 * in; a reader with a wallet waits on placeholders instead, since their page is laid out differently.
 */
export default function AchievementCatalog() {
  // The server never knows the wallet, so the first browser render must not either
  const mounted = useClientMounted()
  const active = useActiveWallet()
  const wallet = mounted && active.isConnected ? active.address : null

  const { data: stats, catalog, achievementById } = useAchievementCatalog()
  const { data: mine, error, isValidating, mutate } = useSWR(wallet ? ['achievements:mine', wallet] : null, ([, owner]) => getUserAchievements(owner, { progress: true }))
  const { profile, mutate: mutateProfile } = useProfile(wallet)
  const featuring = useFeatureAchievement(wallet, (featured) => {
    mutate({ ...mine, featured }, { revalidate: false })
    // The mark beside the reader's name reads the profile, wherever that is on screen
    if (profile) mutateProfile({ ...profile, achievements: { ...profile.achievements, featured } }, { revalidate: false })
  })

  const awardsById = useMemo(() => new Map((mine?.earned ?? []).map((row) => [row.id, row])), [mine])

  const isKnown = Boolean(wallet && mine)
  const isWaiting = Boolean(wallet) && !mine && !error
  const stepsOf = (item) => (isKnown ? mine.progress?.[item.id] : undefined)
  const ordered = rarestFirst(catalog)
  const earned = isKnown ? ordered.filter((item) => awardsById.has(item.id)) : []
  const rest = isKnown
    ? ordered.filter((item) => !awardsById.has(item.id)).sort((a, b) => nearness(b, stepsOf(b)) - nearness(a, stepsOf(a)))
    : ordered

  const dialogRef = useRef(null)
  const [openId, setOpenId] = useState(null)
  const shown = achievementById(openId)
  const open = (id) => {
    // Drawn before it opens, so the focus goes to its close button rather than to an empty box
    flushSync(() => {
      setOpenId(id)
      featuring.reset()
    })
    dialogRef.current?.open()
  }

  // A mark beside a name links here with its achievement in the address
  const openFromAddress = useEffectEvent(() => {
    const id = window.location.hash.slice(1)
    if (achievementById(id)) open(id)
  })
  useEffect(() => {
    const onHashChange = () => openFromAddress()
    const frame = requestAnimationFrame(onHashChange)
    window.addEventListener('hashchange', onHashChange)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('hashchange', onHashChange)
    }
  }, [])
  // Closed, it leaves the address too, so a reload does not open it again
  const clearAddress = () => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }

  return (
    <div className={styles.catalog} aria-busy={isWaiting || undefined}>
      <p className={styles.catalog__intro}>You earn these by taking part on Hup, and they stay on your profile. Pick one to show beside your name.</p>

      {isKnown && (
        <div className={styles.catalog__progress}>
          <p>
            <strong>{earned.length}</strong> of {catalog.length} earned
          </p>
          <ProgressBar value={earned.length} max={catalog.length} color="var(--text)" gradient={false} ariaLabel="Achievements earned" />
        </div>
      )}

      {/* Its place is kept before the browser knows whether there is a wallet, so the list never drops */}
      {!wallet && (
        <div className={clsx(styles.catalog__notice, !mounted && styles['catalog__notice--held'])}>
          <p>Connect a wallet to see which ones you have and how close you are to the rest.</p>
          <button type="button" onClick={() => openConnect()}>
            Connect wallet
          </button>
        </div>
      )}
      {wallet && error && !mine && (
        <div className={styles.catalog__notice} role="status">
          <p>Your achievements didn&rsquo;t load.</p>
          <button type="button" disabled={isValidating} onClick={() => mutate()}>
            Try again
          </button>
        </div>
      )}
      {isKnown && mine.hidden && (
        <p className={styles.catalog__notice}>
          Your achievements are hidden while {COMMUNITY_STANDING.blockedByOg} or more OG members have you blocked. They come back when enough of them
          unblock you.
        </p>
      )}

      {isWaiting && <CatalogPlaceholder />}

      {earned.length > 0 && (
        <section aria-labelledby="achievements-earned">
          <h2 id="achievements-earned" className={styles.catalog__heading}>
            Earned
          </h2>
          <Rise as="ul" targets="children" className={styles.shelf}>
            {earned.map((item) => (
              <li key={item.id} id={item.id}>
                <button type="button" className={styles.shelf__item} aria-haspopup="dialog" onClick={() => open(item.id)}>
                  <AchievementEmblem item={item} size={72} />
                  <span className={styles.shelf__name}>{item.name}</span>
                  <span className={styles.shelf__when}>{mine.featured?.id === item.id ? 'Beside your name' : awardText(awardsById.get(item.id))}</span>
                </button>
              </li>
            ))}
          </Rise>
        </section>
      )}

      {!isWaiting && rest.length > 0 && (
        <section aria-labelledby="achievements-rest">
          <h2 id="achievements-rest" className={styles.catalog__heading}>
            {isKnown ? 'Still to earn' : 'All achievements'}
          </h2>
          <ul className={styles.list}>
            {rest.map((item) => (
              <li key={item.id} id={item.id}>
                <button type="button" className={styles.list__item} aria-haspopup="dialog" onClick={() => open(item.id)}>
                  <AchievementEmblem item={item} size={52} locked={isKnown} progress={progressShare(stepsOf(item))} />
                  <span className={styles.list__what}>
                    <span className={styles.list__name}>
                      {item.name}
                      <span className={styles.list__rarity}>{RARITY_LABELS[item.rarity]}</span>
                    </span>
                    <span className={styles.list__text}>{item.description}</span>
                  </span>
                  <span className={styles.list__facts}>
                    {/* The line keeps its height until the holders are counted */}
                    {(isKnown && standingText(item, stepsOf(item))) || (stats ? holdersText(stats.holders[item.id] ?? 0) : NBSP)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AchievementDialog
        ref={dialogRef}
        item={shown}
        award={awardsById.get(openId)}
        locked={isKnown && !awardsById.has(openId)}
        steps={shown ? stepsOf(shown) : undefined}
        stats={stats}
        note={shown && !awardsById.has(openId) ? earnNote(shown, stepsOf(shown)) : null}
        action={WHERE_TO_EARN[openId]}
        featured={mine?.featured}
        featuring={featuring}
        onClose={clearAddress}
      />
    </div>
  )
}
