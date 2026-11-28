/**
 * @file lib/clash/engine.js
 * @description Hup Clash's fight engine: one round, tick by tick at 60 a second, the same way
 * everywhere. Isomorphic.
 *
 * The server runs whole agent rounds with it in milliseconds and broadcasts the result; the browser
 * runs it live when a human plays against an agent's plan. Given the same fighters, plans, inputs and
 * seed it always produces the same fight, so a round can be replayed, and later checked, from its
 * inputs alone. It uses no clock, no Math.random and no trigonometry.
 *
 * Moves hit high, mid, low or overhead: highs whiff over a crouching rival, lows must be blocked
 * crouching, jump-ins must be blocked standing. Uppercuts launch into juggles. When a knockout
 * decides the match the loser is left dazed, and a finisher in that window shatters them.
 */

import {
  CLASH_AIR_STRIKES,
  CLASH_DECIDE_EVERY,
  CLASH_DISTANCE,
  CLASH_ENERGY,
  CLASH_FINISH_TICKS,
  CLASH_GRAVITY,
  CLASH_GROUND_STRIKES,
  CLASH_JUGGLE_MAX,
  CLASH_JUMP,
  CLASH_KO_TICKS,
  CLASH_MOVES,
  CLASH_REACTION_TICKS,
  CLASH_ROUND_TICKS,
  CLASH_SPECIAL_COOLDOWN,
  CLASH_SPECIALS,
  CLASH_STAGE,
  CLASH_STYLES,
  CLASH_TICK_HZ,
  normalizeSpecials,
} from '@/config/clash'
import { parsePlan, pickRule } from '@/lib/clash/plan'

// --- Codes (snapshots are arrays of numbers) ---

export const STATE_CODES = ['idle', 'walk', 'run', 'crouch', 'block', 'crouch-block', 'jump', 'backdash', 'move', 'hitstun', 'blockstun', 'juggle', 'down', 'getup', 'dazed', 'shattered', 'ko', 'victory']
export const MOVE_CODES = ['', ...Object.keys(CLASH_MOVES), ...Object.keys(CLASH_SPECIALS), 'throw-hold']
const STATE_INDEX = Object.fromEntries(STATE_CODES.map((code, index) => [code, index]))
const MOVE_INDEX = Object.fromEntries(MOVE_CODES.map((code, index) => [code, index]))

/** Snapshot slots per fighter. `flags`: 1 crouching, 2 vanished, 4 walking backwards. */
export const SNAP = { x: 0, y: 1, state: 2, move: 3, frame: 4, hp: 5, energy: 6, facing: 7, rule: 8, flags: 9, airFrame: 10 }

const SIDES = ['home', 'away']
const BODY = 26
const DOWN_TICKS = 40
const GETUP_TICKS = 22
const BACKDASH_TICKS = 18
const MEMORY_TICKS = 180
const FINISHED_TICKS = 170
const ACTIONABLE = new Set(['idle', 'walk', 'run', 'crouch', 'block', 'crouch-block'])
const SPECIAL_IDS = new Set(Object.keys(CLASH_SPECIALS))

// --- Random ---

/** mulberry32: small, fast and identical in every JavaScript runtime. */
export const seededRandom = (seed) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// --- Setup ---

const emptyStats = () => ({ used: {}, landed: {}, damage: 0, blocks: 0, thrown: 0, whiffs: 0, bestCombo: 0 })

/**
 * A fighter for one round.
 * @param {{side: 'home'|'away', style: string, specials: string[], plan?: string[]|null, energy?: number}} spec
 *   A fighter without a plan is driven by input (a human).
 */
export const createFighter = ({ side, style, specials, special, plan = null, energy = 0 }) => {
  const st = CLASH_STYLES[style] ?? CLASH_STYLES.striker
  return {
    side,
    style: CLASH_STYLES[style] ? style : 'striker',
    specials: normalizeSpecials(specials ?? special),
    st,
    rules: plan ? parsePlan(plan).rules : null,
    x: side === 'home' ? CLASH_STAGE.width / 2 - CLASH_STAGE.start : CLASH_STAGE.width / 2 + CLASH_STAGE.start,
    y: 0,
    vx: 0,
    vy: 0,
    slide: 0,
    facing: side === 'home' ? 1 : -1,
    hp: st.hp,
    maxHp: st.hp,
    energy: Math.min(CLASH_ENERGY.max, energy),
    state: 'idle',
    move: null,
    frame: 0,
    stun: 0,
    low: false,
    walkDir: 1,
    air: null,
    jumpQueue: null,
    hitDone: false,
    landed: false,
    queue: [],
    holding: null,
    nextDecide: 0,
    rule: -1,
    chain: 0,
    juggles: 0,
    cooldown: 0,
    finishOnLand: false,
    log: [],
    blockLog: [],
    stats: emptyStats(),
  }
}

