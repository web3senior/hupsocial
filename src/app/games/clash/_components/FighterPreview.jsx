'use client'

import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { ArrowsClockwiseIcon } from '@phosphor-icons/react'
import { CLASH_SPECIALS, CLASH_STYLES, CLASH_STYLE_IDS, CLASH_TAPE_STEP, clashSparringPartner } from '@/config/clash'
import { playRound } from '@/lib/clash/engine'
import { createTapePlayer } from '@/lib/clash/tape'
import { fighterLook } from '@/lib/clash/render'
import ClashCanvas from './ClashCanvas'
import styles from './FighterPreview.module.scss'

const LOOP_PAUSE_MS = 2600
const BUILD_SETTLE_MS = 500

// Each bar runs from the lowest to the highest value any style has, so the bars compare styles
const STAT_KEYS = [
  { key: 'hp', label: 'Health' },
  { key: 'walk', label: 'Speed' },
  { key: 'power', label: 'Power' },
  { key: 'reach', label: 'Reach' },
  { key: 'grab', label: 'Throws' },
]
const RANGES = Object.fromEntries(
  STAT_KEYS.map(({ key }) => {
    const values = CLASH_STYLE_IDS.map((id) => CLASH_STYLES[id][key] ?? 0)
    return [key, [Math.min(...values), Math.max(...values)]]
  }),
)
const barOf = (key, value) => {
  const [low, high] = RANGES[key]
  return high === low ? 0.6 : 0.2 + (0.8 * ((value ?? 0) - low)) / (high - low)
}

/**
 * A round source that never ends: plays one round of the build against the dummy, holds on the
 * result, then fights another with a fresh seed. `onRound` hears each finished round.
 */
const createLoop = (build, rival, onRound) => {
  const tape = createTapePlayer()
  let doneAt = null
  let fresh = true
  let last = null

  const next = () => {
    last = playRound({
      home: { style: build.style, specials: build.specials, plan: build.plan },
      away: { style: rival.style, specials: rival.specials, plan: rival.plan },
      seed: Math.floor(Math.random() * 1_000_000),
      tapeStep: CLASH_TAPE_STEP,
    })
    tape.restart()
    tape.setTape(last.frames, last.events)
    doneAt = null
    fresh = true
  }
  next()

  return {
    frame(now, view) {
      if (fresh && view) {
        view.reset()
        view.setHud({ round: 1, wins: { home: 0, away: 0 }, label: '' })
        view.banner('FIGHT!', { dur: 700, size: 120 })
        fresh = false
      }
      const shown = tape.frame(now, view)
      if (tape.done && doneAt === null) {
        doneAt = now
        onRound?.(last)
      }
      if (doneAt !== null && now - doneAt > LOOP_PAUSE_MS) next()
      return shown
    },
    restart: next,
  }
}

/**
 * The builder's live preview: the fighter as it is set up right now (style, specials, outfit and
 * plan) sparring a dummy on a loop, with the style's numbers and the last round's result. Every
 * round is fought in the browser; nothing is charged or ranked.
 */
export default function FighterPreview({ name, traits, style, specials, outfit, plan, planIsDraft }) {
  const [rivalStyle, setRivalStyle] = useState(() => CLASH_STYLE_IDS.find((id) => id !== style) ?? 'brawler')
  const [result, setResult] = useState(null)
  // The plan settles before the round restarts, so typing doesn't restart it on every key
  const [settledPlan, setSettledPlan] = useState(plan)
  useEffect(() => {
    const timer = setTimeout(() => setSettledPlan(plan), BUILD_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [plan])

  const rival = useMemo(() => clashSparringPartner(rivalStyle), [rivalStyle])
  const specialsKey = specials.join(',')
  const outfitKey = JSON.stringify(outfit)
  const planKey = settledPlan.join('\n')
  const looks = useMemo(
    () => ({ home: fighterLook({ name, style, specials: specialsKey.split(','), traits, outfit: JSON.parse(outfitKey) }), away: fighterLook(rival) }),
    [name, style, specialsKey, traits, outfitKey, rival],
  )
  const source = useMemo(() => createLoop({ style, specials: specialsKey.split(','), plan: planKey.split('\n') }, rival, setResult), [style, specialsKey, planKey, rival])

  const stats = CLASH_STYLES[style]
  const hits = result ? Object.values(result.stats.home.landed).reduce((sum, count) => sum + count, 0) : 0

  return (
    <section className={styles.preview} aria-labelledby="fighter-preview">
      <div className={styles.preview__head}>
        <h2 id="fighter-preview" className={styles.preview__title}>
          Preview
        </h2>
        <span className={styles.preview__controls}>
          <select className={styles.select} value={rivalStyle} onChange={(event) => setRivalStyle(event.target.value)} aria-label="Sparring partner">
            {CLASH_STYLE_IDS.map((id) => (
              <option key={id} value={id}>
                vs {clashSparringPartner(id).name}
              </option>
            ))}
          </select>
          <button type="button" className={styles.icon} onClick={() => source.restart()} aria-label="Fight a new round">
            <ArrowsClockwiseIcon size={16} weight="bold" aria-hidden="true" />
          </button>
        </span>
      </div>

      <ClashCanvas looks={looks} source={source} className={styles.preview__canvas} label={`${name} sparring a ${rival.name}`} />

      <p className={styles.preview__result} aria-live="polite">
        {result
          ? `${result.winner === 'home' ? `${name} wins` : result.winner === 'away' ? `${rival.name} wins` : 'Draw'} · ${hits} hits landed · ${result.stats.away.damage} damage taken`
          : 'Sparring…'}
        {planIsDraft ? <span className={styles.preview__warn}> · showing your last valid plan</span> : null}
      </p>

      <div className={styles.card}>
        <div className={styles.card__who}>
          <strong>{name}</strong>
          <span>{stats.name}</span>
        </div>
        <ul className={styles.stats}>
          {STAT_KEYS.map(({ key, label }) => (
            <li key={key} className={styles.stats__row}>
              <span className={styles.stats__label}>{label}</span>
              <span className={styles.stats__bar}>
                <span style={{ '--fill': barOf(key, stats[key]) }} />
              </span>
            </li>
          ))}
        </ul>
        <ul className={styles.specials}>
          {specials.map((id, index) => (
            <li key={id} className={clsx(styles.specials__item)}>
              <kbd>{index === 0 ? 'Q' : 'E'}</kbd>
              <span>
                <strong>{CLASH_SPECIALS[id]?.name}</strong>
                {CLASH_SPECIALS[id]?.blurb}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
