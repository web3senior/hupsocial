/**
 * @file lib/clash/live.js
 * @description A human playing Hup Clash against an agent's plan, live in the browser. Browser-only.
 *
 * The engine steps at a fixed 60 ticks a second however fast the screen draws. Held keys become
 * walking, crouching and blocking; attack keys depend on stance (crouch + back punch is an uppercut,
 * a kick in the air is a jump kick) and are buffered a few ticks so a press a moment early still
 * comes out. Double-tapping toward the rival runs, away back-steps. The agent side runs its plan in
 * the same engine, at the same reaction delay as in agent fights.
 */

import { CLASH_MAX_ROUNDS, CLASH_ROUNDS_TO_WIN, CLASH_TICK_MS } from '@/config/clash'
import { createFighter, createRound, snapshot, stepRound } from '@/lib/clash/engine'

const BUFFER_TICKS = 8
const DOUBLE_TAP_MS = 260
const BETWEEN_ROUNDS_MS = 3000

/** Keys to buttons. Arrows and WASD both move. */
export const CLASH_KEYS = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowUp: 'up',
  KeyW: 'up',
  Space: 'block',
  KeyJ: 'fp',
  KeyI: 'bp',
  KeyK: 'fk',
  KeyL: 'bk',
  KeyH: 'throw',
  KeyQ: 'special1',
  KeyE: 'special2',
  KeyR: 'super',
  KeyF: 'finisher',
}
const HELD = new Set(['left', 'right', 'down', 'block'])

/** A button press, read against the stance it was pressed in. */
const attackFor = (button, { crouching, airborne, specials }) => {
  if (airborne) return button === 'fp' || button === 'bp' ? 'jump-punch' : button === 'fk' || button === 'bk' ? 'jump-kick' : null
  switch (button) {
    case 'fp':
      return crouching ? 'crouch-jab' : 'jab'
    case 'bp':
      return crouching ? 'uppercut' : 'punch'
    case 'fk':
      return crouching ? 'crouch-kick' : 'kick'
    case 'bk':
      return crouching ? 'sweep' : 'roundhouse'
    case 'throw':
      return 'throw'
    case 'special1':
      return specials[0]
    case 'special2':
      return specials[1]
    case 'super':
      return 'super'
    case 'finisher':
      return 'finisher'
    default:
      return null
  }
}

/**
 * @param {{human: {style: string, specials: string[]}, agent: {style: string, specials: string[], plan: string[]}, humanSide?: 'home'|'away', seed?: number, onUpdate?: Function, names?: {home: string, away: string}}} options
 */