/**
 * A round ready to step. `seed` drives every chance roll. `decidingFor` says, per side, whether a
 * knockout by that side wins the match (and so opens the finisher window).
 */
export const createRound = ({ home, away, seed = 1, decidingFor = { home: false, away: false } }) => ({
  tick: 0,
  timeLeft: CLASH_ROUND_TICKS,
  fighters: { home, away },
  projectiles: [],
  rand: seededRandom(seed),
  history: [],
  events: [],
  decidingFor,
  koTick: null,
  endTick: null,
  over: false,
  winner: null,
  finish: null,
})

// --- Reading a fighter ---

const dataOf = (f, name) => CLASH_MOVES[name] ?? CLASH_SPECIALS[name] ?? null
const scaleOf = (f) => f.st.scale
const gapBetween = (a, b) => Math.abs(b.x - a.x) - BODY * scaleOf(b)
const totalOf = (data) => data.startup + (data.active ?? 0) + (data.recovery ?? 0)
const isCrouching = (f) => f.state === 'crouch' || f.state === 'crouch-block' || (f.state === 'move' && Boolean(dataOf(f, f.move)?.crouch)) || ((f.state === 'hitstun' || f.state === 'blockstun') && f.low)
const isAirborne = (f) => f.y > 30

/** The words a rival's plan can read off this fighter ("rival crouching", "rival blocking low"…). */
export const publicTags = (f) => {
  const tags = []
  if (f.state === 'move') {
    const data = dataOf(f, f.move)
    if (f.move === 'counter' && f.frame < data.startup + data.active) tags.push('blocking', 'blocking high')
    else if (f.move === 'throw-hold' || !data) tags.push('attacking')
    else tags.push(f.frame < data.startup + (data.active ?? 0) ? 'attacking' : 'recovering')
  } else if (f.state === 'jump') {
    tags.push('jumping')
    if (f.air) tags.push('attacking')
  } else if (f.state === 'block') tags.push('blocking', 'blocking high')
  else if (f.state === 'crouch-block') tags.push('blocking', 'blocking low')
  else if (f.state === 'blockstun') tags.push('blocking', 'stunned', f.low ? 'blocking low' : 'blocking high')
  else if (f.state === 'hitstun') tags.push('stunned')
  else if (f.state === 'juggle') tags.push('juggled')
  else if (f.state === 'down' || f.state === 'getup' || f.state === 'ko' || f.state === 'shattered') tags.push('down')
  else if (f.state === 'dazed') tags.push('dazed')
  else if (f.state === 'run') tags.push('running')
  else tags.push('idle')
  if (isCrouching(f)) tags.push('crouching')
  return tags
}

const isInvulnerable = (f) =>
  f.state === 'getup' ||
  f.state === 'down' ||
  f.state === 'ko' ||
  f.state === 'shattered' ||
  (f.state === 'juggle' && f.juggles >= CLASH_JUGGLE_MAX) ||
  (f.state === 'backdash' && f.frame >= 2 && f.frame <= (f.st.backdash ? 11 : 8)) ||
  (f.state === 'move' && f.move === 'rising' && f.frame < CLASH_SPECIALS.rising.invulnerable) ||
  (f.state === 'move' && f.move === 'teleport' && f.frame >= 4 && f.frame < CLASH_SPECIALS.teleport.startup)

const memory = (f) => ({ x: f.x, y: f.y, tags: publicTags(f), hp: f.hp, maxHp: f.maxHp })

/** What a plan fighter knows this tick: itself now, its rival as it was a reaction ago. */
const viewFor = (round, me, rival) => {
  const lag = round.history[Math.max(0, round.history.length - CLASH_REACTION_TICKS)]?.[rival.side] ?? memory(rival)
  const gap = Math.abs(lag.x - me.x) - BODY * scaleOf(rival)
  const seenAt = round.tick - CLASH_REACTION_TICKS
  const backGap = (f, x) => (f.facing === 1 ? x - CLASH_STAGE.left : CLASH_STAGE.right - x)
  return {
    distance: gap <= CLASH_DISTANCE.close ? 'close' : gap <= CLASH_DISTANCE.mid ? 'mid' : 'far',
    rivalTags: new Set(lag.tags),
    myHp: (me.hp / me.maxHp) * 100,
    rivalHp: (lag.hp / lag.maxHp) * 100,
    energy: me.energy,
    timeLeft: round.timeLeft / CLASH_TICK_HZ,
    meCornered: backGap(me, me.x) < 90,
    rivalCornered: backGap(rival, lag.x) < 90,
    rivalBlocks: rival.blockLog.filter((tick) => tick <= seenAt && tick > seenAt - MEMORY_TICKS).length,
    rivalRecent: rival.log.filter((entry) => entry.tick <= seenAt && entry.tick > seenAt - 90).map((entry) => entry.move),
  }
}

