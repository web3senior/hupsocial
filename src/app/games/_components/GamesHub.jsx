'use client'

import Link from 'next/link'
import useSWR from 'swr'
import clsx from 'clsx'
import { Reveal } from 'cube-motion/react'
import { CaretRightIcon, TrophyIcon } from '@phosphor-icons/react'
import PageTitle from '@/components/PageTitle'
import { GAMES } from '@/config/games'
import { clashSparringPartner } from '@/config/clash'
import FighterPortrait from '../clash/_components/FighterPortrait'
import styles from './GamesHub.module.scss'

const number = new Intl.NumberFormat()
const fetcher = (url) => fetch(url).then((response) => response.json())

const CLASH_COVER = clashSparringPartner('striker')

/** Small drawn covers, so each card shows what the game looks like without an image. */
const Cover = ({ id }) => {
  if (id === 'sum-rush') {
    return (
      <span className={clsx(styles.cover, styles['cover--sum'])} aria-hidden="true">
        {[7, 3, 5, 9].map((value, index) => (
          <span key={index} className={clsx(styles.cover__tile, index === 1 && styles['cover__tile--on'])}>
            {value}
          </span>
        ))}
      </span>
    )
  }
  if (id === 'odd-one') {
    return (
      <span className={clsx(styles.cover, styles['cover--odd'])} aria-hidden="true">
        {Array.from({ length: 9 }, (_, index) => (
          <span key={index} className={clsx(styles.cover__shade, index === 5 && styles['cover__shade--odd'])} />
        ))}
      </span>
    )
  }
  if (id === 'clash') {
    return (
      <span className={clsx(styles.cover, styles['cover--clash'])} aria-hidden="true">
        <FighterPortrait fighter={CLASH_COVER} />
      </span>
    )
  }
  return null
}

/** /games: every game on Hup as one list of cards, mini games with their top score. */
export default function GamesHub() {
  const { data } = useSWR('/api/v1/games', fetcher, { refreshInterval: 30000 })
  const stats = data?.stats ?? {}

  return (
    <>
      <PageTitle name="Games" />
      <div className={clsx('__container', styles.hub)} data-width="large">
        <Reveal as="ul" targets="children" className={styles.minis} aria-label="Games">
          {GAMES.map((game) => {
            const stat = stats[game.id]
            return (
              <li key={game.id}>
                <Link href={game.path} className={styles.mini}>
                  <Cover id={game.id} />
                  <span className={styles.mini__body}>
                    <strong className={styles.mini__name}>{game.name}</strong>
                    <span className={styles.mini__tagline}>{game.tagline}</span>
                    <span className={styles.mini__meta}>
                      {game.meta}
                      {stat ? (
                        <span className={styles.mini__top}>
                          <TrophyIcon size={12} weight="bold" aria-hidden="true" />
                          {number.format(stat.top)} · {number.format(stat.players)} {stat.players === 1 ? 'player' : 'players'}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <CaretRightIcon size={16} weight="bold" aria-hidden="true" className={styles.mini__caret} />
                </Link>
              </li>
            )
          })}
        </Reveal>
      </div>
    </>
  )
}
