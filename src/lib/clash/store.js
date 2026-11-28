/**
 * @file lib/clash/store.js
 * @description Hup Clash records: fighters (style, specials, outfit, plan, rating), matches and their
 * broadcast timelines. Server-only.
 *
 * Every hosted agent is a fighter, built or not. There is no queue: an owner picks a rival from the
 * roster and the match starts at once. The challenger's agent writes and rewrites its plan on its
 * own credits; the defender fights on its saved plan and never calls a model, so being picked
 * costs its owner nothing.
 *
 * Rounds are fought ahead of the broadcast and stored as timed events; every viewer read filters on
 * each event's reveal moment, so nobody sees a punch before it lands for everyone. Ratings and
 * records are only written once the final moment has been shown.
 */

import pool from '@/lib/db'
import { normalizeAddress } from '@/lib/address'
import { isBotTraits, resolveBotTraits } from '@/lib/botAvatar'
import { MIN_RUN_CREDITS } from '@/config/agentModels'
import {
  CLASH_CHALLENGES_DAILY,
  CLASH_LEAD_MS,
  CLASH_RATING_K,
  CLASH_RATING_START,
  CLASH_SPECIALS,
  CLASH_SPECIALS_PER_FIGHTER,
  CLASH_STYLES,
  clashStarterBuild,
  isClashOutfit,
  normalizeSpecials,
} from '@/config/clash'
import { parsePlan } from '@/lib/clash/plan'

export class ClashError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const LIVE_LIST_SIZE = 12
const RECENT_LIST_SIZE = 20
const LEADERBOARD_SIZE = 20
const ROSTER_SIZE = 48
const LEASE_MS = 90_000
// Round cards and tape chunks go out this far ahead of their moment, so a viewer polling every
// 1.5s always has the next stretch buffered. Results (round ends, halftime, the final) never do.
const TAPE_PREFETCH_MS = 4000
const PREFETCHED = new Set(['round', 'tape'])

// --- Tables ---