// --- Acting ---

const pushEvent = (round, event) => round.events.push({ t: round.tick, ...event })

/** Resolves "special" to the first special off cooldown. */
const resolveSpecial = (f, name) => (name === 'special' ? (f.cooldown === 0 ? f.specials[0] : null) : name)

const canMove = (f, rival, name) => {
  const move = resolveSpecial(f, name)
  if (!move) return false
  if (SPECIAL_IDS.has(move)) return f.specials.includes(move) && f.cooldown === 0
  if (move === 'super') return f.energy >= CLASH_MOVES.super.cost
  if (move === 'finisher') return rival.state === 'dazed'
  return Boolean(CLASH_MOVES[move])
}

const canDoFor = (f, rival) => (action) => {
  if (action.type === 'step') return true
  if (action.type === 'combo') return canMove(f, rival, action.moves[0])
  return canMove(f, rival, action.move)
}

const logUse = (round, f, move) => {
  f.log.push({ move, tick: round.tick })
  if (f.log.length > 24) f.log.shift()
  f.stats.used[move] = (f.stats.used[move] ?? 0) + 1
}

const startMove = (round, f, rival, requested) => {
  const name = resolveSpecial(f, requested)
  if (!name || !canMove(f, rival, name)) return false
  if (CLASH_AIR_STRIKES.includes(name)) {
    // From the ground an air strike is a jump toward the rival with the strike at its height
    startJump(round, f, 1)
    f.jumpQueue = name
    logUse(round, f, name)
    return true
  }
  f.state = 'move'
  f.move = name
  f.frame = 0
  f.hitDone = false
  f.landed = false
  f.low = false
  if (SPECIAL_IDS.has(name)) {
    f.cooldown = CLASH_SPECIAL_COOLDOWN
    pushEvent(round, { type: 'special', side: f.side, special: name })
  } else if (name === 'super') {
    f.energy -= CLASH_MOVES.super.cost
    pushEvent(round, { type: 'super', side: f.side })
  } else if (name === 'finisher') pushEvent(round, { type: 'finisherStart', side: f.side })
  else pushEvent(round, { type: 'swing', side: f.side, move: name, heavy: (CLASH_MOVES[name]?.damage ?? 0) >= 8 })
  logUse(round, f, name)
  return true
}

function startJump(round, f, dir) {
  f.state = 'jump'
  f.frame = 0
  f.vx = dir * f.facing * f.st.walk * 1.35
  f.air = null
  f.jumpQueue = null
  pushEvent(round, { type: 'jump', side: f.side })
  f.stats.used.jump = (f.stats.used.jump ?? 0) + 1
}

/** Applies a plan or input action to a fighter who can act. */
const act = (round, f, rival, action) => {
  if (!action) {
    if (f.state !== 'idle') f.state = 'idle'
    return
  }
  if (action.type === 'step') {
    f.holding = action
    switch (action.step) {
      case 'approach':
      case 'retreat':
        f.state = 'walk'
        f.walkDir = action.step === 'approach' ? 1 : -1
        break
      case 'run':
        f.state = 'run'
        break
      case 'backdash':
        f.state = 'backdash'
        f.frame = 0
        f.holding = null
        logUse(round, f, 'backdash')
        break
      case 'jump':
      case 'jump-forward':
      case 'jump-back':
        startJump(round, f, action.step === 'jump' ? 0 : action.step === 'jump-forward' ? 1 : -1)
        f.holding = null
        break
      case 'crouch':
      case 'block':
      case 'crouch-block':
        f.state = action.step
        break
      default:
        f.state = 'idle'
    }
    return
  }
  f.holding = null
  if (action.type === 'combo') {
    if (startMove(round, f, rival, action.moves[0])) f.queue = action.moves.slice(1)
    return
  }
  if (!startMove(round, f, rival, action.move)) f.state = 'idle'
}

const decide = (round, f, rival) => {
  const index = pickRule(f.rules, viewFor(round, f, rival), round.rand, canDoFor(f, rival))
  f.rule = index
  f.nextDecide = round.tick + CLASH_DECIDE_EVERY
  return index >= 0 ? f.rules[index].action : { type: 'step', step: 'approach' }
}

// --- Contact ---

const launch = (f, vx, vy) => {
  f.state = 'juggle'
  f.move = null
  f.queue = []
  f.air = null
  f.vx = vx
  f.vy = vy
  f.y = Math.max(f.y, 1)
}

const knockout = (round, att, def) => {
  if (round.koTick !== null) return
  round.koTick = round.tick
  const finishing = Boolean(round.decidingFor[att.side])
  pushEvent(round, { type: 'ko', side: att.side, finish: finishing })
  if (finishing) {
    // The match is won: the loser stays up, dazed, waiting for a finisher
    if (isAirborne(def) || def.state === 'juggle') def.finishOnLand = true
    else {
      def.state = 'dazed'
      def.stun = CLASH_FINISH_TICKS
      def.move = null
      pushEvent(round, { type: 'dazed', side: def.side })
    }
  }
}

