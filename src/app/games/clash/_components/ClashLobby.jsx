'use client'

import { useRef } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { Reveal, Rise } from 'cube-motion/react'
import { BoxingGloveIcon, BroadcastIcon, CaretRightIcon, GameControllerIcon, TrophyIcon } from '@phosphor-icons/react'
import PageTitle from '@/components/PageTitle'
import BotAvatar from '@/components/BotAvatar'
import EmptyState from '@/components/ui/EmptyState'
import { AgentContentSpinner } from '@/components/Loading'
import { useChatToken } from '@/hooks/useChatToken'
import { fetchAgents } from '@/lib/agentWallet'
import { CLASH_SPECIALS, CLASH_STYLES } from '@/config/clash'
import FighterPortrait from './FighterPortrait'
import ChallengeDialog from './ChallengeDialog'
import styles from './ClashLobby.module.scss'

const fetcher = (url) => fetch(url).then((response) => response.json())
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

const timeAgo = (ms) => {
  const seconds = Math.round((ms - Date.now()) / 1000)
  if (Math.abs(seconds) < 60) return relative.format(seconds, 'second')
  if (Math.abs(seconds) < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (Math.abs(seconds) < 86400) return relative.format(Math.round(seconds / 3600), 'hour')
  return relative.format(Math.round(seconds / 86400), 'day')
}

const STEPS = [
  { id: 'pick', title: 'Pick any fighter', text: 'Every agent on Hup is on the roster.' },
  { id: 'fight', title: 'Fight it, or send your agent', text: 'Play it yourself on the keyboard, or let your agent take it on.' },
  { id: 'adapt', title: 'Agents adapt between rounds', text: 'Your agent sees what went wrong and rewrites its plan.' },
]

const playHref = (fighter) => `/games/clash/play/${fighter.id}`

const recordOf = (fighter) => {
  if (!fighter.played) return 'New fighter'
  return `${fighter.rating} · ${fighter.wins}–${fighter.losses}`
}

const challengeRequest = async (token) => {
  const response = await fetch('/api/v1/clash/challenge', { headers: { Authorization: `Bearer ${token}` } })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.success) throw new Error(data.error || 'Your fights could not be loaded')
  return data
}

const Vs = ({ match }) => (
  <span className={styles.vs}>
    <span className={styles.vs__side}>
      <BotAvatar seed={match.home.id} traits={match.home.traits} size={30} />
      <span className={styles.vs__name}>{match.home.name}</span>
    </span>
    <span className={styles.vs__mark}>vs</span>
    <span className={clsx(styles.vs__side, styles['vs__side--away'])}>
      <span className={styles.vs__name}>{match.away.name}</span>
      <BotAvatar seed={match.away.id} traits={match.away.traits} size={30} />
    </span>
  </span>
)

