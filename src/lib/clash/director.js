/**
 * @file lib/clash/director.js
 * @description Runs a Hup Clash broadcast on the viewer's screen: which part of the fight is on
 * (intro, a round, halftime, the final), what the canvas draws, and when to move on. Browser-only.
 *
 * The server's events become segments. Live, the director starts at the segment the server is on and
 * keeps pace with the server clock (playing a little fast to catch up after hit-stops and slow
 * motion). As a replay, it walks every segment from the start at broadcast pace, or faster.
 */

import { CLASH_MAX_ROUNDS, CLASH_PACE, CLASH_TAPE_MS } from '@/config/clash'
import { createFighter, createRound, snapshot } from '@/lib/clash/engine'
import { createTapePlayer } from '@/lib/clash/tape'

const REPLAY_PACE = { intro: 4500, card: 2200, end: 3200, halftime: 8000 }

/** Folds the event list into broadcast segments. */
export const buildSegments = (events) => {
  const segments = []
  for (const event of events) {
    if (event.kind === 'intro') segments.push({ kind: 'intro', body: event.body, revealAt: event.revealAt })
    else if (event.kind === 'round') segments.push({ kind: 'round', round: event.body.round, plans: event.body.plans, frames: [], events: [], end: null, revealAt: event.revealAt, tapeAt: null, endAt: null })
    else if (event.kind === 'tape') {
      const segment = segments.findLast((entry) => entry.kind === 'round' && entry.round === event.body.round)
      if (!segment) continue
      segment.frames.push(...event.body.frames)
      segment.events.push(...event.body.events)
      segment.tapeAt ??= event.revealAt
    } else if (event.kind === 'round_end') {
      const segment = segments.findLast((entry) => entry.kind === 'round' && entry.round === event.body.round)
      if (segment) {
        segment.end = event.body
        segment.endAt = event.revealAt
      }
    } else if (event.kind === 'halftime') segments.push({ kind: 'halftime', round: event.body.round, body: event.body, revealAt: event.revealAt })
    else if (event.kind === 'final') segments.push({ kind: 'final', body: event.body, revealAt: event.revealAt })
  }
  return segments
}

/** Rounds won before a round starts, from the segments before it. */
const winsBefore = (segments, index) => {
  const wins = { home: 0, away: 0 }
  for (let i = 0; i < index; i++) {
    const winner = segments[i].kind === 'round' ? segments[i].end?.winner : null
    if (winner) wins[winner] += 1
  }
  return wins
}

/**
 * @param {{home: object, away: object}} sides The match sides (style, special) for the standing pose.
 * @param {(stage: {index: number, phase: string, segment: object|null}) => void} onStage
 */