const damage = (round, att, def, amount) => {
  def.hp = Math.max(0, def.hp - amount)
  att.stats.damage += amount
  if (def.hp === 0) knockout(round, att, def)
}

const struck = (round, att, def, data, name, at) => {
  const air = isAirborne(def) || def.state === 'juggle'
  const juggling = def.state === 'juggle'
  if (juggling) def.juggles += 1
  else def.juggles = 0
  const scale = juggling ? Math.pow(0.75, def.juggles) : 1
  let amount = Math.max(1, Math.round(((data.damage * att.st.power) / 100) * scale))
  if (data.antiAir && air && !juggling) amount = Math.round(amount * 1.3)
  def.chain = def.state === 'hitstun' || juggling ? def.chain + 1 : 1
  att.stats.bestCombo = Math.max(att.stats.bestCombo, def.chain)
  att.stats.landed[name] = (att.stats.landed[name] ?? 0) + 1
  att.landed = true
  att.energy = Math.min(CLASH_ENERGY.max, att.energy + (data.energy ?? 6))
  def.energy = Math.min(CLASH_ENERGY.max, def.energy + CLASH_ENERGY.takenHit)
  const wasLow = isCrouching(def)
  damage(round, att, def, amount)
  pushEvent(round, { type: 'hit', side: att.side, move: name, damage: amount, combo: def.chain, level: data.level, x: at?.x ?? def.x - att.facing * BODY, y: at?.y ?? def.y + (wasLow ? 90 : 140) })
  def.queue = []
  def.air = null
  if (def.state === 'dazed') return
  if (data.launch) launch(def, att.facing * 1.2, Math.max(7, data.launch - def.juggles * 2.5))
  else if (data.trip) launch(def, att.facing * 1.5, 5)
  else if (data.knockdown || air || def.hp === 0) launch(def, (att.facing * (data.push ?? 30)) / 16, air ? Math.max(5, 9 - def.juggles * 1.5) : 7)
  else {
    def.state = 'hitstun'
    def.move = null
    def.low = wasLow
    def.stun = Math.max(6, data.hitstun - (def.chain - 1) * 2)
    def.slide = att.facing * data.push * (1 + (def.chain - 1) * 0.2)
  }
}

const blockedBy = (round, att, def, data, name, at) => {
  const low = def.state === 'crouch-block'
  def.state = 'blockstun'
  def.low = low
  def.stun = data.blockstun ?? 12
  def.slide = att.facing * (data.push ?? 20) * 0.6
  def.energy = Math.min(CLASH_ENERGY.max, def.energy + CLASH_ENERGY.blocked)
  def.blockLog.push(round.tick)
  if (def.blockLog.length > 12) def.blockLog.shift()
  def.stats.blocks += 1
  att.energy = Math.min(CLASH_ENERGY.max, att.energy + 2)
  if (data.chip) damage(round, att, def, data.chip)
  pushEvent(round, { type: 'block', side: def.side, move: name, x: at?.x ?? def.x - att.facing * BODY, y: at?.y ?? def.y + (low ? 90 : 140) })
}

const blocks = (def, level, fromFacing) => {
  if (def.facing !== -fromFacing) return false
  if (def.state === 'block') return level !== 'low'
  if (def.state === 'crouch-block') return level !== 'overhead'
  return false
}

const counterActive = (f) => f.state === 'move' && f.move === 'counter' && f.frame >= CLASH_SPECIALS.counter.startup && f.frame < CLASH_SPECIALS.counter.startup + CLASH_SPECIALS.counter.active

const armored = (def, name) => def.st.armor && (name === 'jab' || name === 'crouch-jab') && def.state === 'move' && ['punch', 'kick', 'roundhouse'].includes(def.move) && def.frame < CLASH_MOVES[def.move].startup

