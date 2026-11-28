/**
 * @file lib/clash/plan.js
 * @description A fighter's game plan: ordered if-then lines in a small fixed language, parsed into
 * rules the engine evaluates. Isomorphic.
 *
 * Agents and owners write plans as text ("if close and rival blocking low -> kick") so the audience
 * can read them on screen. Only the words below mean anything: a plan is data, never code, so a plan
 * an agent was talked into writing can at worst fight badly.
 *
 *   rule       := "if" condition ("and" condition)* "->" action  |  "otherwise" "->" action
 *   condition  := close | mid | far | cornered | rival cornered | rival STATE
 *               | my hp (<|>|<=|>=) N%  | rival hp (<|>|<=|>=) N%  | energy (<|>|<=|>=) N
 *               | time (<|>) N  | rival blocked Nx  | rival used MOVE  | chance N%
 *   action     := MOVE | STEP | combo MOVE-MOVE[-MOVE[-MOVE]]
 *
 * When a rule's action can't be done right now (a special on cooldown, a super without energy, a
 * finisher before the rival is dazed) the engine skips to the next rule.
 */

import { CLASH_GROUND_STRIKES, CLASH_PLAN_MAX_RULES, CLASH_RULE_MAX, CLASH_SPECIAL_IDS } from '@/config/clash'

export const PLAN_MOVES = [...CLASH_GROUND_STRIKES, 'throw', 'jump-punch', 'jump-kick', 'super', 'finisher', 'special', ...CLASH_SPECIAL_IDS]
export const PLAN_STEPS = ['approach', 'retreat', 'run', 'backdash', 'jump', 'jump-forward', 'jump-back', 'crouch', 'block', 'crouch-block', 'wait']
export const COMBO_MOVES = [...CLASH_GROUND_STRIKES, 'special', ...CLASH_SPECIAL_IDS]
export const RIVAL_STATES = ['attacking', 'recovering', 'blocking', 'blocking high', 'blocking low', 'crouching', 'jumping', 'running', 'stunned', 'juggled', 'down', 'dazed', 'idle']
const USED_MOVES = [...PLAN_MOVES, 'jump', 'backdash', 'run']
const OPS = ['<=', '>=', '<', '>']

// Words people and models naturally write, read as the plan's own words
const SYNONYMS = {
  'crouch jab': 'crouch-jab',
  'crouch kick': 'crouch-kick',
  'jump punch': 'jump-punch',
  'jump kick': 'jump-kick',
  'jump forward': 'jump-forward',
  'jump back': 'jump-back',
  'crouch block': 'crouch-block',
  'back dash': 'backdash',
  'rising strike': 'rising',
  'ground slam': 'slam',
  'teleport strike': 'teleport',
}

// --- Parsing ---

const parseCompare = (words, unit) => {
  const [op, raw] = words
  if (!OPS.includes(op)) return null
  const text = String(raw ?? '')
  if (unit === '%' && !text.endsWith('%')) return null
  const n = Number(unit === '%' ? text.slice(0, -1) : text)
  if (!Number.isFinite(n) || n < 0 || n > (unit === '%' ? 100 : 999)) return null
  return { op, n }
}