export const createDirector = (sides, onStage) => {
  const tape = createTapePlayer()
  const standing = snapshot(
    createRound({
      home: createFighter({ side: 'home', style: sides.home.style, specials: sides.home.specials }),
      away: createFighter({ side: 'away', style: sides.away.style, specials: sides.away.specials }),
    }),
  )
  let segments = []
  let live = false
  let offset = 0
  let index = -1
  let phase = 'idle'
  let phaseAt = 0
  let speed = 1
  let lastFrame = { a: standing, b: standing, alpha: 0 }
  let pendingView = null
  let pendingVoice = null

  const emit = () => onStage?.({ index, phase, segment: segments[index] ?? null })

  const enter = (next, now, { seekLive = false } = {}) => {
    index = next
    const segment = segments[index]
    phaseAt = now
    if (!segment) {
      phase = 'idle'
      emit()
      return
    }
    if (segment.kind === 'round') {
      tape.restart()
      tape.setTape(segment.frames, segment.events)
      tape.setSpeed(speed)
      // Where the server says the playhead should be: wall clock, not the frame timestamp tape.frame gets
      tape.setSchedule(live && segment.tapeAt ? () => (Date.now() + offset - segment.tapeAt) / CLASH_TAPE_MS : null)
      phase = 'card'
      pendingView = { kind: 'round', segment, wins: winsBefore(segments, index) }
      if (seekLive && segment.tapeAt && Date.now() + offset > segment.tapeAt) {
        tape.seek(Math.floor((Date.now() + offset - segment.tapeAt) / CLASH_TAPE_MS))
        phase = 'fight'
        pendingView = { kind: 'resume', segment, wins: winsBefore(segments, index) }
      }
    } else phase = segment.kind
    // What gets said aloud as a part starts: taunts before the bell, reactions at halftime, the winner
    if (segment.kind === 'intro') pendingVoice = { lines: ['home', 'away'].map((side) => ({ side, text: segment.body[side].taunt })) }
    else if (segment.kind === 'halftime') pendingVoice = { lines: ['home', 'away'].map((side) => ({ side, text: segment.body[side].reaction })) }
    else if (segment.kind === 'final') pendingVoice = { winner: segment.body.winner }
    emit()
  }

  const holdOf = (key) => (live ? { intro: CLASH_PACE.intro - 800, card: CLASH_PACE.roundCard, end: CLASH_PACE.roundEnd, halftime: CLASH_PACE.halftime - 600 }[key] : REPLAY_PACE[key] / speed)

  return {
    /** New events from the server. The first sync of a live fight jumps to where the server is. */
    sync(nextSegments, { isLive, serverOffset }) {
      const first = index < 0
      segments = nextSegments
      live = isLive
      offset = serverOffset
      const segment = segments[index]
      if (segment?.kind === 'round') tape.setTape(segment.frames, segment.events)
      if (first && segments.length) {
        if (isLive) {
          const serverNow = Date.now() + offset
          let at = 0
          segments.forEach((entry, i) => {
            if (entry.revealAt <= serverNow) at = i
          })
          enter(at, performance.now(), { seekLive: true })
        } else enter(segments.length - 1, performance.now())
      }
    },
    replay() {
      live = false
      enter(0, performance.now())
    },
    skip() {
      if (index < segments.length - 1) enter(index + 1, performance.now())
    },
    setSpeed(next) {
      speed = next
      tape.setSpeed(next)
    },
    get speed() {
      return speed
    },
    /** The snapshot on screen now, for the plan panels. */
    current() {
      return lastFrame.b
    },
    /** Called by the canvas every screen frame. */
    frame(now, view) {
      const segment = segments[index]
      if (pendingView && view) {
        const { kind, segment: seg, wins } = pendingView
        view.reset()
        view.setHud({ round: seg.round + 1, wins, label: '' })
        if (kind === 'round') {
          const final = seg.round + 1 === CLASH_MAX_ROUNDS
          view.banner(final ? 'FINAL ROUND' : `ROUND ${seg.round + 1}`, { dur: 1600, color: '#ffc940' })
          view.audio?.roundCall(seg.round + 1, final)
        }
        pendingView = null
      }
      if (pendingVoice && view) {
        const voice = pendingVoice
        pendingVoice = null
        if (voice.winner) view.audio?.announce(`${sides[voice.winner].name} wins!`)
        for (const line of voice.lines ?? []) if (line.text) view.audio?.say(line.text, sides[line.side].voice ?? (line.side === 'home' ? { pitch: 0.85, rate: 1 } : { pitch: 1.25, rate: 1.05 }))
      }
      if (!segment) return lastFrame
      const elapsed = now - phaseAt
      const canAdvance = index < segments.length - 1

      if (segment.kind === 'intro' && elapsed > holdOf('intro') && canAdvance) enter(index + 1, now)
      else if (segment.kind === 'halftime' && elapsed > holdOf('halftime') && canAdvance) enter(index + 1, now)
      else if (segment.kind === 'round') {
        if (phase === 'card') {
          const ready = segment.frames.length > 0 && (!live || !segment.tapeAt || Date.now() + offset >= segment.tapeAt - 200)
          if (elapsed > holdOf('card') && ready) {
            phase = 'fight'
            phaseAt = now
            view?.banner('FIGHT!', { dur: 800, size: 140, say: 'Fight!' })
            emit()
          }
          lastFrame = { a: segment.frames[0] ?? standing, b: segment.frames[0] ?? standing, alpha: 0 }
          return lastFrame
        }
        if (phase === 'fight') {
          const next = tape.frame(now, view)
          if (next) lastFrame = next
          if (tape.done && segment.end) {
            phase = 'end'
            phaseAt = now
            emit()
          }
          return lastFrame
        }
        if (phase === 'end' && elapsed > holdOf('end') && canAdvance) enter(index + 1, now)
      }
      return lastFrame
    },
  }
}
