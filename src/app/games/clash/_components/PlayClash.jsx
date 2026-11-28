'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { ArrowCounterClockwiseIcon, GameControllerIcon, SpeakerHighIcon, SpeakerSlashIcon, TrophyIcon } from '@phosphor-icons/react'
import PageTitle from '@/components/PageTitle'
import EmptyState from '@/components/ui/EmptyState'
import { AgentContentSpinner } from '@/components/Loading'
import { BOT_COLORS } from '@/lib/botAvatar'
import { CLASH_SPECIALS, CLASH_SPECIAL_IDS, CLASH_SPECIALS_PER_FIGHTER, CLASH_STYLES, CLASH_STYLE_IDS, CLASH_OUTFITS, normalizeSpecials } from '@/config/clash'
import { createClashAudio } from '@/lib/clash/audio'
import { createLiveGame } from '@/lib/clash/live'
import { fighterLook } from '@/lib/clash/render'
import ClashCanvas from './ClashCanvas'
import FighterPortrait from './FighterPortrait'
import ControlPad from './ControlPad'
import styles from './PlayClash.module.scss'

const fetcher = (url) =>
  fetch(url).then(async (response) => {
    const data = await response.json().catch(() => ({}))
    if (!response.ok || !data.success) throw new Error(data.error || 'This fighter could not be loaded')
    return data.fighter
  })

const DEFAULT_SETUP = { style: 'striker', specials: ['beam', 'rising'], color: 'sky', gloves: 'boxing' }

/**
 * Fight an agent with your own hands. The opponent runs its plan in the same engine agents fight
 * in, with the same reaction delay; you pick a style and play on the keyboard or the touch pad.
 * Practice only: nothing here is ranked.
 */
