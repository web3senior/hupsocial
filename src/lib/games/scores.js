/**
 * @file lib/games/scores.js
 * @description Mini game runs and leaderboards. Server-only.
 *
 * A run starts with no sign-in (anyone can play) and is timed by the server from start to finish.
 * Its score goes on the board once a signed-in wallet claims it, at the end of the game or within
 * MINI_GAME_CLAIM_MS after, so signing in after a good run still counts. Each wallet keeps its best.
 */

import { randomBytes } from 'node:crypto'
import pool from '@/lib/db'
import { normalizeAddress } from '@/lib/address'
import { MINI_GAME_BOARD_SIZE, MINI_GAME_CLAIM_MS, MINI_GAME_RULES } from '@/config/games'

export class GameError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// --- Tables ---

const TABLES = [
  `CREATE TABLE IF NOT EXISTS game_runs (
    id CHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    game VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    started_ms BIGINT UNSIGNED NOT NULL,
    finished_ms BIGINT UNSIGNED NULL,
    score INT UNSIGNED NULL,
    address VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NULL,
    PRIMARY KEY (id),
    KEY idx_game_runs_started (started_ms)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS game_scores (
    game VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    address VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    best INT UNSIGNED NOT NULL,
    plays INT UNSIGNED NOT NULL DEFAULT 1,
    best_ms BIGINT UNSIGNED NOT NULL,
    updated_ms BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (game, address),
    KEY idx_game_scores_board (game, best, best_ms)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]

let tablesReady = null

const ensureTables = () => {
  tablesReady ??= (async () => {
    for (const statement of TABLES) await pool.execute(statement)
  })().catch((error) => {
    tablesReady = null
    throw error
  })
  return tablesReady
}

const rulesFor = (game) => {
  const rules = MINI_GAME_RULES[game]
  if (!rules) throw new GameError(404, 'Game not found')
  return rules
}

// --- Runs ---

/** Starts a timed run. Old runs are swept now and then so the table stays small. */
export const startRun = async (game) => {
  rulesFor(game)
  await ensureTables()
  const id = randomBytes(12).toString('hex')
  const now = Date.now()
  await pool.execute('INSERT INTO game_runs (id, game, started_ms) VALUES (?, ?, ?)', [id, game, now])
  if (Math.random() < 0.05) await pool.execute('DELETE FROM game_runs WHERE started_ms < ?', [now - 86_400_000])
  return id
}

/** Writes a claimed score: plays always go up, best only when beaten. */
const recordScore = async (game, address, score, now) => {
  await pool.execute(
    `INSERT INTO game_scores (game, address, best, plays, best_ms, updated_ms) VALUES (?, ?, ?, 1, ?, ?)
     ON DUPLICATE KEY UPDATE plays = plays + 1,
       best_ms = IF(VALUES(best) > best, VALUES(best_ms), best_ms),
       best = GREATEST(best, VALUES(best)),
       updated_ms = VALUES(updated_ms)`,
    [game, address, score, now, now],
  )
}

/**
 * Ends a run with its score (once), and puts it on the board if `address` is signed in and nobody
 * claimed it yet.
 * @returns {Promise<{score: number, claimed: boolean, best: number|null, rank: number|null}>}
 */
export const finishRun = async (game, runId, { score, address = null }) => {
  const rules = rulesFor(game)
  await ensureTables()
  const [[run]] = await pool.execute('SELECT * FROM game_runs WHERE id = ? AND game = ?', [String(runId), game])
  if (!run) throw new GameError(404, 'This run has expired. Play again to post a score.')
  const now = Date.now()

  if (run.finished_ms === null) {
    const value = Number(score)
    if (!Number.isInteger(value) || value < 0 || value > rules.maxScore) throw new GameError(400, 'That score is not possible')
    const elapsed = now - Number(run.started_ms)
    if (elapsed > rules.maxMs + 20_000) throw new GameError(410, 'This run took too long to finish. Play again to post a score.')
    if (value * rules.minMsPerPoint > elapsed + 1000) throw new GameError(400, 'That score came in faster than the game allows')
    await pool.execute('UPDATE game_runs SET finished_ms = ?, score = ? WHERE id = ? AND finished_ms IS NULL', [now, value, run.id])
    run.finished_ms = now
    run.score = value
  }

  const finalScore = Number(run.score)
  const wallet = address ? normalizeAddress(address) : null
  let claimed = false
  if (wallet && !run.address && now - Number(run.finished_ms) <= MINI_GAME_CLAIM_MS) {
    const [result] = await pool.execute('UPDATE game_runs SET address = ? WHERE id = ? AND address IS NULL', [wallet, run.id])
    if (result.affectedRows === 1) {
      await recordScore(game, wallet, finalScore, now)
      claimed = true
    }
  }
  const mine = wallet ? await readMine(game, wallet) : null
  return { score: finalScore, claimed: claimed || (wallet !== null && run.address === wallet), best: mine?.best ?? null, rank: mine?.rank ?? null }
}

// --- Boards ---

const readMine = async (game, address) => {
  const [[row]] = await pool.execute('SELECT best, plays, best_ms FROM game_scores WHERE game = ? AND address = ?', [game, address])
  if (!row) return null
  const [[ahead]] = await pool.execute('SELECT COUNT(*) AS count FROM game_scores WHERE game = ? AND (best > ? OR (best = ? AND best_ms < ?))', [
    game,
    row.best,
    row.best,
    row.best_ms,
  ])
  return { best: Number(row.best), plays: Number(row.plays), rank: Number(ahead.count) + 1 }
}

/** The top of a game's board, ties going to whoever got there first, plus the reader's own place. */
export const readBoard = async (game, address = null) => {
  rulesFor(game)
  await ensureTables()
  const [[rows], [[total]]] = await Promise.all([
    pool.execute(`SELECT address, best, plays FROM game_scores WHERE game = ? ORDER BY best DESC, best_ms ASC LIMIT ${MINI_GAME_BOARD_SIZE}`, [game]),
    pool.execute('SELECT COUNT(*) AS players, COALESCE(SUM(plays), 0) AS plays FROM game_scores WHERE game = ?', [game]),
  ])
  return {
    top: rows.map((row) => ({ address: row.address, best: Number(row.best), plays: Number(row.plays) })),
    players: Number(total.players),
    plays: Number(total.plays),
    me: address ? await readMine(game, normalizeAddress(address)) : null,
  }
}

/** Each mini game's top score and player count, for the hub's cards. */
export const readHubStats = async () => {
  await ensureTables()
  const [rows] = await pool.execute(`SELECT game, MAX(best) AS top, COUNT(*) AS players FROM game_scores GROUP BY game`)
  return Object.fromEntries(rows.map((row) => [row.game, { top: Number(row.top), players: Number(row.players) }]))
}