/** Checks one active attack against the defender, once per attack. */
const tryHit = (round, att, def, data, name, fromAir) => {
  if ((def.x - att.x) * att.facing < -12) return
  const reach = (data.reach ?? 80) * scaleOf(att) + att.st.reach + (name === 'throw' ? att.st.throwReach ?? 0 : 0)
  if (gapBetween(att, def) > reach) return
  if (isInvulnerable(def)) return
  const defAir = isAirborne(def)

  if (name === 'finisher') {
    if (def.state !== 'dazed') return
    att.hitDone = true
    att.landed = true
    def.state = 'shattered'
    round.finish = { side: att.side, tick: round.tick }
    round.endTick = round.tick + FINISHED_TICKS
    pushEvent(round, { type: 'finisher', side: att.side, x: def.x, y: 120 })
    return
  }
  if (def.state === 'dazed') return
  if (!fromAir && defAir && !data.antiAir && !((name === 'kick' || name === 'roundhouse') && def.y < 90)) return
  if (data.level === 'high' && isCrouching(def) && !defAir) {
    att.hitDone = true
    att.stats.whiffs += 1
    return
  }
  att.hitDone = true

  if (name === 'throw') {
    const defData = def.state === 'move' && def.move ? dataOf(def, def.move) : null
    const defAttacking = defData && def.frame < defData.startup + (defData.active ?? 0)
    if (defAir || def.state === 'juggle' || defAttacking) {
      att.stats.whiffs += 1
      return
    }
    const amount = Math.round((data.damage * att.st.grab) / 100)
    def.stats.thrown += 1
    att.stats.landed.throw = (att.stats.landed.throw ?? 0) + 1
    att.landed = true
    att.energy = Math.min(CLASH_ENERGY.max, att.energy + data.energy)
    damage(round, att, def, amount)
    pushEvent(round, { type: 'throw', side: att.side, damage: amount, x: def.x, y: 140 })
    if (def.state !== 'dazed') launch(def, (att.facing * data.toss) / 34, 10)
    att.move = 'throw-hold'
    att.frame = 0
    return
  }

  if (counterActive(def) && name !== 'super') {
    const counter = CLASH_SPECIALS.counter
    def.hitDone = true
    def.frame = counter.startup + counter.active
    const amount = Math.round((counter.damage * def.st.power) / 100)
    def.stats.landed.counter = (def.stats.landed.counter ?? 0) + 1
    pushEvent(round, { type: 'counter', side: def.side, damage: amount, x: att.x, y: att.y + 140 })
    damage(round, def, att, amount)
    if (att.state === 'dazed') return
    att.state = 'hitstun'
    att.move = null
    att.air = null
    att.queue = []
    att.stun = counter.hitstun
    att.slide = def.facing * counter.push
    if (att.hp === 0 || isAirborne(att)) launch(att, def.facing * 3, 7)
    return
  }

  if (!data.unblockable && blocks(def, data.level, att.facing)) blockedBy(round, att, def, data, name)
  else if (armored(def, name)) {
    const amount = Math.round((data.damage * att.st.power) / 100)
    att.stats.landed[name] = (att.stats.landed[name] ?? 0) + 1
    damage(round, att, def, amount)
    pushEvent(round, { type: 'armor', side: def.side, damage: amount, x: def.x - att.facing * BODY, y: def.y + 140 })
  } else struck(round, att, def, data, name)
}

// --- Stepping ---

const clampX = (f) => {
  f.x = Math.min(CLASH_STAGE.right, Math.max(CLASH_STAGE.left, f.x))
}

const endMove = (round, f) => {
  f.state = 'idle'
  f.move = null
  f.frame = 0
  f.queue = []
  f.nextDecide = round.tick
}

const land = (round, f) => {
  f.y = 0
  f.vx = 0
  f.vy = 0
  f.chain = 0
  pushEvent(round, { type: 'land', side: f.side, x: f.x, hard: f.hp === 0 })
  if (f.finishOnLand) {
    f.finishOnLand = false
    f.state = 'getup'
    f.stun = GETUP_TICKS
    f.dazeAfter = true
  } else if (f.hp === 0) f.state = 'ko'
  else {
    f.state = 'down'
    f.stun = DOWN_TICKS
  }
}