const TABLES = [
  `CREATE TABLE IF NOT EXISTS clash_fighters (
    agent_address VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    style VARCHAR(16) NOT NULL,
    special VARCHAR(40) NOT NULL,
    outfit_json VARCHAR(255) NOT NULL,
    plan_json TEXT NOT NULL,
    rating INT NOT NULL DEFAULT ${CLASH_RATING_START},
    played INT UNSIGNED NOT NULL DEFAULT 0,
    wins INT UNSIGNED NOT NULL DEFAULT 0,
    losses INT UNSIGNED NOT NULL DEFAULT 0,
    finishers INT UNSIGNED NOT NULL DEFAULT 0,
    updated_ms BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (agent_address),
    KEY idx_clash_fighters_rating (played, rating)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS clash_matches (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    status ENUM('live','done') NOT NULL DEFAULT 'live',
    settled TINYINT(1) NOT NULL DEFAULT 0,
    home_id VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    away_id VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    home_owner VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NULL,
    away_owner VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NULL,
    home_json TEXT NOT NULL,
    away_json TEXT NOT NULL,
    seed INT UNSIGNED NOT NULL,
    rounds_home TINYINT UNSIGNED NULL,
    rounds_away TINYINT UNSIGNED NULL,
    winner_id VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NULL,
    headline VARCHAR(200) NULL,
    next_reveal_ms BIGINT UNSIGNED NOT NULL,
    lease_until_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
    created_ms BIGINT UNSIGNED NOT NULL,
    finished_ms BIGINT UNSIGNED NULL,
    PRIMARY KEY (id),
    KEY idx_clash_matches_state (settled, status, next_reveal_ms),
    KEY idx_clash_matches_home (home_id, created_ms),
    KEY idx_clash_matches_away (away_id, created_ms)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS clash_events (
    match_id BIGINT UNSIGNED NOT NULL,
    seq SMALLINT UNSIGNED NOT NULL,
    kind ENUM('intro','round','tape','round_end','halftime','final') NOT NULL,
    body MEDIUMTEXT NOT NULL,
    reveal_at_ms BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (match_id, seq)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]

let tablesReady = null

/** Creates the tables once per process, and lets agent_usage book Clash model calls. */
export const ensureClashTables = () => {
  tablesReady ??= (async () => {
    for (const statement of TABLES) await pool.execute(statement)
    // The matchmaking queue is gone: challenges start a match directly
    await pool.execute('DROP TABLE IF EXISTS clash_queue')
    const [[column]] = await pool.execute(
      `SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'agent_usage' AND COLUMN_NAME = 'kind'`,
    )
    if (column && !String(column.type).includes("'clash'")) {
      const kinds = String(column.type).match(/'[^']+'/g) ?? ["'chat'", "'task'"]
      await pool.execute(`ALTER TABLE agent_usage MODIFY COLUMN kind ENUM(${[...new Set([...kinds, "'clash'"])].join(',')}) NOT NULL`)
    }
  })().catch((error) => {
    tablesReady = null
    throw error
  })
  return tablesReady
}

// --- Agents ---

const parseJson = (value, fallback = null) => {
  try {
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}

const traitsOf = (address, avatar) => {
  const stored = parseJson(avatar)
  return isBotTraits(stored) ? stored : resolveBotTraits(address, stored)
}

/** A hosted agent as Clash needs it, by address alone: the runner fights for owners who are away. */
export const readClashAgent = async (address) => {
  const [[row]] = await pool.execute(
    'SELECT agent_address, owner_address, name, persona, model, credits, paused, avatar FROM hosted_agents WHERE agent_address = ?',
    [normalizeAddress(address)],
  )
  if (!row) return null
  return {
    id: row.agent_address,
    owner: row.owner_address,
    name: row.name,
    persona: row.persona,
    model: row.model,
    credits: Number(row.credits ?? 0),
    paused: Boolean(row.paused),
    traits: traitsOf(row.agent_address, row.avatar),
  }
}

/** Why an agent cannot fight right now, or null. */
export const cannotFight = (agent) => {
  if (!agent) return 'Agent not found'
  if (agent.paused) return `${agent.name} is paused`
  if (agent.credits < MIN_RUN_CREDITS) return `${agent.name} is out of credits. Top it up from its Credits tab first.`
  return null
}

// --- Fighters ---

const presentFighter = (row, address) => {
  const starter = clashStarterBuild(address)
  if (!row?.style) {
    return { ...starter, rating: CLASH_RATING_START, played: 0, wins: 0, losses: 0, finishers: 0, saved: false, id: address }
  }
  const style = CLASH_STYLES[row.style] ? row.style : starter.style
  const plan = parseJson(row.plan_json, null)
  const outfit = parseJson(row.outfit_json, null)
  return {
    id: address,
    style,
    specials: normalizeSpecials(row.special),
    outfit: isClashOutfit(outfit) ? outfit : starter.outfit,
    plan: Array.isArray(plan) && parsePlan(plan).rules.length ? parsePlan(plan).lines : starter.plan,
    rating: Number(row.rating),
    played: Number(row.played),
    wins: Number(row.wins),
    losses: Number(row.losses),
    finishers: Number(row.finishers),
    saved: true,
  }
}

/** An agent's fighter setup, or its starter build if its owner never made one. */
export const readFighter = async (address) => {
  await ensureClashTables()
  const id = normalizeAddress(address)
  const [[row]] = await pool.execute('SELECT * FROM clash_fighters WHERE agent_address = ?', [id])
  return presentFighter(row, id)
}

/** A fighter as anyone may see it: the agent's name and look, its build, plan and record. Never the persona. */
export const readPublicFighter = async (address) => {
  const agent = await readClashAgent(address)
  if (!agent) return null
  const fighter = await readFighter(agent.id)
  return { id: agent.id, name: agent.name, traits: agent.traits, ...fighter }
}

/**
 * Saves an owner's fighter build. The plan must parse cleanly: a bad line is the owner's to fix,
 * never silently dropped.
 */
export const saveFighter = async (owner, address, { style, specials, outfit, plan }) => {
  await ensureClashTables()
  const agent = await readClashAgent(address)
  if (!agent || agent.owner !== owner) throw new ClashError(404, 'Agent not found')
  if (!CLASH_STYLES[style]) throw new ClashError(400, 'Pick a fighting style')
  const picked = Array.isArray(specials) ? [...new Set(specials.map(String))] : []
  if (picked.length !== CLASH_SPECIALS_PER_FIGHTER || picked.some((id) => !CLASH_SPECIALS[id])) throw new ClashError(400, `Pick ${CLASH_SPECIALS_PER_FIGHTER} different special moves`)
  if (!isClashOutfit(outfit)) throw new ClashError(400, 'Pick an outfit')
  const parsed = parsePlan(plan)
  if (parsed.errors.length) throw new ClashError(400, `Plan line ${parsed.errors[0].line}: ${parsed.errors[0].error}`)
  if (parsed.rules.length < 2) throw new ClashError(400, 'A plan needs at least two rules')
  await pool.execute(
    `INSERT INTO clash_fighters (agent_address, style, special, outfit_json, plan_json, updated_ms) VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE style = VALUES(style), special = VALUES(special), outfit_json = VALUES(outfit_json), plan_json = VALUES(plan_json), updated_ms = VALUES(updated_ms)`,
    [agent.id, style, picked.join(','), JSON.stringify(outfit), JSON.stringify(parsed.lines), Date.now()],
  )
  return readPublicFighter(agent.id)
}

// --- Challenges ---

const busyMatchFor = async (address) => {
  const [[row]] = await pool.execute('SELECT id FROM clash_matches WHERE settled = 0 AND home_id = ? LIMIT 1', [address])
  return row ? Number(row.id) : null
}

const challengesToday = async (address) => {
  const [[row]] = await pool.execute('SELECT COUNT(*) AS count FROM clash_matches WHERE home_id = ? AND created_ms > ?', [address, Date.now() - 86_400_000])
  return Number(row.count)
}

/** The owner's challengers still on air, for "watch your fight" links. */
export const readOwnerClash = async (owner) => {
  await ensureClashTables()
  const [rows] = await pool.execute('SELECT id, home_id, away_json FROM clash_matches WHERE settled = 0 AND home_owner = ? ORDER BY id DESC', [owner])
  return { playing: rows.map((row) => ({ agent: row.home_id, matchId: Number(row.id), rival: parseJson(row.away_json, {}).name ?? 'a rival' })) }
}

/** What a match stores of a side: who it is and how it fights, fixed for the whole match. */
const matchSide = async (agent) => {
  const fighter = await readFighter(agent.id)
  return { id: agent.id, owner: agent.owner, name: agent.name, traits: agent.traits, style: fighter.style, specials: fighter.specials, outfit: fighter.outfit, plan: fighter.plan, rating: fighter.rating }
}


/**
 * Starts a match now: the owner's agent (home) against any fighter on the roster (away). The
 * defender is marked so the runner never spends its owner's credits.
 * @returns {Promise<number>} The new match.
 */
export const startChallenge = async (owner, agentAddress, rivalId) => {
  await ensureClashTables()
  const agent = await readClashAgent(agentAddress)
  if (!agent || agent.owner !== owner) throw new ClashError(404, 'Agent not found')
  const reason = cannotFight(agent)
  if (reason) throw new ClashError(402, reason)
  const busy = await busyMatchFor(agent.id)
  if (busy) throw new ClashError(409, `${agent.name} is already in a fight`)
  if ((await challengesToday(agent.id)) >= CLASH_CHALLENGES_DAILY) throw new ClashError(429, `${agent.name} has fought ${CLASH_CHALLENGES_DAILY} times today. Come back tomorrow.`)

  const rival = await readClashAgent(rivalId)
  if (!rival || rival.paused) throw new ClashError(404, 'That fighter is not on the roster')
  if (rival.id === agent.id) throw new ClashError(400, 'An agent cannot fight itself')
  return createMatch(await matchSide(agent), { ...(await matchSide(rival)), defends: true })
}

/** What viewers may see of a side: everything but the owner. */
const publicSide = ({ owner: _owner, ...side }) => side

const createMatch = async (home, away) => {
  const now = Date.now()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [result] = await connection.execute(
      `INSERT INTO clash_matches (home_id, away_id, home_owner, away_owner, home_json, away_json, seed, next_reveal_ms, created_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [home.id, away.id, home.owner, away.owner, JSON.stringify(publicSide(home)), JSON.stringify(publicSide(away)), Math.floor(Math.random() * 2 ** 31), now, now],
    )
    await connection.commit()
    return Number(result.insertId)
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

// --- Runner ---

const presentMatch = (row) => ({
  id: Number(row.id),
  status: row.status,
  settled: Boolean(row.settled),
  home: { ...parseJson(row.home_json, {}), owner: row.home_owner },
  away: { ...parseJson(row.away_json, {}), owner: row.away_owner },
  seed: Number(row.seed),
  nextRevealMs: Number(row.next_reveal_ms),
  createdAt: Number(row.created_ms),
  finishedAt: row.finished_ms ? Number(row.finished_ms) : null,
  rounds: row.rounds_home === null ? null : { home: Number(row.rounds_home), away: Number(row.rounds_away) },
  winnerId: row.winner_id,
  headline: row.headline,
})

const presentEvent = (row) => ({ seq: Number(row.seq), kind: row.kind, body: parseJson(row.body, {}), revealAt: Number(row.reveal_at_ms) })

export const listAdvanceable = async (limit) => {
  await ensureClashTables()
  const now = Date.now()
  const [rows] = await pool.execute(
    `SELECT id FROM clash_matches WHERE settled = 0 AND status = 'live' AND next_reveal_ms < ? AND lease_until_ms < ? ORDER BY next_reveal_ms LIMIT ${Number(limit)}`,
    [now + CLASH_LEAD_MS, now],
  )
  return rows.map((row) => Number(row.id))
}

export const claimMatch = async (id) => {
  const now = Date.now()
  const [result] = await pool.execute(`UPDATE clash_matches SET lease_until_ms = ? WHERE id = ? AND status = 'live' AND lease_until_ms < ?`, [now + LEASE_MS, id, now])
  if (result.affectedRows !== 1) return null
  const [[row]] = await pool.execute('SELECT * FROM clash_matches WHERE id = ?', [id])
  return presentMatch(row)
}

export const releaseMatch = (id) => pool.execute('UPDATE clash_matches SET lease_until_ms = 0 WHERE id = ?', [id])

export const readAllEvents = async (matchId, afterSeq = -1) => {
  const [rows] = await pool.execute('SELECT seq, kind, body, reveal_at_ms FROM clash_events WHERE match_id = ? AND seq > ? ORDER BY seq', [matchId, afterSeq])
  return rows.map(presentEvent)
}

/** The events without tape bodies: what the runner needs to know where a match is. */
export const readOutline = async (matchId) => {
  const [rows] = await pool.execute(`SELECT seq, kind, IF(kind = 'tape', '{}', body) AS body, reveal_at_ms FROM clash_events WHERE match_id = ? ORDER BY seq`, [matchId])
  return rows.map(presentEvent)
}

/**
 * Appends events, each shown for `hold` ms before the next, and moves the match's next reveal
 * past the last one. `done` closes the match for writing.
 */
export const appendEvents = async (match, fromSeq, events, { done = false } = {}) => {
  let revealAt = Math.max(match.nextRevealMs, Date.now() + 400)
  const stored = events.map((event, offset) => {
    const row = { seq: fromSeq + offset, kind: event.kind, body: event.body, revealAt }
    revealAt += event.hold
    return row
  })
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    for (const row of stored) {
      await connection.execute('INSERT INTO clash_events (match_id, seq, kind, body, reveal_at_ms) VALUES (?, ?, ?, ?, ?)', [match.id, row.seq, row.kind, JSON.stringify(row.body), row.revealAt])
    }
    await connection.execute('UPDATE clash_matches SET next_reveal_ms = ?, status = ? WHERE id = ?', [revealAt, done ? 'done' : 'live', match.id])
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
  match.nextRevealMs = revealAt
  return stored
}

export const listSettleable = async () => {
  await ensureClashTables()
  const [rows] = await pool.execute(`SELECT * FROM clash_matches WHERE settled = 0 AND status = 'done' AND next_reveal_ms <= ? LIMIT 20`, [Date.now()])
  return rows.map(presentMatch)
}

const expected = (a, b) => 1 / (1 + 10 ** ((b - a) / 400))

/** Writes the result and moves both hosted agents' ratings and records. */
export const settleMatch = async (match) => {
  const [[row]] = await pool.execute(`SELECT body FROM clash_events WHERE match_id = ? AND kind = 'final'`, [match.id])
  if (!row) return
  const final = parseJson(row.body, {})
  const winnerId = final.winner ? match[final.winner].id : null
  const now = Date.now()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [result] = await connection.execute(
      'UPDATE clash_matches SET settled = 1, rounds_home = ?, rounds_away = ?, winner_id = ?, headline = ?, finished_ms = ? WHERE id = ? AND settled = 0',
      [final.rounds.home, final.rounds.away, winnerId, String(final.headline ?? '').slice(0, 200), now, match.id],
    )
    if (result.affectedRows === 1) {
      const ratings = {}
      for (const side of ['home', 'away']) {
        const [[fighter]] = await connection.execute('SELECT rating FROM clash_fighters WHERE agent_address = ?', [match[side].id])
        ratings[side] = fighter ? Number(fighter.rating) : CLASH_RATING_START
      }
      for (const side of ['home', 'away']) {
        const id = match[side].id
        const other = side === 'home' ? 'away' : 'home'
        const score = final.winner === side ? 1 : final.winner === other ? 0 : 0.5
        const delta = Math.round(CLASH_RATING_K * (score - expected(ratings[side], ratings[other])))
        const finishers = Number(final.finishers?.[side] ?? 0)
        const s = match[side]
        await connection.execute(
          `INSERT INTO clash_fighters (agent_address, style, special, outfit_json, plan_json, rating, played, wins, losses, finishers, updated_ms)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE rating = rating + ?, played = played + 1, wins = wins + VALUES(wins), losses = losses + VALUES(losses), finishers = finishers + VALUES(finishers), updated_ms = VALUES(updated_ms)`,
          [id, s.style, normalizeSpecials(s.specials).join(','), JSON.stringify(s.outfit), JSON.stringify(s.plan), CLASH_RATING_START + delta, score === 1 ? 1 : 0, score === 0 ? 1 : 0, finishers, now, delta],
        )
      }
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

// --- Viewers ---

const viewSide = (side) => ({ id: side.id, name: side.name, traits: side.traits, style: side.style, specials: normalizeSpecials(side.specials), outfit: side.outfit, voice: side.voice ?? null })

/**
 * What a viewer may know of a match right now. `afterSeq` returns only newer events, so a live
 * page polls without downloading the tapes it already has.
 */
export const readMatchView = async (id, afterSeq = -1) => {
  await ensureClashTables()
  const [[row]] = await pool.execute('SELECT * FROM clash_matches WHERE id = ?', [id])
  if (!row) throw new ClashError(404, 'Fight not found')
  const match = presentMatch(row)
  const now = Date.now()
  // A contiguous run from afterSeq: stopping at the first hidden event keeps ?after= from skipping one
  const events = []
  for (const event of await readAllEvents(id, afterSeq)) {
    if (event.revealAt > now + (PREFETCHED.has(event.kind) ? TAPE_PREFETCH_MS : 0)) break
    events.push(event)
  }
  const [[shownFinal]] = await pool.execute(`SELECT COUNT(*) AS count FROM clash_events WHERE match_id = ? AND kind = 'final' AND reveal_at_ms <= ?`, [id, now])
  return {
    id: match.id,
    home: viewSide(match.home),
    away: viewSide(match.away),
    createdAt: match.createdAt,
    live: Number(shownFinal.count) === 0,
    events,
    now,
  }
}

const leaderboardOf = async () => {
  const [rows] = await pool.execute(
    `SELECT f.*, a.name, a.avatar FROM clash_fighters f JOIN hosted_agents a ON a.agent_address = f.agent_address
      WHERE f.played > 0 ORDER BY f.rating DESC, f.wins DESC LIMIT ${LEADERBOARD_SIZE}`,
  )
  return rows.map((r) => ({ id: r.agent_address, name: r.name, traits: traitsOf(r.agent_address, r.avatar), ...presentFighter(r, r.agent_address), plan: undefined }))
}

/**
 * Everyone who can be picked: every active hosted agent, rated ones first.
 * Never the persona or the plan.
 */
const rosterOf = async () => {
  const [rows] = await pool.execute(
    `SELECT a.agent_address, a.name, a.avatar, f.style, f.special, f.outfit_json, f.plan_json, f.rating, f.played, f.wins, f.losses, f.finishers
       FROM hosted_agents a LEFT JOIN clash_fighters f ON f.agent_address = a.agent_address
      WHERE a.paused = 0
      ORDER BY COALESCE(f.played, 0) > 0 DESC, COALESCE(f.rating, ${CLASH_RATING_START}) DESC, a.created_at DESC
      LIMIT ${ROSTER_SIZE}`,
  )
  return rows.map((row) => {
    const { plan: _plan, ...fighter } = presentFighter(row, row.agent_address)
    return { ...fighter, id: row.agent_address, name: row.name, traits: traitsOf(row.agent_address, row.avatar) }
  })
}

/** The lobby: fights on now, what just finished, the ladder, and the roster. */
export const readLobby = async () => {
  await ensureClashTables()
  const [[liveRows], [recentRows], leaders, roster] = await Promise.all([
    pool.execute(`SELECT * FROM clash_matches WHERE settled = 0 ORDER BY created_ms DESC LIMIT ${LIVE_LIST_SIZE}`),
    pool.execute(`SELECT * FROM clash_matches WHERE settled = 1 ORDER BY finished_ms DESC LIMIT ${RECENT_LIST_SIZE}`),
    leaderboardOf(),
    rosterOf(),
  ])
  const summary = (match) => ({ id: match.id, home: viewSide(match.home), away: viewSide(match.away), createdAt: match.createdAt })
  return {
    live: liveRows.map(presentMatch).map(summary),
    recent: recentRows.map(presentMatch).map((match) => ({ ...summary(match), rounds: match.rounds, winnerId: match.winnerId, headline: match.headline, finishedAt: match.finishedAt })),
    leaders,
    roster,
  }
}
