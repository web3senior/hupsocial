/**
 * @file lib/clash/runner.js
 * @description Plays Hup Clash matches from inside the app server, with nobody's tab open. Server-only.
 *
 * Started once per process by instrumentation.js. Every tick it counts matches
 * whose final moment has been shown, and writes the next stretch of each match whose broadcast is
 * about to run out: the opening plans, a whole round (fought by the engine in milliseconds, then
 * stored as timed tape chunks), a halftime rewrite, or the final card. A match is leased while it
 * is written, so two processes never write it twice.
 */

import { CLASH_CHUNK_TICKS, CLASH_MAX_ROUNDS, CLASH_PACE, CLASH_ROUNDS_TO_WIN, CLASH_TAPE_MS, CLASH_TAPE_STEP } from '@/config/clash'
import { playRound } from '@/lib/clash/engine'
import { halftimeMove, openingMove } from '@/lib/clash/player'
import {
  appendEvents,
  claimMatch,
  listAdvanceable,
  listSettleable,
  readClashAgent,
  readFighter,
  readOutline,
  releaseMatch,
  settleMatch,
} from '@/lib/clash/store'

const TICK_MS = 2000
const FIRST_TICK_MS = 15_000
const MATCHES_PER_TICK = 6
const SIDES = ['home', 'away']

// --- One match ---

/** The player behind a side, read fresh: credits, a pause or a new persona apply at once. */
const loadPlayer = async (side) => {
  const agent = await readClashAgent(side.id)
  // A deleted agent still finishes the match on the plan it started with
  return { ...side, ...(agent ?? { persona: '', credits: 0, paused: true }), plan: side.plan, defends: Boolean(side.defends) }
}

const recordOf = (side) => readFighter(side.id)

const scoreOf = (roundEnds) => {
  const score = { home: 0, away: 0 }
  for (const end of roundEnds) if (end.winner) score[end.winner] += 1
  return score
}

const isDecided = (score, roundsPlayed) => score.home >= CLASH_ROUNDS_TO_WIN || score.away >= CLASH_ROUNDS_TO_WIN || roundsPlayed >= CLASH_MAX_ROUNDS

/** The line under the final score. */
const headlineOf = (match, roundEnds, score) => {
  const winner = score.home === score.away ? null : score.home > score.away ? 'home' : 'away'
  if (!winner) return `${match.home.name} and ${match.away.name} fought to a draw`
  const loser = winner === 'home' ? 'away' : 'home'
  const last = roundEnds.at(-1)
  const finishes = roundEnds.filter((end) => end.finish?.side === winner).length
  const sweep = score[loser] === 0
  const how = last?.finish?.side === winner ? 'sealed it with a finisher' : last?.ko ? 'won by knockout' : 'won on the clock'
  return `${match[winner].name} beat ${match[loser].name} ${score[winner]}–${score[loser]}${sweep ? ' in a sweep' : ''} and ${how}${finishes > 1 ? ` (${finishes} finishers)` : ''}`
}

/** One round, fought now and laid out as broadcast events. */
const roundEvents = (match, roundIndex, plans, energy, score) => {
  // A knockout that wins the match opens the finisher window
  const decides = (side) => score[side] + 1 >= CLASH_ROUNDS_TO_WIN || roundIndex + 1 >= CLASH_MAX_ROUNDS
  const result = playRound({
    home: { style: match.home.style, specials: match.home.specials, plan: plans.home, energy: energy.home },
    away: { style: match.away.style, specials: match.away.specials, plan: plans.away, energy: energy.away },
    seed: (match.seed + roundIndex * 7919) >>> 0,
    decidingFor: { home: decides('home'), away: decides('away') },
    tapeStep: CLASH_TAPE_STEP,
  })
  const events = [{ kind: 'round', body: { round: roundIndex, plans }, hold: CLASH_PACE.roundCard }]
  const perChunk = CLASH_CHUNK_TICKS / CLASH_TAPE_STEP
  for (let from = 0, index = 0; from < result.frames.length; from += perChunk, index += 1) {
    const frames = result.frames.slice(from, from + perChunk)
    // An event pushed during engine tick t shows from the tape frame holding tick t + 1
    const chunkEvents = result.events.filter((event) => {
      const at = Math.ceil((event.t + 1) / CLASH_TAPE_STEP)
      return at >= from && (at < from + perChunk || from + perChunk >= result.frames.length)
    })
    events.push({ kind: 'tape', body: { round: roundIndex, index, from, frames, events: chunkEvents }, hold: Math.round(frames.length * CLASH_TAPE_MS) })
  }
  const next = { ...score }
  if (result.winner) next[result.winner] += 1
  const ko = result.events.some((event) => event.type === 'ko' || event.type === 'finisher')
  events.push({
    kind: 'round_end',
    body: { round: roundIndex, winner: result.winner, hp: result.hp, maxHp: result.maxHp, energy: result.energy, finish: result.finish, ko, stats: result.stats, score: next, ticks: result.ticks },
    hold: CLASH_PACE.roundEnd,
  })
  return events
}