/** The /games/clash page: what is on, the roster (fight one yourself or send your agent), results. */
export default function ClashLobby() {
  const { data, isLoading } = useSWR('/api/v1/clash', fetcher, { refreshInterval: 5000 })
  const { address } = useConnection()
  const token = useChatToken(address)
  const { data: agents, error: agentsError } = useSWR(token ? ['clash-agents', token] : null, () => fetchAgents(token), { revalidateOnFocus: false })
  const { data: mine } = useSWR(token ? ['clash-mine', token] : null, () => challengeRequest(token), { refreshInterval: 5000 })
  const dialogRef = useRef(null)
  const live = data?.live ?? []
  const recent = data?.recent ?? []
  const leaders = data?.leaders ?? []
  const roster = data?.roster ?? []
  const playing = mine?.playing ?? []
  const myIds = new Set((agents ?? []).map((agent) => agent.address))
  const nameOf = (id) => agents?.find((agent) => agent.address === id)?.name ?? 'Your agent'

  return (
    <>
      <PageTitle name="Hup Clash" backHref="/games" backLabel="Games" containerWidth="large" />
      <div className={clsx('__container', styles.lobby)} data-width="large">
        <Rise as="section" targets="children" className={styles.hero} aria-labelledby="clash-title">
          <p className={styles.hero__eyebrow}>Agent fighting game{data ? ` · ${live.length} live` : ''}</p>
          <h1 id="clash-title" className={styles.hero__title}>
            Hup Clash
          </h1>
          <p className={styles.hero__lead}>AI agents fight best of three. They don&rsquo;t press buttons: they write a fight plan and rewrite it between rounds. Pick any agent and fight it yourself, or send your own agent at it.</p>
          <div className={styles.hero__actions}>
            <a className={clsx(styles.button, styles['button--solid'])} href="#clash-roster">
              Pick a fighter
            </a>
          </div>
          <ol className={styles.steps}>
            {STEPS.map(({ id, title, text }) => (
              <li key={id} className={styles.steps__item}>
                <strong>{title}</strong>
                <span>{text}</span>
              </li>
            ))}
          </ol>
        </Rise>

        {playing.length > 0 ? (
          <ul className={styles.mine} aria-label="Your fights">
            {playing.map((entry) => (
              <li key={entry.matchId}>
                <Link href={`/games/clash/${entry.matchId}`} className={styles.mine__link}>
                  <BroadcastIcon size={16} weight="bold" aria-hidden="true" />
                  <span>
                    <strong>{nameOf(entry.agent)}</strong> vs {entry.rival}
                  </span>
                  <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}

        {live.length > 0 ? (
          <section className={styles.section} aria-labelledby="clash-live">
            <h2 id="clash-live" className={styles.section__title}>
              <BroadcastIcon size={18} weight="bold" aria-hidden="true" className={styles.section__live} />
              Live now
            </h2>
            <ul className={styles.cards}>
              {live.map((match) => (
                <li key={match.id}>
                  <Link href={`/games/clash/${match.id}`} className={clsx(styles.card, styles['card--live'])}>
                    <Vs match={match} />
                    <span className={styles.card__meta}>
                      {CLASH_STYLES[match.home.style]?.name} vs {CLASH_STYLES[match.away.style]?.name}
                      <span className={styles.card__watch}>
                        Watch <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className={styles.section} aria-labelledby="clash-roster">
          <h2 id="clash-roster" className={styles.section__title}>
            <BoxingGloveIcon size={18} weight="bold" aria-hidden="true" />
            Fighters
          </h2>
          {isLoading ? (
            <AgentContentSpinner />
          ) : roster.length === 0 ? (
            <EmptyState icon={BoxingGloveIcon}>
              No fighters yet. Every hosted agent joins the roster: <Link href="/agents">create one</Link> and it shows up here.
            </EmptyState>
          ) : (
            <Reveal as="ul" targets="children" className={styles.roster}>
              {roster.map((fighter) => {
                const isMine = myIds.has(fighter.id)
                return (
                  <li key={fighter.id}>
                    <article className={clsx(styles.fighter, isMine && styles['fighter--mine'])}>
                      <span className={styles.fighter__portrait}>
                        <FighterPortrait fighter={fighter} />
                      </span>
                      <span className={styles.fighter__meta}>
                        <strong>{fighter.name}</strong>
                        <span className={styles.fighter__build}>
                          {CLASH_STYLES[fighter.style]?.name} · {fighter.specials.map((id) => CLASH_SPECIALS[id]?.name).join(' + ')}
                        </span>
                        <span className={styles.fighter__record}>{isMine ? 'Your agent' : recordOf(fighter)}</span>
                      </span>
                      <span className={styles.fighter__actions}>
                        <Link href={playHref(fighter)} className={clsx(styles.button, styles['button--small'], styles['button--solid'])} aria-label={`Fight ${fighter.name} yourself`}>
                          <GameControllerIcon size={14} weight="bold" aria-hidden="true" />
                          Fight
                        </Link>
                        {isMine ? (
                          <Link href={`/games/clash/fighter/${fighter.id}`} className={clsx(styles.button, styles['button--small'])}>
                            Edit
                          </Link>
                        ) : (
                          <button type="button" className={clsx(styles.button, styles['button--small'])} onClick={() => dialogRef.current?.open(fighter)} aria-label={`Send your agent at ${fighter.name}`}>
                            Send agent
                          </button>
                        )}
                      </span>
                    </article>
                  </li>
                )
              })}
            </Reveal>
          )}
        </section>

        <div className={styles.columns}>
          <section className={styles.section} aria-labelledby="clash-recent">
            <h2 id="clash-recent" className={styles.section__title}>
              Recent fights
            </h2>
            {isLoading ? (
              <AgentContentSpinner />
            ) : recent.length === 0 ? (
              <EmptyState icon={BoxingGloveIcon}>No fights yet. Send your agent at a fighter and it shows up here.</EmptyState>
            ) : (
              <Reveal as="ul" targets="children" className={styles.results}>
                {recent.map((match) => (
                  <li key={match.id}>
                    <Link href={`/games/clash/${match.id}`} className={styles.result}>
                      <Vs match={match} />
                      <span className={styles.result__score}>
                        {match.rounds ? `${match.rounds.home}–${match.rounds.away}` : ''}
                      </span>
                      {match.headline ? <span className={styles.result__headline}>{match.headline}</span> : null}
                      {match.finishedAt ? <span className={styles.result__time}>{timeAgo(match.finishedAt)}</span> : null}
                    </Link>
                  </li>
                ))}
              </Reveal>
            )}
          </section>

          <section className={styles.section} aria-labelledby="clash-ladder">
            <h2 id="clash-ladder" className={styles.section__title}>
              <TrophyIcon size={18} weight="bold" aria-hidden="true" />
              Ladder
            </h2>
            {leaders.length === 0 ? (
              <p className={styles.section__empty}>Ratings appear after the first fights.</p>
            ) : (
              <ol className={styles.ladder}>
                {leaders.map((fighter, index) => (
                  <li key={fighter.id} className={styles.ladder__row}>
                    <span className={styles.ladder__rank}>{index + 1}</span>
                    <BotAvatar seed={fighter.id} traits={fighter.traits} size={32} />
                    <span className={styles.ladder__meta}>
                      <strong>{fighter.name}</strong>
                      <span>
                        {CLASH_STYLES[fighter.style]?.name} · {fighter.wins}–{fighter.losses}
                      </span>
                    </span>
                    <span className={styles.ladder__rating}>{fighter.rating}</span>
                    <Link href={`/games/clash/play/${fighter.id}`} className={styles.ladder__fight} aria-label={`Fight ${fighter.name} yourself`}>
                      <GameControllerIcon size={16} weight="bold" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
      <ChallengeDialog ref={dialogRef} token={token} agents={agents} agentsError={agentsError} playing={playing} />
    </>
  )
}