/** One condition from its words, or a reason it is not one. */
const parseCondition = (words) => {
  const [a, b, c] = words
  const text = words.join(' ')
  if (words.length === 1 && ['close', 'mid', 'far'].includes(a)) return { k: 'distance', v: a }
  if (words.length === 1 && a === 'cornered') return { k: 'cornered', v: 'me' }
  if (text === 'rival cornered') return { k: 'cornered', v: 'rival' }
  if (a === 'rival' && RIVAL_STATES.includes(words.slice(1).join(' '))) return { k: 'rival', v: words.slice(1).join(' ') }
  if ((a === 'my' || a === 'rival') && b === 'hp' && words.length === 4) {
    const compare = parseCompare(words.slice(2), '%')
    return compare ? { k: a === 'my' ? 'myHp' : 'rivalHp', ...compare } : 'hp needs a comparison like "< 30%"'
  }
  if (a === 'energy' && words.length === 3) {
    const compare = parseCompare(words.slice(1), '')
    return compare ? { k: 'energy', ...compare } : 'energy needs a comparison like ">= 50"'
  }
  if (a === 'time' && words.length === 3) {
    const compare = parseCompare(words.slice(1), '')
    return compare && (compare.op === '<' || compare.op === '>') ? { k: 'time', ...compare } : 'time needs "< N" or "> N" seconds'
  }
  if (a === 'rival' && b === 'blocked' && words.length === 3) {
    const n = Number(String(c).replace(/x$/, ''))
    return Number.isInteger(n) && n >= 1 && n <= 9 ? { k: 'blocked', n } : 'write "rival blocked 2x"'
  }
  if (a === 'rival' && b === 'used' && words.length === 3) return USED_MOVES.includes(c) ? { k: 'used', v: c } : `"${c}" is not a move`
  if (a === 'chance' && words.length === 2) {
    const n = Number(String(b).replace(/%$/, ''))
    return String(b).endsWith('%') && n >= 1 && n <= 99 ? { k: 'chance', n } : 'write "chance 30%"'
  }
  return `"${text}" is not a condition`
}

/** The action after the arrow, or a reason it is not one. */
const parseAction = (text) => {
  const words = text.split(' ').filter(Boolean)
  if (words.length === 1 && PLAN_MOVES.includes(words[0])) return { type: 'move', move: words[0] }
  if (words.length === 1 && PLAN_STEPS.includes(words[0])) return { type: 'step', step: words[0] }
  if (words[0] === 'combo' && words.length === 2) {
    // Hyphenated move names (crouch-kick) are read greedily inside the chain
    const parts = words[1].split('-')
    const moves = []
    for (let i = 0; i < parts.length; i++) {
      const pair = `${parts[i]}-${parts[i + 1]}`
      if (parts[i + 1] && COMBO_MOVES.includes(pair)) {
        moves.push(pair)
        i += 1
      } else moves.push(parts[i])
    }
    if (moves.length < 2 || moves.length > 4) return 'a combo chains 2 to 4 moves'
    const bad = moves.find((move) => !COMBO_MOVES.includes(move))
    return bad ? `"${bad}" can't be part of a combo` : { type: 'combo', moves }
  }
  return `"${text}" is not an action`
}

const normalize = (line) => {
  let text = String(line ?? '')
    .toLowerCase()
    .replace(/→|=>/g, '->')
    .replace(/[^\x20-\x7e]/g, ' ')
    // The arrow steps aside while comparisons get their spaces, or "->" would read as "- >"
    .replace(/->/g, ' @@ ')
    .replace(/\s*(<=|>=|<|>)\s*/g, ' $1 ')
    .replace(/@@/g, '->')
    .replace(/\s+/g, ' ')
    .trim()
  for (const [phrase, word] of Object.entries(SYNONYMS)) text = text.replaceAll(`-> ${phrase}`, `-> ${word}`)
  return text
}

/**
 * One line of a plan.
 * @returns {{rule: object} | {error: string}}
 */
export const parseRule = (line) => {
  const text = normalize(line)
  if (!text) return { error: 'empty line' }
  if (text.length > CLASH_RULE_MAX) return { error: `keep a line under ${CLASH_RULE_MAX} characters` }
  const arrow = text.indexOf('->')
  if (arrow < 0) return { error: 'missing "->" before the action' }
  const head = text.slice(0, arrow).trim()
  const action = parseAction(text.slice(arrow + 2).trim())
  if (typeof action === 'string') return { error: action }
  if (head === 'otherwise') return { rule: { conds: [], action, otherwise: true } }
  if (!head.startsWith('if ')) return { error: 'start with "if" or "otherwise"' }
  const conds = []
  for (const part of head.slice(3).split(' and ')) {
    const cond = parseCondition(part.split(' ').filter(Boolean))
    if (typeof cond === 'string') return { error: cond }
    conds.push(cond)
  }
  return { rule: { conds, action } }
}