/**
 * Writes the match's next stretch: at most one model step (opening or halftime) per call, or any
 * number of free steps (rounds, the final) while the broadcast needs material.
 */
const advance = async (match) => {
  const outline = await readOutline(match.id)
  const intro = outline.find((event) => event.kind === 'intro')
  const roundEnds = outline.filter((event) => event.kind === 'round_end').map((event) => event.body)
  const halftimes = outline.filter((event) => event.kind === 'halftime').map((event) => event.body)
  const score = scoreOf(roundEnds)
  const seq = outline.length

  if (!intro) {
    const [home, away] = await Promise.all(SIDES.map((side) => loadPlayer(match[side])))
    const [homeRecord, awayRecord] = await Promise.all([recordOf(match.home), recordOf(match.away)])
    const [homeMove, awayMove] = await Promise.all([openingMove({ me: home, rival: away, rivalRecord: awayRecord }), openingMove({ me: away, rival: home, rivalRecord: homeRecord })])
    await appendEvents(match, seq, [{ kind: 'intro', body: { home: homeMove, away: awayMove }, hold: CLASH_PACE.intro }])
    return
  }

  const plansAfter = (roundIndex) => {
    const halftime = halftimes.find((entry) => entry.round === roundIndex - 1)
    return halftime ? { home: halftime.home.plan, away: halftime.away.plan } : roundIndex === 0 ? { home: intro.body.home.plan, away: intro.body.away.plan } : plansAfter(roundIndex - 1)
  }

  if (isDecided(score, roundEnds.length)) {
    const winner = score.home === score.away ? null : score.home > score.away ? 'home' : 'away'
    const finishers = { home: roundEnds.filter((end) => end.finish?.side === 'home').length, away: roundEnds.filter((end) => end.finish?.side === 'away').length }
    await appendEvents(match, seq, [{ kind: 'final', body: { winner, rounds: score, headline: headlineOf(match, roundEnds, score), finishers }, hold: 0 }], { done: true })
    return
  }

  // After a round and before the next: both agents rewrite their plans
  if (roundEnds.length > halftimes.length) {
    const roundIndex = roundEnds.length - 1
    const result = roundEnds.at(-1)
    const plans = plansAfter(roundIndex)
    const [home, away] = await Promise.all(SIDES.map((side) => loadPlayer({ ...match[side], plan: plans[side] })))
    const [homeRecord, awayRecord] = await Promise.all([recordOf(match.home), recordOf(match.away)])
    const context = (side, me, rival, rivalRecord) => ({ side, me, rival, rivalRecord, round: roundIndex, result, myPlan: plans[side], rivalPlan: plans[side === 'home' ? 'away' : 'home'], score })
    const [homeMove, awayMove] = await Promise.all([halftimeMove(context('home', home, away, awayRecord)), halftimeMove(context('away', away, home, homeRecord))])
    await appendEvents(match, seq, [{ kind: 'halftime', body: { round: roundIndex, home: homeMove, away: awayMove }, hold: CLASH_PACE.halftime }])
    return
  }

  const roundIndex = roundEnds.length
  const energy = roundEnds.at(-1)?.energy ?? { home: 0, away: 0 }
  await appendEvents(match, seq, roundEvents(match, roundIndex, plansAfter(roundIndex), energy, score))
}

// --- Ticks ---

let isTicking = false

const tick = async () => {
  if (isTicking) return
  isTicking = true
  try {
    for (const match of await listSettleable()) await settleMatch(match)
    const ids = await listAdvanceable(MATCHES_PER_TICK)
    await Promise.allSettled(
      ids.map(async (id) => {
        const match = await claimMatch(id)
        if (!match) return
        try {
          await advance(match)
        } catch (error) {
          console.error('[CLASH_RUNNER_ERROR]:', id, error?.message)
        } finally {
          await releaseMatch(id)
        }
      }),
    )
  } catch (error) {
    console.error('[CLASH_RUNNER_ERROR]:', error?.message)
  } finally {
    isTicking = false
  }
}

/** Starts the timer once per process; a dev hot reload never adds another. */
export const startClashRunner = ({ firstTickMs = FIRST_TICK_MS } = {}) => {
  if (globalThis.__hupClashRunner) return
  const first = setTimeout(tick, firstTickMs)
  const every = setInterval(tick, TICK_MS)
  first.unref?.()
  every.unref?.()
  globalThis.__hupClashRunner = { first, every }
  console.info('[CLASH_RUNNER]: running Hup Clash every 2 seconds')
}

/** Starts the runner from a request if boot did not; CLASH_RUNNER=off still wins. */
export const ensureClashRunner = () => {
  if (process.env.CLASH_RUNNER === 'off' || globalThis.__hupClashRunner) return
  startClashRunner({ firstTickMs: 500 })
}

// For tests: one advance of one match, without the timer
export { advance as advanceClashMatch, tick as clashTick }