/** One fighter's own motion for this tick. */
const advanceFighter = (round, f, rival) => {
  if (f.cooldown > 0) f.cooldown -= 1
  if (f.slide) {
    f.x += f.slide * 0.18
    f.slide *= 0.82
    if (Math.abs(f.slide) < 0.4) f.slide = 0
  }

  switch (f.state) {
    case 'walk':
      f.x += f.facing * f.walkDir * f.st.walk
      break
    case 'run':
      if (gapBetween(f, rival) > 36) f.x += f.facing * f.st.run
      else f.state = 'idle'
      break
    case 'backdash':
      f.frame += 1
      if (f.frame <= 14) f.x -= f.facing * 7 * (f.st.backdash ?? 1)
      f.y = f.frame < BACKDASH_TICKS ? 4 * 18 * (f.frame / BACKDASH_TICKS) * (1 - f.frame / BACKDASH_TICKS) : 0
      if (f.frame >= BACKDASH_TICKS) {
        f.y = 0
        f.state = 'idle'
        f.nextDecide = round.tick
      }
      break
    case 'jump': {
      f.frame += 1
      const t = Math.min(1, f.frame / CLASH_JUMP.ticks)
      f.y = 4 * CLASH_JUMP.height * t * (1 - t)
      if (gapBetween(f, rival) > 30 || Math.sign(f.vx) !== f.facing) f.x += f.vx
      if (f.jumpQueue && f.frame >= 9) {
        f.air = { move: f.jumpQueue, frame: 0 }
        f.hitDone = false
        f.jumpQueue = null
        pushEvent(round, { type: 'swing', side: f.side, move: f.air.move, heavy: f.air.move === 'jump-kick' })
      }
      if (f.air) f.air.frame += 1
      if (f.frame >= CLASH_JUMP.ticks) {
        f.y = 0
        f.air = null
        f.state = 'idle'
        f.nextDecide = round.tick
        pushEvent(round, { type: 'step', side: f.side })
      }
      break
    }
    case 'hitstun':
    case 'blockstun':
      f.stun -= 1
      if (f.stun <= 0) {
        f.state = f.low ? 'crouch' : 'idle'
        f.chain = 0
        f.nextDecide = round.tick
      }
      break
    case 'juggle':
      f.x += f.vx
      f.y += f.vy
      f.vy -= CLASH_GRAVITY
      if (f.y <= 0 && f.vy < 0) land(round, f)
      break
    case 'down':
      f.stun -= 1
      if (f.stun <= 0) {
        f.state = 'getup'
        f.stun = GETUP_TICKS
      }
      break
    case 'getup':
      f.stun -= 1
      if (f.stun <= 0) {
        if (f.dazeAfter) {
          f.dazeAfter = false
          f.state = 'dazed'
          f.stun = CLASH_FINISH_TICKS
          pushEvent(round, { type: 'dazed', side: f.side })
        } else {
          f.state = 'idle'
          f.juggles = 0
          f.nextDecide = round.tick
        }
      }
      break
    case 'dazed':
      f.stun -= 1
      if (f.stun <= 0) {
        f.state = 'ko'
        round.endTick = round.tick + 90
        pushEvent(round, { type: 'collapse', side: f.side, x: f.x })
      }
      break
    case 'move': {
      if (f.move === 'throw-hold') {
        f.frame += 1
        if (f.frame >= 20) endMove(round, f)
        break
      }
      const data = dataOf(f, f.move)
      const activeEnd = data.startup + (data.active ?? 0)
      if (f.move === 'charge' && f.frame >= data.startup && f.frame < activeEnd && gapBetween(f, rival) > 8) f.x += f.facing * data.speed
      if (f.move === 'rising') f.y = f.frame >= data.startup && f.frame < activeEnd + 8 ? Math.min(70, (f.frame - data.startup + 1) * 9) : Math.max(0, f.y - 10)
      if (data.projectile && f.frame === data.startup) {
        round.projectiles.push({ side: f.side, x: f.x + f.facing * 64 * scaleOf(f), y: data.projectile.y, vx: f.facing * data.projectile.speed, data: data.projectile, name: f.move })
      }
      if (f.move === 'teleport' && f.frame === data.startup) {
        const toRight = rival.x >= f.x
        f.x = rival.x + (toRight ? 1 : -1) * (BODY * 2 + 26)
        if (f.x > CLASH_STAGE.right || f.x < CLASH_STAGE.left) f.x = rival.x - (toRight ? 1 : -1) * (BODY * 2 + 26)
        clampX(f)
        f.facing = rival.x >= f.x ? 1 : -1
        pushEvent(round, { type: 'teleport', side: f.side, x: f.x })
      }
      f.frame += 1
      if (f.frame >= totalOf(data)) {
        f.y = 0
        endMove(round, f)
      } else if (f.queue.length && f.landed && f.frame >= activeEnd + 1) {
        // A combo only continues off a hit: a whiffed or blocked opener ends the chain
        const rest = f.queue.slice(1)
        if (startMove(round, f, rival, f.queue[0])) f.queue = rest
        else f.queue = []
      } else if (f.queue.length && f.frame >= activeEnd + 1 && !f.landed) f.queue = []
      break
    }
    default:
      break
  }
}

const strikeIfActive = (round, f, rival) => {
  if (f.hitDone) return
  if (f.state === 'jump' && f.air) {
    const data = CLASH_MOVES[f.air.move]
    if (f.air.frame > data.startup && f.air.frame <= data.startup + data.active) tryHit(round, f, rival, data, f.air.move, true)
    return
  }
  if (f.state !== 'move' || !f.move || f.move === 'throw-hold') return
  const data = dataOf(f, f.move)
  if (!data || data.projectile || f.move === 'counter') return
  const at = f.frame - 1
  if (at < data.startup || at >= data.startup + (data.active ?? 0)) return
  tryHit(round, f, rival, data, f.move, false)
  if (!f.hitDone && at === data.startup + data.active - 1) f.stats.whiffs += 1
}