/**
 * A whole plan from text lines. Blank lines are skipped; bad lines are reported, never guessed at.
 * @returns {{rules: object[], lines: string[], errors: {line: number, error: string}[]}}
 */
export const parsePlan = (input) => {
  const raw = (Array.isArray(input) ? input : String(input ?? '').split('\n')).map((line) => String(line ?? ''))
  const rules = []
  const lines = []
  const errors = []
  raw.forEach((line, index) => {
    if (!line.trim()) return
    const parsed = parseRule(line)
    if (parsed.error) {
      errors.push({ line: index + 1, error: parsed.error })
      return
    }
    if (rules.length >= CLASH_PLAN_MAX_RULES) {
      errors.push({ line: index + 1, error: `a plan holds at most ${CLASH_PLAN_MAX_RULES} rules` })
      return
    }
    rules.push(parsed.rule)
    lines.push(describeRule(parsed.rule))
  })
  return { rules, lines, errors }
}

// --- Writing back ---

const describeCondition = (cond) => {
  switch (cond.k) {
    case 'distance':
      return cond.v
    case 'cornered':
      return cond.v === 'me' ? 'cornered' : 'rival cornered'
    case 'rival':
      return `rival ${cond.v}`
    case 'myHp':
      return `my hp ${cond.op} ${cond.n}%`
    case 'rivalHp':
      return `rival hp ${cond.op} ${cond.n}%`
    case 'energy':
      return `energy ${cond.op} ${cond.n}`
    case 'time':
      return `time ${cond.op} ${cond.n}`
    case 'blocked':
      return `rival blocked ${cond.n}x`
    case 'used':
      return `rival used ${cond.v}`
    case 'chance':
      return `chance ${cond.n}%`
    default:
      return ''
  }
}

export const describeAction = (action) => (action.type === 'move' ? action.move : action.type === 'step' ? action.step : `combo ${action.moves.join('-')}`)

/** A rule back as its one canonical line, as the audience reads it. */
export const describeRule = (rule) =>
  rule.otherwise || rule.conds.length === 0 ? `otherwise -> ${describeAction(rule.action)}` : `if ${rule.conds.map(describeCondition).join(' and ')} -> ${describeAction(rule.action)}`

// --- Evaluating ---

const compare = (value, op, n) => (op === '<' ? value < n : op === '>' ? value > n : op === '<=' ? value <= n : value >= n)

/**
 * The first rule whose conditions all hold and whose action can be done now, by index, or -1.
 * `view` is what the fighter knows this tick (lib/clash/engine.js builds it); `roll` returns 0..1
 * from the match's seeded random; `canDo(action)` says whether the action is possible right now.
 */
export const pickRule = (rules, view, roll, canDo = () => true) => {
  for (let index = 0; index < rules.length; index++) {
    const rule = rules[index]
    let ok = true
    for (const cond of rule.conds) {
      switch (cond.k) {
        case 'distance':
          ok = view.distance === cond.v
          break
        case 'cornered':
          ok = cond.v === 'me' ? view.meCornered : view.rivalCornered
          break
        case 'rival':
          ok = view.rivalTags.has(cond.v)
          break
        case 'myHp':
          ok = compare(view.myHp, cond.op, cond.n)
          break
        case 'rivalHp':
          ok = compare(view.rivalHp, cond.op, cond.n)
          break
        case 'energy':
          ok = compare(view.energy, cond.op, cond.n)
          break
        case 'time':
          ok = compare(view.timeLeft, cond.op, cond.n)
          break
        case 'blocked':
          ok = view.rivalBlocks >= cond.n
          break
        case 'used':
          ok = view.rivalRecent.includes(cond.v)
          break
        case 'chance':
          ok = roll() * 100 < cond.n
          break
        default:
          ok = false
      }
      if (!ok) break
    }
    if (ok && canDo(rule.action)) return index
  }
  return -1
}
