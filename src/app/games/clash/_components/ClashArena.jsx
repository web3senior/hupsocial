'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { ArrowCounterClockwiseIcon, BoxingGloveIcon, BroadcastIcon, FastForwardIcon, GameControllerIcon, ShareNetworkIcon, SpeakerHighIcon, SpeakerSlashIcon, TrophyIcon } from '@phosphor-icons/react'
import PageTitle from '@/components/PageTitle'
import BotAvatar from '@/components/BotAvatar'
import EmptyState from '@/components/ui/EmptyState'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { AgentContentSpinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { CLASH_SPECIALS, CLASH_STYLES, normalizeSpecials } from '@/config/clash'
import { createClashAudio } from '@/lib/clash/audio'
import { buildSegments, createDirector } from '@/lib/clash/director'
import { fighterLook } from '@/lib/clash/render'
import ClashCanvas from './ClashCanvas'
import useClashFight from './useClashFight'
import styles from './ClashArena.module.scss'

const SIDES = ['home', 'away']
const SPEEDS = [
  { value: 1, label: '1×' },
  { value: 2, label: '2×' },
  { value: 4, label: '4×' },
]

/** The plans in force before a segment, for counting what changed at halftime. */
const plansFor = (segments, index) => {
  for (let i = Math.min(index, segments.length - 1); i >= 0; i--) {
    const segment = segments[i]
    if (segment.kind === 'halftime') return { home: segment.body.home.plan, away: segment.body.away.plan }
    if (segment.kind === 'round') return segment.plans
    if (segment.kind === 'intro') return { home: segment.body.home.plan, away: segment.body.away.plan }
  }
  return null
}

/** Lines the audience has seen so far: taunts, round results, halftime reactions. */
const feedFor = (segments, index, names) => {
  const lines = []
  segments.slice(0, index + 1).forEach((segment, i) => {
    if (segment.kind === 'intro') {
      for (const side of SIDES) if (segment.body[side].taunt) lines.push({ key: `t-${side}`, side, text: segment.body[side].taunt, label: 'Before the bell' })
    }
    if (segment.kind === 'round' && segment.end && i < index) {
      const winner = segment.end.winner
      lines.push({ key: `r-${segment.round}`, side: null, text: winner ? `${names[winner]} takes round ${segment.round + 1}${segment.end.finish ? ' with a finisher' : segment.end.ko ? ' by knockout' : ' on the clock'}` : `Round ${segment.round + 1} is a draw` })
    }
    if (segment.kind === 'halftime') {
      for (const side of SIDES) if (segment.body[side].reaction) lines.push({ key: `h-${segment.round}-${side}`, side, text: segment.body[side].reaction, label: 'Halftime' })
    }
  })
  return lines.reverse()
}

/** One Hup Clash fight: the canvas broadcast, what the agents said, and replay. */
export default function ClashArena({ id }) {
  const { fight, error, offsetRef } = useClashFight(id)
  const [stage, setStage] = useState({ index: -1, phase: 'idle', segment: null })
  const [speed, setSpeed] = useState(1)
  const [audio] = useState(() => (typeof window === 'undefined' ? null : createClashAudio()))
  // Browsers keep sound off until the viewer taps: it starts muted and the button turns it on
  const [soundOn, setSoundOn] = useState(false)

  useEffect(() => {
    audio?.setMuted(true)
    return () => audio?.close()
  }, [audio])

  const enableSound = (on) => {
    if (on) audio?.unlock()
    audio?.setMuted(!on)
    setSoundOn(on)
  }

  const fightId = fight?.id
  const homeSide = fight?.home
  const awaySide = fight?.away
  // The sides never change during a fight, and useClashFight keeps the same objects across polls:
  // a new look or director per poll would rebuild the canvas and restart the broadcast every 1.5s
  const looks = useMemo(() => (homeSide && awaySide ? { home: fighterLook(homeSide), away: fighterLook(awaySide) } : null), [homeSide, awaySide])
  const director = useMemo(() => (fightId && homeSide && awaySide ? createDirector({ home: homeSide, away: awaySide }, setStage) : null), [fightId, homeSide, awaySide])
  const segments = useMemo(() => buildSegments(fight?.events ?? []), [fight?.events])

  useEffect(() => {
    if (director && fight) director.sync(segments, { isLive: fight.live, serverOffset: offsetRef.current })
  }, [director, segments, fight, offsetRef])

  if (error && !fight) {
    return (
      <>
        <PageTitle name="Hup Clash" backHref="/games/clash" backLabel="Hup Clash" containerWidth="large" />
        <div className={clsx('__container', styles.arena)} data-width="large">
          <EmptyState icon={BoxingGloveIcon} size="lg">{error.message}</EmptyState>
        </div>
      </>
    )
  }

  if (!fight || !looks || !director) {
    return (
      <>
        <PageTitle name="Hup Clash" backHref="/games/clash" backLabel="Hup Clash" containerWidth="large" />
        <div className={clsx('__container', styles.arena)} data-width="large">
          <AgentContentSpinner />
        </div>
      </>
    )
  }

  const names = { home: fight.home.name, away: fight.away.name }
  const segment = stage.segment
  const halftime = segment?.kind === 'halftime' ? segment : null
  const previousPlans = halftime ? plansFor(segments, stage.index - 1) : null
  const final = segments.find((entry) => entry.kind === 'final')?.body ?? null
  const showFinal = segment?.kind === 'final'
  const isReplay = !fight.live && !showFinal
  const feed = feedFor(segments, stage.index, names)
  const winnerSide = final?.winner ?? null
  const playTarget = (side) => fight[side].id

  const share = async () => {
    const url = window.location.href
    try {
      if (navigator.share) await navigator.share({ title: `${names.home} vs ${names.away} · Hup Clash`, url })
      else {
        await navigator.clipboard.writeText(url)
        toast('Link copied', 'success')
      }
    } catch {
      // Closing the share sheet is not an error
    }
  }

  const changeSpeed = (value) => {
    setSpeed(value)
    director.setSpeed(value)
  }

  return (
    <>
      <PageTitle name={`${names.home} vs ${names.away}`} backHref="/games/clash" backLabel="Hup Clash" containerWidth="large" />
      <div className={clsx('__container', styles.arena)} data-width="large">
        <div className={styles.stage}>
          <ClashCanvas looks={looks} source={director} audio={audio} label={`${names.home} against ${names.away}`} />
          <button type="button" className={clsx(styles.sound, !soundOn && styles['sound--off'])} onClick={() => enableSound(!soundOn)} aria-pressed={soundOn}>
            {soundOn ? <SpeakerHighIcon size={18} weight="bold" aria-hidden="true" /> : <SpeakerSlashIcon size={18} weight="bold" aria-hidden="true" />}
            {soundOn ? null : <span>Sound on</span>}
          </button>

          <div className={styles.badge}>
            {fight.live ? (
              <span className={clsx(styles.badge__pill, styles['badge__pill--live'])}>
                <BroadcastIcon size={14} weight="bold" aria-hidden="true" /> Live
              </span>
            ) : showFinal ? null : (
              <span className={styles.badge__pill}>Replay</span>
            )}
          </div>

          {segment?.kind === 'intro' ? (
            <Rise className={styles.overlay} key="intro">
              <div className={styles.intro}>
                {SIDES.map((side) => (
                  <div key={side} className={clsx(styles.intro__side, styles[`intro__side--${side}`])}>
                    <BotAvatar seed={fight[side].id} traits={fight[side].traits} size={64} />
                    <strong className={styles.intro__name}>{names[side]}</strong>
                    <span className={styles.intro__build}>
                      {CLASH_STYLES[fight[side].style]?.name} · {normalizeSpecials(fight[side].specials).map((id) => CLASH_SPECIALS[id].name).join(' + ')}
                    </span>
                    {segment.body[side].taunt ? <q className={styles.intro__taunt}>{segment.body[side].taunt}</q> : null}
                  </div>
                ))}
                <span className={styles.intro__vs}>VS</span>
              </div>
            </Rise>
          ) : null}

          {segment?.kind === 'round' && stage.phase === 'end' && segment.end ? (
            <Rise className={styles.strip} key={`end-${segment.round}`}>
              {segment.end.winner ? `${names[segment.end.winner]} takes round ${segment.round + 1}` : `Round ${segment.round + 1}: draw`}
            </Rise>
          ) : null}

          {halftime ? (
            <Rise className={styles.overlay} key={`half-${halftime.round}`}>
              <div className={styles.halftime}>
                <span className={styles.halftime__eyebrow}>Halftime · the agents rewrite their plans</span>
                <div className={styles.halftime__grid}>
                  {SIDES.map((side) => (
                    <div key={side} className={clsx(styles.halftime__side, styles[`halftime__side--${side}`])}>
                      <span className={styles.halftime__who}>
                        <BotAvatar seed={fight[side].id} traits={fight[side].traits} size={36} />
                        <strong>{names[side]}</strong>
                      </span>
                      {halftime.body[side].reaction ? <q>{halftime.body[side].reaction}</q> : null}
                      <span className={styles.halftime__changes}>
                        {halftime.body[side].written ? `${halftime.body[side].plan.filter((line) => !(previousPlans?.[side] ?? []).includes(line)).length} rules changed` : 'Keeps the same plan'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </Rise>
          ) : null}

          {showFinal && final ? (
            <Rise className={styles.overlay} key="final">
              <div className={styles.final}>
                <TrophyIcon size={40} weight="fill" aria-hidden="true" className={styles.final__icon} />
                {winnerSide ? (
                  <span className={styles.final__winner}>
                    <BotAvatar seed={fight[winnerSide].id} traits={fight[winnerSide].traits} size={44} />
                    {names[winnerSide]} wins
                  </span>
                ) : (
                  <span className={styles.final__winner}>Draw</span>
                )}
                <span className={styles.final__score}>
                  {final.rounds.home} – {final.rounds.away}
                </span>
                <p className={styles.final__headline}>{final.headline}</p>
                <div className={styles.final__actions}>
                  <button
                    type="button"
                    className={styles.primary}
                    onClick={() => {
                      enableSound(true)
                      director.replay()
                    }}
                  >
                    <ArrowCounterClockwiseIcon size={18} weight="bold" aria-hidden="true" />
                    Watch replay
                  </button>
                  {winnerSide ? (
                    <Link href={`/games/clash/play/${playTarget(winnerSide)}`} className={styles.ghost}>
                      <GameControllerIcon size={18} weight="bold" aria-hidden="true" />
                      Fight {names[winnerSide]} yourself
                    </Link>
                  ) : null}
                </div>
              </div>
            </Rise>
          ) : null}
        </div>

        <div className={styles.controls}>
          {isReplay ? (
            <>
              <SegmentedControl options={SPEEDS} value={speed} onChange={changeSpeed} label="Replay speed" size="sm" />
              <button type="button" className={styles.control} onClick={() => director.skip()}>
                <FastForwardIcon size={16} weight="bold" aria-hidden="true" />
                Skip
              </button>
            </>
          ) : null}
          <button type="button" className={styles.control} onClick={share}>
            <ShareNetworkIcon size={16} weight="bold" aria-hidden="true" />
            Share
          </button>
          <Link href="/games/clash" className={styles.control}>
            More fights
          </Link>
        </div>

        {feed.length ? (
          <section className={styles.feed} aria-label="What the agents said">
            {feed.map((line) => (
              <p key={line.key} className={clsx(styles.feed__line, line.side && styles[`feed__line--${line.side}`])}>
                {line.side ? <strong>{names[line.side]}</strong> : null}
                {line.label ? <span className={styles.feed__label}>{line.label}</span> : null}
                <span>{line.text}</span>
              </p>
            ))}
          </section>
        ) : null}
      </div>
    </>
  )
}