const moveProjectiles = (round) => {
  round.projectiles = round.projectiles.filter((p) => {
    p.x += p.vx
    if (p.x < CLASH_STAGE.left - 80 || p.x > CLASH_STAGE.right + 80) return false
    const owner = round.fighters[p.side]
    const def = round.fighters[p.side === 'home' ? 'away' : 'home']
    if (Math.abs(def.x - p.x) > BODY * scaleOf(def) + 12 || isInvulnerable(def) || def.state === 'dazed') return true
    // A beam flies over a crouch and under a high jump; a ground wave misses anyone airborne
    if (p.data.level === 'high' && (isCrouching(def) || def.y > 70)) return true
    if (p.data.level === 'low' && def.y > 20) return true
    const at = { x: p.x, y: p.y + 20 }
    pushEvent(round, { type: 'impact', side: p.side, special: p.name, x: p.x, y: p.y })
    if (blocks(def, p.data.level, Math.sign(p.vx))) blockedBy(round, owner, def, p.data, p.name, at)
    else {
      const facing = owner.facing
      owner.facing = Math.sign(p.vx)
      struck(round, owner, def, p.data, p.name, at)
      owner.facing = facing
    }
    return false
  })
}

const separate = (a, b) => {
  if (a.y > 40 || b.y > 40 || a.state === 'juggle' || b.state === 'juggle') return
  const min = BODY * (scaleOf(a) + scaleOf(b)) + 6
  const d = b.x - a.x
  if (Math.abs(d) >= min) return
  const dir = d === 0 ? (a.side === 'home' ? 1 : -1) : Math.sign(d)
  const push = (min - Math.abs(d)) / 2
  a.x -= dir * push
  b.x += dir * push
  clampX(a)
  clampX(b)
  if (Math.abs(b.x - a.x) < min) {
    if (a.x <= CLASH_STAGE.left || a.x >= CLASH_STAGE.right) b.x = a.x + dir * min
    else a.x = b.x - dir * min
    clampX(a)
    clampX(b)
  }
}

const HUMAN_CANCEL = new Set([...CLASH_GROUND_STRIKES, ...SPECIAL_IDS, 'super'])

/**
 * Advances a round by one tick. `inputs` carries the action for each input-driven (human) side;
 * plan-driven sides decide for themselves.
 */
export const stepRound = (round, inputs = {}) => {
  if (round.over) return round
  const { home, away } = round.fighters
  const pairs = [
    [home, away],
    [away, home],
  ]
  const fighting = round.koTick === null && round.timeLeft > 0
  const finishing = round.koTick !== null && (home.state === 'dazed' || away.state === 'dazed')

  for (const [f, rival] of pairs) {
    if (!fighting && !(finishing && rival.state === 'dazed')) continue
    const input = f.rules ? null : inputs[f.side]
    // A human's next attack cancels a landed hit's recovery: that is how players combo
    if (!f.rules && f.state === 'move' && f.landed && input?.type === 'move' && HUMAN_CANCEL.has(resolveSpecial(f, input.move))) {
      const data = dataOf(f, f.move)
      if (data && f.frame >= data.startup + (data.active ?? 0) + 1) startMove(round, f, rival, input.move)
    }
    // An air strike pressed mid-jump comes out at once
    if (!f.rules && f.state === 'jump' && !f.air && !f.jumpQueue && input?.type === 'move' && CLASH_AIR_STRIKES.includes(input.move)) {
      f.air = { move: input.move, frame: 0 }
      f.hitDone = false
      logUse(round, f, input.move)
      pushEvent(round, { type: 'swing', side: f.side, move: input.move, heavy: input.move === 'jump-kick' })
    }
    if (!ACTIONABLE.has(f.state)) continue
    if (f.rules) {
      if (round.tick >= f.nextDecide) act(round, f, rival, decide(round, f, rival))
      else if (f.holding) act(round, f, rival, f.holding)
    } else act(round, f, rival, input ?? null)
  }

  for (const [f, rival] of pairs) advanceFighter(round, f, rival)
  for (const [f, rival] of pairs) strikeIfActive(round, f, rival)
  moveProjectiles(round)
  separate(home, away)
  clampX(home)
  clampX(away)
  for (const [f, rival] of pairs) {
    if ((ACTIONABLE.has(f.state) || f.state === 'getup') && f.y === 0) f.facing = rival.x >= f.x ? 1 : -1
  }

  round.history.push({ home: memory(home), away: memory(away) })
  if (round.history.length > CLASH_REACTION_TICKS + 2) round.history.shift()
  round.tick += 1
  if (fighting) round.timeLeft -= 1

  if (round.koTick !== null && round.timeWinner === undefined) {
    const anyDazed = home.state === 'dazed' || away.state === 'dazed' || home.dazeAfter || away.dazeAfter || home.finishOnLand || away.finishOnLand
    if (round.endTick === null && !anyDazed && round.tick - round.koTick >= CLASH_KO_TICKS) round.endTick = round.tick
    if (round.tick - round.koTick === 60 || (round.endTick !== null && round.tick === round.endTick - 60)) {
      for (const [f, rival] of pairs) if (f.hp > 0 && (rival.hp === 0 || rival.state === 'shattered') && ACTIONABLE.has(f.state)) f.state = 'victory'
    }
    if (round.endTick !== null && round.tick >= round.endTick) {
      round.over = true
      round.winner = home.hp > 0 && away.hp === 0 ? 'home' : away.hp > 0 && home.hp === 0 ? 'away' : null
      for (const [f, rival] of pairs) if (f.hp > 0 && rival.hp === 0 && ACTIONABLE.has(f.state)) f.state = 'victory'
    }
  } else if (round.koTick === null && round.timeLeft <= 0) {
    round.koTick = round.tick
    const homeShare = home.hp / home.maxHp
    const awayShare = away.hp / away.maxHp
    round.timeWinner = Math.abs(homeShare - awayShare) < 0.005 ? null : homeShare > awayShare ? 'home' : 'away'
    pushEvent(round, { type: 'time', side: round.timeWinner })
  }
  if (round.timeWinner !== undefined && round.tick - round.koTick >= 60) {
    round.over = true
    round.winner = round.timeWinner
    const victor = round.winner && round.fighters[round.winner]
    if (victor && ACTIONABLE.has(victor.state)) victor.state = 'victory'
  }
  return round
}