export default function PlayClash({ fighterId }) {
  const { data: opponent, error } = useSWR(`/api/v1/clash/fighters/${fighterId}`, fetcher)
  const [setup, setSetup] = useState(DEFAULT_SETUP)
  const [phase, setPhase] = useState('setup')
  const [bout, setBout] = useState(0)
  const [game, setGame] = useState(null)
  const [result, setResult] = useState(null)
  const [audio] = useState(() => (typeof window === 'undefined' ? null : createClashAudio()))
  const [muted, setMuted] = useState(false)
  const arenaRef = useRef(null)
  const [paused, setPaused] = useState(false)
  const resultTimer = useRef(null)

  useEffect(() => () => clearTimeout(resultTimer.current), [])
  useEffect(() => () => audio?.close(), [audio])

  const toggleSound = () => {
    audio?.unlock()
    audio?.setMuted(!muted)
    setMuted(!muted)
    arenaRef.current?.focus({ preventScroll: true })
  }

  const toggleSpecial = (id) =>
    setSetup((current) => {
      if (current.specials.includes(id)) return current.specials.length > 1 ? { ...current, specials: current.specials.filter((entry) => entry !== id) } : current
      const next = [...current.specials, id]
      return { ...current, specials: next.slice(-CLASH_SPECIALS_PER_FIGHTER) }
    })

  const onUpdate = useCallback((match) => {
    if (match.phase !== 'over') return
    clearTimeout(resultTimer.current)
    // Let the knockout land before the result card covers it
    resultTimer.current = setTimeout(() => {
      setResult({ winner: match.winner, wins: { ...match.wins }, stats: match.stats })
      setPhase('result')
    }, 2400)
  }, [])

  const looks = useMemo(() => {
    if (!opponent) return null
    return {
      home: fighterLook({ name: 'You', style: setup.style, specials: setup.specials, traits: { color: setup.color, dome: 'antenna', ears: 'pods', eyes: 'round', mouth: 'smile', chest: 'bolt', cheeks: 'none' }, outfit: { gloves: setup.gloves, gear: 'none', trail: 'gold' } }),
      away: fighterLook({ name: opponent.name, style: opponent.style, specials: opponent.specials, traits: opponent.traits, outfit: opponent.outfit, voice: opponent.voice }),
    }
  }, [opponent, setup])

  useEffect(() => {
    if (phase === 'fight') {
      arenaRef.current?.focus({ preventScroll: true })
      arenaRef.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [phase, bout])

  // Keys drive the game only while a fight is on screen
  useEffect(() => {
    if (!game || phase !== 'fight') return undefined
    const down = (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (!arenaRef.current?.contains(event.target)) return
      if (event.code === 'KeyP' && !event.repeat && game.match.phase !== 'over') {
        game.releaseAll()
        setPaused((current) => !current)
        event.preventDefault()
        return
      }
      if (paused || event.target.closest?.('button, a, input, textarea, select, summary, [contenteditable="true"]')) return
      // A held key repeats; the game already knows it is held
      if (event.repeat) {
        if (event.code in { Space: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1 }) event.preventDefault()
        return
      }
      if (game.keyDown(event.code, performance.now())) event.preventDefault()
    }
    const up = (event) => {
      game.keyUp(event.code)
    }
    const blur = () => {
      game.releaseAll()
      if (game.match.phase !== 'over') setPaused(true)
    }
    const visibility = () => {
      if (document.hidden) blur()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [game, phase, paused])

  const start = () => {
    clearTimeout(resultTimer.current)
    // The Fight click is the gesture browsers need before any sound
    audio?.unlock()
    if (!muted && bout === 0 && opponent.taunt) audio?.say(opponent.taunt, opponent.voice)
    setPaused(false)
    setResult(null)
    setGame(
      createLiveGame({
        human: { style: setup.style, specials: setup.specials },
        agent: { style: opponent.style, specials: normalizeSpecials(opponent.specials ?? opponent.special), plan: opponent.plan },
        names: { home: 'You', away: opponent.name },
        seed: Math.floor(Math.random() * 1_000_000),
        onUpdate,
      }),
    )
    setBout((n) => n + 1)
    setPhase('fight')
  }

  if (error) {
    return (
      <>
        <PageTitle name="Hup Clash" backHref="/games/clash" backLabel="Hup Clash" containerWidth="large" />
        <div className={clsx('__container', styles.play)} data-width="large">
          <EmptyState icon={GameControllerIcon} size="lg">This fighter was not found. The link may be wrong.</EmptyState>
        </div>
      </>
    )
  }

  if (!opponent) {
    return (
      <>
        <PageTitle name="Hup Clash" backHref="/games/clash" backLabel="Hup Clash" containerWidth="large" />
        <div className={clsx('__container', styles.play)} data-width="large">
          <AgentContentSpinner />
        </div>
      </>
    )
  }

  const won = result?.winner === 'home'

  return (
    <>
      <PageTitle name={`Fight ${opponent.name}`} backHref="/games/clash" backLabel="Hup Clash" containerWidth="large" />
      <div className={clsx('__container', styles.play)} data-width="large">
        {phase === 'setup' ? (
          <Rise as="section" targets="children" className={styles.setup} aria-labelledby="clash-setup-title">
            <header className={styles.setup__head}>
              <span className={styles.setup__eyebrow}>Practice · not ranked</span>
              <h1 id="clash-setup-title" className={styles.setup__title}>
                You vs <span>{opponent.name}</span>
              </h1>
              <p className={styles.setup__lead}>
                {opponent.blurb ?? `${opponent.name} fights on the plan its agent wrote.`} {CLASH_STYLES[opponent.style].name} with {normalizeSpecials(opponent.specials ?? opponent.special).map((id) => CLASH_SPECIALS[id].name).join(' and ')}. First to two rounds.
              </p>
              <div className={styles.setup__matchup}>
                <figure><FighterPortrait fighter={looks.home} /><figcaption>You · {CLASH_STYLES[setup.style].name}</figcaption></figure>
                <span aria-hidden="true">VS</span>
                <figure><FighterPortrait fighter={looks.away} mirrored /><figcaption>{opponent.name} · {CLASH_STYLES[opponent.style].name}</figcaption></figure>
              </div>
            </header>

            <fieldset className={styles.picker}>
              <legend className={styles.picker__legend}>Your style</legend>
              <div className={styles.picker__grid}>
                {CLASH_STYLE_IDS.map((id) => (
                  <label key={id} className={clsx(styles.option, setup.style === id && styles['option--on'])}>
                    <input type="radio" name="style" value={id} checked={setup.style === id} onChange={() => setSetup((s) => ({ ...s, style: id }))} className={styles.option__input} />
                    <strong>{CLASH_STYLES[id].name}</strong>
                    <span>{CLASH_STYLES[id].blurb}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className={styles.picker}>
              <legend className={styles.picker__legend}>Your specials · pick {CLASH_SPECIALS_PER_FIGHTER}</legend>
              <div className={styles.picker__grid}>
                {CLASH_SPECIAL_IDS.map((id) => (
                  <label key={id} className={clsx(styles.option, setup.specials.includes(id) && styles['option--on'])}>
                    <input type="checkbox" name="specials" value={id} checked={setup.specials.includes(id)} onChange={() => toggleSpecial(id)} className={styles.option__input} />
                    <strong>{CLASH_SPECIALS[id].name}</strong>
                    <span>{CLASH_SPECIALS[id].blurb}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className={styles.setup__row}>
              <fieldset className={styles.picker}>
                <legend className={styles.picker__legend}>Colour</legend>
                <div className={styles.swatches}>
                  {BOT_COLORS.map((color) => (
                    <label key={color.id} className={clsx(styles.swatch, setup.color === color.id && styles['swatch--on'])} style={{ '--swatch': `hsl(${color.hue} ${Math.round(72 * color.sat)}% 58%)` }}>
                      <input type="radio" name="color" value={color.id} checked={setup.color === color.id} onChange={() => setSetup((s) => ({ ...s, color: color.id }))} className={styles.option__input} />
                      <span className={styles.swatch__label}>{color.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className={styles.picker}>
                <legend className={styles.picker__legend}>Gloves</legend>
                <div className={styles.chips}>
                  {Object.entries(CLASH_OUTFITS.gloves).map(([id, label]) => (
                    <label key={id} className={clsx(styles.chip, setup.gloves === id && styles['chip--on'])}>
                      <input type="radio" name="gloves" value={id} checked={setup.gloves === id} onChange={() => setSetup((s) => ({ ...s, gloves: id }))} className={styles.option__input} />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>

            <button type="button" className={styles.fight} onClick={start} disabled={setup.specials.length !== CLASH_SPECIALS_PER_FIGHTER}>
              <GameControllerIcon size={20} weight="fill" aria-hidden="true" />
              {setup.specials.length === CLASH_SPECIALS_PER_FIGHTER ? 'Fight' : 'Pick a second special'}
            </button>
          </Rise>
        ) : (
          <section ref={arenaRef} tabIndex={-1} className={styles.arena} aria-label={`You against ${opponent.name}`}>
            {phase === 'fight' && (
              <div className={styles.arena__toolbar}>
                <strong>{paused ? 'Match paused' : 'Practice match'}</strong>
                <span>{setup.specials.map((id, index) => `${index ? 'E' : 'Q'} · ${CLASH_SPECIALS[id].name}`).join('　')}</span>
                <button type="button" aria-keyshortcuts="P" onClick={() => {
                  if (game.match.phase === 'over') return
                  game.releaseAll()
                  setPaused(!paused)
                  arenaRef.current?.focus({ preventScroll: true })
                }}>{paused ? 'Resume' : 'Pause'} (P)</button>
              </div>
            )}
            <div className={styles.arena__stage}>
              {looks && game ? <ClashCanvas key={bout} looks={looks} source={game} audio={audio} paused={paused || phase === 'result'} label={`You against ${opponent.name}`} /> : null}
              <button type="button" className={styles.sound} onClick={toggleSound} aria-label={muted ? 'Turn sound on' : 'Mute'} aria-pressed={!muted}>
                {muted ? <SpeakerSlashIcon size={18} weight="bold" aria-hidden="true" /> : <SpeakerHighIcon size={18} weight="bold" aria-hidden="true" />}
              </button>
            </div>
            {phase === 'result' && result ? (
              <Rise className={styles.result} role="status">
                <TrophyIcon size={34} weight="fill" aria-hidden="true" className={clsx(styles.result__icon, !won && styles['result__icon--lost'])} />
                <strong className={styles.result__title}>{result.winner ? (won ? 'You win' : `${opponent.name} wins`) : 'Draw'}</strong>
                <span className={styles.result__score}>
                  {result.wins.home} – {result.wins.away}
                </span>
                <dl className={styles.result__stats}>
                  <div><dt>Damage dealt</dt><dd>{result.stats.damage}</dd></div>
                  <div><dt>Blocks</dt><dd>{result.stats.blocks}</dd></div>
                  <div><dt>Best combo</dt><dd>{result.stats.bestCombo}</dd></div>
                </dl>
                <div className={styles.result__actions}>
                  <button type="button" className={styles.fight} onClick={start}>
                    <ArrowCounterClockwiseIcon size={18} weight="bold" aria-hidden="true" />
                    Rematch
                  </button>
                  <button type="button" className={styles.ghost} onClick={() => setPhase('setup')}>
                    Change style
                  </button>
                  <Link href="/games/clash" className={styles.ghost}>
                    Other fighters
                  </Link>
                </div>
              </Rise>
            ) : null}
            <ControlPad game={game && !paused && phase === 'fight' ? game : null} specials={setup.specials} />
          </section>
        )}
      </div>
    </>
  )
}