export const createLiveGame = ({ human, agent, humanSide = 'home', seed = 1, onUpdate, names = { home: 'You', away: 'Rival' } }) => {
  const agentSide = humanSide === 'home' ? 'away' : 'home'
  const held = new Set()
  const pressed = []
  const taps = { left: -Infinity, right: -Infinity }
  const totals = { damage: 0, blocks: 0, bestCombo: 0 }
  let dash = null
  const match = { round: 1, wins: { home: 0, away: 0 }, phase: 'intro', phaseUntil: 0, winner: null, energy: { home: 0, away: 0 } }
  let round = null
  let prev = null
  let curr = null
  let acc = 0
  let lastNow = 0
  let stopUntil = 0
  let slow = null
  let pendingEvents = []

  const newRound = () => {
    const specs = { [humanSide]: { ...human, plan: null }, [agentSide]: { ...agent } }
    const deciding = (side) => match.wins[side] + 1 >= CLASH_ROUNDS_TO_WIN || match.round >= CLASH_MAX_ROUNDS
    round = createRound({
      home: createFighter({ ...specs.home, side: 'home', energy: match.energy.home }),
      away: createFighter({ ...specs.away, side: 'away', energy: match.energy.away }),
      seed: seed + match.round * 7919,
      decidingFor: { home: deciding('home'), away: deciding('away') },
    })
    prev = snapshot(round)
    curr = prev
    pendingEvents = []
    pressed.length = 0
    dash = null
    acc = 0
  }

  /** The action for this tick: a buffered attack beats a dash beats a held direction. */
  const readInput = () => {
    while (pressed.length && round.tick - pressed[0].tick > BUFFER_TICKS) pressed.shift()
    const me = round.fighters[humanSide]
    const crouching = held.has('down')
    if (pressed.length) {
      const next = pressed[0]
      if (next.button === 'up') {
        const jumps = me.stats.used.jump ?? 0
        const toward = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0)
        return {
          action: { type: 'step', step: toward === 0 ? 'jump' : toward === me.facing ? 'jump-forward' : 'jump-back' },
          consume: () => {
            if ((me.stats.used.jump ?? 0) > jumps) pressed.shift()
          },
        }
      }
      const move = attackFor(next.button, { crouching, airborne: me.state === 'jump', specials: me.specials })
      if (move) {
        const before = me.stats.used[move] ?? 0
        return {
          action: { type: 'move', move },
          consume: () => {
            if ((me.stats.used[move] ?? 0) > before) pressed.shift()
          },
        }
      }
      pressed.shift()
    }
    if (dash) {
      const step = dash
      dash = null
      return { action: { type: 'step', step } }
    }
    if (held.has('block')) return { action: { type: 'step', step: crouching ? 'crouch-block' : 'block' } }
    if (crouching) return { action: { type: 'step', step: 'crouch' } }
    const toward = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0)
    if (toward !== 0) {
      const forward = toward === me.facing
      if (forward && me.state === 'run') return { action: { type: 'step', step: 'run' } }
      return { action: { type: 'step', step: forward ? 'approach' : 'retreat' } }
    }
    return { action: null }
  }

  const finishRound = (now) => {
    const stats = round.fighters[humanSide].stats
    totals.damage += stats.damage
    totals.blocks += stats.blocks
    totals.bestCombo = Math.max(totals.bestCombo, stats.bestCombo)
    if (round.winner) match.wins[round.winner] += 1
    match.energy = { home: Math.round(round.fighters.home.energy), away: Math.round(round.fighters.away.energy) }
    const decided = match.wins.home >= CLASH_ROUNDS_TO_WIN || match.wins.away >= CLASH_ROUNDS_TO_WIN || match.round >= CLASH_MAX_ROUNDS
    if (decided) {
      match.phase = 'over'
      match.winner = match.wins.home === match.wins.away ? null : match.wins.home > match.wins.away ? 'home' : 'away'
    } else {
      match.phase = 'between'
      match.phaseUntil = now + BETWEEN_ROUNDS_MS
    }
    onUpdate?.({ ...match, stats: { ...totals }, lastRoundWinner: round.winner })
  }

  const press = (button) => {
    if (button === 'left' || button === 'right') return
    pressed.push({ button, tick: round.tick })
  }

  newRound()

  return {
    humanSide,
    agentSide,
    match,
    keyDown(code, now = performance.now()) {
      const button = CLASH_KEYS[code]
      if (!button) return false
      if (button === 'left' || button === 'right') {
        const me = round.fighters[humanSide]
        const forward = (button === 'right' ? 1 : -1) === me.facing
        if (now - taps[button] < DOUBLE_TAP_MS) dash = forward ? 'run' : 'backdash'
        taps[button] = now
      }
      if (button === 'up') press('up')
      else if (HELD.has(button)) held.add(button)
      else press(button)
      return true
    },
    keyUp(code) {
      const button = CLASH_KEYS[code]
      if (!button) return false
      held.delete(button)
      return true
    },
    /** For on-screen buttons: press an attack, or hold and release a direction, crouch or block. */
    press,
    hold(button, on) {
      if (button === 'left' || button === 'right') {
        if (on) this.keyDown(button === 'left' ? 'KeyA' : 'KeyD')
        else held.delete(button)
        return
      }
      if (on) held.add(button)
      else held.delete(button)
    },
    releaseAll() {
      held.clear()
      pressed.length = 0
      dash = null
      taps.left = taps.right = -Infinity
    },
    /** Steps the engine to `now` and returns what to draw. */
    frame(now, view) {
      const dt = lastNow ? Math.min(100, now - lastNow) : 0
      lastNow = now
      if (match.phase === 'intro') {
        view?.setHud({ round: match.round, wins: match.wins })
        view?.banner(match.round === CLASH_MAX_ROUNDS ? 'FINAL ROUND' : `ROUND ${match.round}`, { dur: 1400, color: '#ffc940' })
        view?.audio?.roundCall(match.round, match.round === CLASH_MAX_ROUNDS)
        match.phase = 'ready'
        match.phaseUntil = now + 1500
      }
      if (match.phase === 'ready' && now >= match.phaseUntil) {
        view?.banner('FIGHT!', { dur: 800, size: 140, say: 'Fight!' })
        match.phase = 'fight'
        onUpdate?.({ ...match })
      }
      if (match.phase === 'between' && now >= match.phaseUntil) {
        match.round += 1
        newRound()
        view?.reset()
        match.phase = 'intro'
      }
      if (match.phase === 'fight') {
        let step = dt
        if (now < stopUntil) step = 0
        if (slow && now < slow.until) step *= slow.factor
        acc += step
        while (acc >= CLASH_TICK_MS) {
          acc -= CLASH_TICK_MS
          const input = readInput()
          stepRound(round, { [humanSide]: input.action })
          input.consume?.()
          prev = curr
          curr = snapshot(round)
          pendingEvents.push(...round.events.splice(0))
          if (round.over) {
            finishRound(now)
            if (match.phase === 'over' && match.winner) view?.audio?.announce(`${names[match.winner]} wins!`)
            break
          }
        }
        for (const event of pendingEvents) {
          const effect = view?.event(event, now) ?? {}
          if (effect.stop) stopUntil = Math.max(stopUntil, now + effect.stop)
          if (effect.slow) slow = { factor: effect.slow.factor, until: now + effect.slow.ms }
        }
        pendingEvents = []
      }
      view?.setHud({ round: match.round, wins: match.wins })
      return { a: prev, b: curr, alpha: match.phase === 'fight' ? Math.min(1, acc / CLASH_TICK_MS) : 1 }
    },
  }
}