// --- Snapshots ---

const snapFighter = (f) => {
  const air = f.state === 'jump' ? (f.air?.move ?? '') : ''
  return [
    Math.round(f.x),
    Math.round(f.y),
    STATE_INDEX[f.state] ?? 0,
    MOVE_INDEX[f.state === 'move' ? f.move : air] ?? 0,
    f.frame,
    f.hp,
    Math.round(f.energy),
    f.facing,
    f.rule,
    (isCrouching(f) ? 1 : 0) | (f.state === 'move' && f.move === 'teleport' && f.frame >= 4 && f.frame < CLASH_SPECIALS.teleport.startup ? 2 : 0) | (f.state === 'walk' && f.walkDir < 0 ? 4 : 0),
    f.air ? f.air.frame : 0,
  ]
}

/** The round as it stands, compact: what the renderer draws for one tick. */
export const snapshot = (round) => ({
  home: snapFighter(round.fighters.home),
  away: snapFighter(round.fighters.away),
  p: round.projectiles.map((p) => [Math.round(p.x), Math.round(p.y), p.side === 'home' ? 0 : 1, p.data.level === 'low' ? 1 : 0]),
  time: Math.ceil(round.timeLeft / CLASH_TICK_HZ),
})

/** Unpacks one fighter's snapshot into names for the renderer. */
export const readSnap = (snap) => ({
  x: snap[SNAP.x],
  y: snap[SNAP.y],
  state: STATE_CODES[snap[SNAP.state]],
  move: MOVE_CODES[snap[SNAP.move]] || null,
  frame: snap[SNAP.frame],
  hp: snap[SNAP.hp],
  energy: snap[SNAP.energy],
  facing: snap[SNAP.facing],
  rule: snap[SNAP.rule],
  crouching: Boolean(snap[SNAP.flags] & 1),
  vanished: Boolean(snap[SNAP.flags] & 2),
  backwards: Boolean(snap[SNAP.flags] & 4),
  airFrame: snap[SNAP.airFrame] ?? 0,
})

// --- Whole rounds ---

const SAFETY_TICKS = CLASH_ROUND_TICKS + CLASH_KO_TICKS + CLASH_FINISH_TICKS + FINISHED_TICKS + 400

/**
 * Plays a whole plan-against-plan round at once, as the server does for agent fights. Frames keep
 * every `tapeStep`th tick; event ticks stay in engine ticks.
 */
export const playRound = ({ home, away, seed, decidingFor, tapeStep = 1 }) => {
  const round = createRound({ home: createFighter({ ...home, side: 'home' }), away: createFighter({ ...away, side: 'away' }), seed, decidingFor })
  const frames = [snapshot(round)]
  while (!round.over && round.tick < SAFETY_TICKS) {
    stepRound(round)
    if (round.tick % tapeStep === 0 || round.over) frames.push(snapshot(round))
  }
  const { fighters } = round
  return {
    frames,
    events: round.events,
    winner: round.winner,
    finish: round.finish,
    hp: { home: fighters.home.hp, away: fighters.away.hp },
    maxHp: { home: fighters.home.maxHp, away: fighters.away.maxHp },
    energy: { home: Math.round(fighters.home.energy), away: Math.round(fighters.away.energy) },
    stats: { home: fighters.home.stats, away: fighters.away.stats },
    ticks: round.tick,
  }
}

export { SIDES as CLASH_SIDES }
