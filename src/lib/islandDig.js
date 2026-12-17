/**
 * @file lib/islandDig.js
 * @description Treasure digging on Hup Island, server side. Server-only.
 *
 * A dig is two calls, so the server times it: `startDig` checks the spot and that the wallet has a
 * dig to spend, and notes when it began; `finishDig` refuses until the wallet's shovel has had its
 * time (8 s wooden, 4 s iron, none golden or diamond), then, in one transaction, claims the spot (its
 * row is the claim, so two diggers racing for one spot can't both have it), spends a free dig or a
 * bought one, rolls what's found with a cryptographic random number (luckier with better shovels,
 * and on an owner's private spots) and adds the treasure points. Spots are today's public ones
 * (config/islandDig), an island owner's private ones, or the hidden chest a treasure map led to.
 * Every finished dig is also written to the dig log (island_dig_log): when, where, what it cost and
 * what it found, kept for good for the admin and each player's History tab. From it, the round
 * report: who dug in each dig round of the past week and who didn't (and whether the daily
 * cap was why), for everyone on the island and, in full, for the admin.
 *
 * Also here: the trading post's trades, credit for paid dig packs and shovel upgrades (from
 * lib/islandShop's order confirmations), the all-time
 * leaderboard (bragging rights, no prizes), and seasons: a LYX jackpot chest that whoever first collects all four golden jackpot
 * pieces (any dig can turn one up, one a day at most) can dig up. The pot grows with a share of dig
 * pack and shovel sales; the admin pays the winner from their own wallet.
 */

import { randomInt } from 'node:crypto'
import {
  CHEST_COINS,
  CHEST_SPOT,
  FINDS,
  FREE_DIGS,
  GOLDEN_PIECES,
  GOLDEN_PIECE_CHANCE,
  GOLDEN_PIECES_PER_DAY,
  DAILY_DIG_CAP,
  DEFAULT_POT_SHARE,
  JACKPOT_DIG_MS,
  JACKPOT_POINTS,
  JACKPOT_SPOT,
  LOOT,
  OWNER_FREE_BONUS,
  POINTS,
  PRIVATE_LUCK,
  SHOVELS,
  TRADES,
  TREASURE_KIT,
  calendarDay,
  chestSpot,
  digDay,
  digSpots,
  nextDigPeriodAt,
  findTreasure,
  privateSpotPlot,
  privateSpots,
  recentDigRounds,
  digRoundStart,
  digRoundEnd,
  weekKey,
} from '@/config/islandDig'
import { FISHING_SEASON } from '@/config/islandFish'
import { PLOTS, PLOT_RADIUS, findPlot } from '@/config/islandPlots'
import { heightAt } from '@/components/island/terrain'
import { LayoutError } from '@/lib/islandLayout'
import { fishingSeasonCatches, settleFishingSeasons } from '@/lib/islandFish'
import { COCONUT, COCONUTS_PER_PERIOD, DIG_DRAIN, DRINK_WATER, HUNGRY_DIG_MS, NEEDS_MAX, WELL_FED_RARE, needsState } from '@/config/islandNeeds'
import { coinPrice, paymentChain, readPayment } from '@/lib/onchainPayment'

// A finish may land a hair early on a slow clock; no more than this
const CLOCK_SLACK_MS = 250
// A dig left unfinished this long is stale: start again
const DIG_STALE_MS = 5 * 60 * 1000

const now = () => Math.floor(Date.now() / 1000)

/**
 * How many public and private spots a wallet has dug on the UTC calendar day of dig period `day`,
 * across all of its dig periods (chests don't count toward the cap). Kept in its own counter
 * (island_dig_counts), so an admin resetting a round's spots hands no one extra digs.
 */
async function dugToday(db, wallet, day) {
  const [[row]] = await db.execute('SELECT digs FROM island_dig_counts WHERE dig_date = ? AND wallet_address = ?', [calendarDay(day), wallet])
  return Number(row?.digs) || 0
}

const CAP_MESSAGE = `You've dug ${DAILY_DIG_CAP} times today, the most anyone can. More at midnight UTC, and any digs you bought keep.`

// --- Who's digging ---

/** The islands a wallet owns, by id, with their tiers. */
async function ownedPlots(db, wallet) {
  const [rows] = await db.execute('SELECT plot_id FROM island_plots WHERE owner_address = ?', [wallet])
  return rows.map((row) => findPlot(row.plot_id)).filter(Boolean)
}

/**
 * A digger's counts as the browser shows them: free digs today (owners get more), digs, coins,
 * shovel, and food and water (config/islandNeeds.js) with the coconuts left to
 * shake down this dig period.
 */
function shapeDigger(row, day, plots) {
  const bonus = Math.max(0, ...plots.map((plot) => OWNER_FREE_BONUS[plot.tier] || 0))
  const daily = FREE_DIGS + bonus
  const food = row?.food === undefined || row?.food === null ? NEEDS_MAX : Number(row.food)
  const water = row?.water === undefined || row?.water === null ? NEEDS_MAX : Number(row.water)
  return {
    coins: Number(row?.coins) || 0,
    shovels: Number(row?.shovels) || 0,
    free: row?.free_day === day ? Math.max(0, daily - Number(row.free_used)) : daily,
    daily,
    // Owners dig with at least an iron shovel
    level: Math.max(Number(row?.shovel_level) || 0, plots.length ? 1 : 0),
    food,
    water,
    ...needsState(food, water),
    coconutsLeft: Math.max(0, COCONUTS_PER_PERIOD - (row?.snack_day === day ? Number(row.coconuts_used) || 0 : 0)),
  }
}

/** How long a dig takes: the shovel's time, a few seconds more when hungry; the jackpot is the same for everyone. */
const digTime = (kind, counts) => (kind === 'jackpot' ? JACKPOT_DIG_MS : SHOVELS[counts.level].digMs + (counts.hungry ? HUNGRY_DIG_MS : 0))

/** Rolls one dig, with the shovel's luck (and a private spot's, and being well fed): `{ coins }` or `{ find }`. */
function rollLoot(shovel, extraLegendary = 1, extraRare = 1) {
  const weights = LOOT.map((entry) => {
    if (entry.legendary) return entry.weight * shovel.legendary * extraLegendary
    if (entry.find && FINDS[entry.find].rarity === 'rare') return entry.weight * shovel.rare * extraRare
    return entry.weight
  })
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let roll = randomInt(Math.round(total * 100)) / 100
  const index = weights.findIndex((weight) => (roll -= weight) < 0)
  const entry = LOOT[index === -1 ? 0 : index]
  if (entry.coins) return { coins: randomInt(entry.coins[0], entry.coins[1] + 1) }
  if (entry.legendary) return { find: TREASURE_KIT[randomInt(TREASURE_KIT.length)].id }
  return { find: entry.find }
}

/** Treasure points for a haul: a point a coin, plus bonuses for rare and legendary finds. */
const pointsFor = ({ coins, finds }) =>
  coins + finds.reduce((sum, id) => sum + (FINDS[id].rarity === 'legendary' ? POINTS.legendary : FINDS[id].rarity === 'rare' ? POINTS.rare : 0), 0)

async function addPoints(connection, wallet, points) {
  if (points <= 0) return
  await connection.execute(
    'INSERT INTO island_points (week, wallet_address, points) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE points = points + VALUES(points)',
    [weekKey(), wallet, points],
  )
}

async function addFind(connection, wallet, find, quantity = 1) {
  await connection.execute(
    'INSERT INTO island_finds (wallet_address, find_id, quantity) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)',
    [wallet, find, quantity],
  )
}

// --- Seasons ---

/** The season running now (or the last one to start, to show its winner), or null. */
async function currentSeason(db) {
  const [[row]] = await db.execute('SELECT * FROM island_seasons WHERE starts_at <= ? ORDER BY starts_at DESC, id DESC LIMIT 1', [now()])
  return row ?? null
}

const seasonActive = (season) => Boolean(season && !season.winner && Number(season.ends_at) > now())

/**
 * Whether `season` is a golden-pieces jackpot season still running: the kind digging feeds. A
 * fishing season (lib/islandFish.js) is won by the longest fish instead, so no pieces drop in it.
 */
const jackpotActive = (season) => seasonActive(season) && (season.kind ?? 'jackpot') !== FISHING_SEASON

/** Where a season's jackpot chest lies: on its secret mini island, by the sand rim. */
function jackpotSpot(plotId) {
  const plot = PLOTS[plotId - 1]
  if (!plot) return null
  const angle = (plotId * 2.4 + Math.PI) % (Math.PI * 2)
  const x = plot.x + Math.cos(angle) * (PLOT_RADIUS - 2.5)
  const z = plot.z + Math.sin(angle) * (PLOT_RADIUS - 2.5)
  return { i: JACKPOT_SPOT, plot: plotId, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, y: heightAt(x, z) }
}

// Every open island polls its dig state every few seconds: the season's totals are counted at most
// this often per season, not on every poll
const PROGRESS_TTL_MS = 15_000
const progressCache = new Map()

/**
 * A season's public progress, the same for everyone, so players can see golden pieces really
 * turning up: `{ found, hunters, holding: [one, two, three, four] }`, where `holding[n - 1]` is how
 * many hunters hold exactly n pieces.
 */
async function seasonProgress(db, seasonId) {
  const cached = progressCache.get(seasonId)
  if (cached && Date.now() - cached.at < PROGRESS_TTL_MS) return cached.progress
  const [rows] = await db.execute('SELECT COUNT(*) AS n FROM island_season_pieces WHERE season_id = ? GROUP BY wallet_address', [seasonId])
  const holding = [0, 0, 0, 0]
  let found = 0
  for (const row of rows) {
    const n = Math.min(GOLDEN_PIECES.length, Number(row.n))
    found += n
    if (n > 0) holding[n - 1] += 1
  }
  const progress = { found, hunters: rows.length, holding }
  if (progressCache.size > 8) progressCache.clear()
  progressCache.set(seasonId, { at: Date.now(), progress })
  return progress
}

/**
 * A jackpot season as the browser sees it: the chest only for someone holding all four golden
 * pieces. A fishing season is lib/islandFish's to show, so digging sees none.
 */
async function shapeSeason(db, season, wallet) {
  if (!season || season.kind === FISHING_SEASON) return null
  let pieces = []
  if (wallet) {
    const [rows] = await db.execute('SELECT piece FROM island_season_pieces WHERE season_id = ? AND wallet_address = ?', [season.id, wallet])
    pieces = rows.map((row) => row.piece)
  }
  const active = jackpotActive(season)
  return {
    id: season.id,
    name: season.name,
    jackpotLyx: Number(season.jackpot_lyx) + Number(season.pot_added_lyx || 0),
    potShare: Number(season.pot_share ?? 0),
    endsAt: Number(season.ends_at) * 1000,
    active,
    winner: season.winner ?? null,
    paid: Boolean(season.paid_tx),
    pieces,
    chest: active && pieces.length === GOLDEN_PIECES.length ? jackpotSpot(Number(season.chest_plot)) : null,
    progress: await seasonProgress(db, season.id),
  }
}

// --- Reads ---

/**
 * Today's public spots with which are dug, and, for a signed-in wallet, its counts, shovel, finds,
 * private spots and any hidden chest.
 * @param {string|null} wallet lowercase address, or null for a visitor who isn't signed in
 */
export async function readDigState(db, wallet) {
  const day = digDay()
  const [dug] = await db.execute('SELECT spot FROM island_dug WHERE dig_day = ?', [day])
  const taken = new Set(dug.map((row) => Number(row.spot)))
  const state = { day, spots: digSpots(day).map((spot) => ({ ...spot, dug: taken.has(spot.i) })), me: null, season: await shapeSeason(db, await currentSeason(db), wallet) }
  if (!wallet) return state
  const [[[digger]], [finds], plots] = await Promise.all([
    db.execute('SELECT * FROM island_diggers WHERE wallet_address = ?', [wallet]),
    db.execute('SELECT find_id, quantity FROM island_finds WHERE wallet_address = ? AND quantity > 0', [wallet]),
    ownedPlots(db, wallet),
  ])
  state.me = {
    ...shapeDigger(digger, day, plots),
    dugToday: await dugToday(db, wallet, day),
    cap: DAILY_DIG_CAP,
    finds: Object.fromEntries(finds.map((row) => [row.find_id, Number(row.quantity)])),
    privateSpots: plots.flatMap((plot) => privateSpots(plot.id, day)).map((spot) => ({ ...spot, dug: taken.has(spot.i) })),
    chest: digger?.chest_plot ? chestSpot(Number(digger.chest_plot)) : null,
  }
  return state
}

// --- Digging ---

/** Whether `spot` is one this wallet may dig today (and whether it's private or the chest). */
async function checkSpot(db, wallet, spot, day) {
  if (spot === JACKPOT_SPOT) {
    const season = await currentSeason(db)
    if (!jackpotActive(season)) throw new LayoutError(season?.winner ? 'This season’s jackpot has been found!' : 'No jackpot is out right now', 409)
    const [[held]] = await db.execute('SELECT COUNT(*) AS n FROM island_season_pieces WHERE season_id = ? AND wallet_address = ?', [season.id, wallet])
    if (Number(held.n) < GOLDEN_PIECES.length) throw new LayoutError('Find all four golden jackpot pieces first', 403)
    return { kind: 'jackpot', season }
  }
  if (spot === CHEST_SPOT) {
    const [[row]] = await db.execute('SELECT chest_plot FROM island_diggers WHERE wallet_address = ?', [wallet])
    if (!row?.chest_plot) throw new LayoutError('You have no treasure map out. Trade 4 map pieces at the trading post.')
    return { kind: 'chest' }
  }
  const plotId = privateSpotPlot(spot)
  if (plotId !== null) {
    const [[owner]] = await db.execute('SELECT owner_address FROM island_plots WHERE plot_id = ?', [plotId])
    if (owner?.owner_address !== wallet || !privateSpots(plotId, day).some((entry) => entry.i === spot)) throw new LayoutError('That spot is only for its island’s owner', 403)
    return { kind: 'private' }
  }
  if (!Number.isInteger(spot) || !digSpots(day)[spot]) throw new LayoutError('That spot is not out today')
  return { kind: 'public' }
}

/**
 * Starts digging `spot`: the server notes when, and finishDig waits out the shovel's dig time.
 * @returns {Promise<{ ms: number }>} how long the dig takes
 */
export async function startDig(db, wallet, spot) {
  const day = digDay()
  const { kind } = await checkSpot(db, wallet, spot, day)
  if (kind !== 'chest' && kind !== 'jackpot') {
    const [[dug]] = await db.execute('SELECT spot FROM island_dug WHERE dig_day = ? AND spot = ?', [day, spot])
    if (dug) throw new LayoutError('Someone already dug here. Find another sparkle!', 409)
  }
  await db.execute('INSERT IGNORE INTO island_diggers (wallet_address) VALUES (?)', [wallet])
  const [[row]] = await db.execute('SELECT * FROM island_diggers WHERE wallet_address = ?', [wallet])
  const counts = shapeDigger(row, day, await ownedPlots(db, wallet))
  if (kind !== 'chest' && kind !== 'jackpot' && counts.free < 1 && counts.shovels < 1) throw new LayoutError('You are out of digs for today. Get more to keep digging.', 402)
  if (kind !== 'chest' && kind !== 'jackpot' && (await dugToday(db, wallet, day)) >= DAILY_DIG_CAP) throw new LayoutError(CAP_MESSAGE, 429)
  await db.execute('UPDATE island_diggers SET dig_spot = ?, dig_started_ms = ? WHERE wallet_address = ?', [spot, Date.now(), wallet])
  // The jackpot takes everyone the same time: a faster shovel (or a full belly) can't buy the race
  return { ms: digTime(kind, counts) }
}

/**
 * Finishes a dig begun with startDig, once the shovel's time is up: claims the spot, spends a dig
 * and grants what's found (twice over with a diamond shovel).
 * @returns {Promise<{ loot: { coins: number, finds: string[], chest: boolean, points: number }, me: object, spots: object[] }>}
 */
export async function finishDig(db, wallet, spot) {
  const day = digDay()
  const { kind, season: jackpotSeason } = await checkSpot(db, wallet, spot, day)
  const plots = await ownedPlots(db, wallet)
  const loot = { coins: 0, finds: [], chest: kind === 'chest', points: 0, goldenPiece: null, jackpot: null }
  // What the dig cost, for the log: a free dig, a bought one, or nothing (chests and the jackpot)
  let paidWith = null
  // Golden jackpot pieces can turn up in any dig (not a chest), while a season runs
  const season = kind === 'public' || kind === 'private' ? await currentSeason(db) : null

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [[row]] = await connection.execute('SELECT * FROM island_diggers WHERE wallet_address = ? FOR UPDATE', [wallet])
    if (!row || Number(row.dig_spot) !== spot || row.dig_spot === null) throw new LayoutError('Start digging first', 409)
    const counts = shapeDigger(row, day, plots)
    const shovel = SHOVELS[counts.level]
    const elapsed = Date.now() - Number(row.dig_started_ms)
    if (elapsed > DIG_STALE_MS) throw new LayoutError('That dig went cold. Start again.', 409)
    if (elapsed + CLOCK_SLACK_MS < digTime(kind, counts)) throw new LayoutError('Keep digging…', 425)

    if (kind === 'jackpot') {
      // First to finish wins: the season row is the claim
      const [won] = await connection.execute('UPDATE island_seasons SET winner = ?, won_at = ?, won_dig_started_ms = ? WHERE id = ? AND winner IS NULL AND ends_at > ?', [wallet, now(), Number(row.dig_started_ms), jackpotSeason.id, now()])
      if (!won.affectedRows) throw new LayoutError('Someone dug up the jackpot first!', 409)
      loot.jackpot = Number(jackpotSeason.jackpot_lyx) + Number(jackpotSeason.pot_added_lyx || 0)
      loot.points = JACKPOT_POINTS
      await connection.execute('UPDATE island_diggers SET dig_spot = NULL WHERE wallet_address = ?', [wallet])
    } else if (kind === 'chest') {
      // A hidden chest: coins and a legendary, no dig spent, and the map is used up
      loot.coins = CHEST_COINS
      loot.finds.push(TREASURE_KIT[randomInt(TREASURE_KIT.length)].id)
      loot.points = pointsFor(loot) + POINTS.chest
      await connection.execute('UPDATE island_diggers SET coins = coins + ?, chest_plot = NULL, dig_spot = NULL WHERE wallet_address = ?', [loot.coins, wallet])
    } else {
      const useFree = counts.free > 0
      if (!useFree && counts.shovels < 1) throw new LayoutError('You are out of digs for today. Get more to keep digging.', 402)
      paidWith = useFree ? 'free' : 'bought'
      // Checked again inside the transaction, so digs racing from two tabs can't pass the cap
      if ((await dugToday(connection, wallet, day)) >= DAILY_DIG_CAP) throw new LayoutError(CAP_MESSAGE, 429)
      // A golden jackpot piece: any dig can turn one up, at most one a player a day
      if (jackpotActive(season) && randomInt(10000) < GOLDEN_PIECE_CHANCE * 10000) {
        const [held] = await connection.execute('SELECT piece, dig_day FROM island_season_pieces WHERE season_id = ? AND wallet_address = ?', [season.id, wallet])
        // One a calendar day, across all of its dig periods
        const today = held.filter((entry) => calendarDay(entry.dig_day ?? '') === calendarDay(day)).length
        const missing = GOLDEN_PIECES.filter((piece) => !held.some((entry) => entry.piece === piece.id))
        if (missing.length && today < GOLDEN_PIECES_PER_DAY) {
          const piece = missing[randomInt(missing.length)]
          await connection.execute('INSERT IGNORE INTO island_season_pieces (season_id, wallet_address, piece, found_at, dig_day, spot, source) VALUES (?, ?, ?, ?, ?, ?, ?)', [
            season.id,
            wallet,
            piece.id,
            now(),
            day,
            spot,
            useFree ? 'free' : 'bought',
          ])
          loot.goldenPiece = piece.id
          progressCache.delete(season.id)
          loot.goldenCount = held.length + 1
        }
      }
      for (let roll = 0; roll < (shovel.double ? 2 : 1); roll++) {
        const result = rollLoot(shovel, kind === 'private' ? PRIVATE_LUCK : 1, counts.wellFed ? WELL_FED_RARE : 1)
        if (result.coins) loot.coins += result.coins
        else loot.finds.push(result.find)
      }
      loot.points = pointsFor(loot)
      try {
        await connection.execute('INSERT INTO island_dug (dig_day, spot, wallet_address, find_id, dug_at) VALUES (?, ?, ?, ?, ?)', [day, spot, wallet, loot.finds[0] || 'coins', now()])
      } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY') throw new LayoutError('Someone just dug here first. Find another sparkle!', 409)
        throw error
      }
      // Toward today's cap
      await connection.execute('INSERT INTO island_dig_counts (dig_date, wallet_address, digs) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE digs = digs + 1', [calendarDay(day), wallet])
      await connection.execute(
        `UPDATE island_diggers SET
          coins = coins + ?,
          shovels = shovels - ?,
          free_used = IF(free_day = ?, free_used, 0) + ?,
          free_day = ?,
          food = IF(food > ?, food - ?, 0),
          water = IF(water > ?, water - ?, 0),
          dig_spot = NULL
        WHERE wallet_address = ?`,
        [loot.coins, useFree ? 0 : 1, day, useFree ? 1 : 0, day, DIG_DRAIN.food, DIG_DRAIN.food, DIG_DRAIN.water, DIG_DRAIN.water, wallet],
      )
    }
    for (const find of loot.finds) await addFind(connection, wallet, find)
    await addPoints(connection, wallet, loot.points)
    await logDig(connection, { wallet, day, spot, kind, paidWith, level: counts.level, loot, startedMs: Number(row.dig_started_ms) })
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
  const state = await readDigState(db, wallet)
  return { loot, me: state.me, spots: state.spots, season: state.season }
}

// --- The dig log ---

// Lock errors abort the whole transaction, so a dig that hit one must fail rather than look saved
const LOCK_ERRORS = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'])

/**
 * Notes a finished dig in island_dig_log, inside finishDig's transaction. The log is a record, not
 * the claim: if its insert fails (say the table isn't migrated yet) the dig still counts, since
 * InnoDB rolls back only the failed statement.
 */
async function logDig(connection, { wallet, day, spot, kind, paidWith, level, loot, startedMs }) {
  try {
    await connection.execute(
      'INSERT INTO island_dig_log (wallet_address, dig_day, spot, kind, paid_with, shovel_level, coins, finds, golden_piece, points, started_ms, dug_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [wallet, day, spot, kind, paidWith, level, loot.coins, loot.finds.join(','), loot.goldenPiece, loot.points, startedMs || null, now()],
    )
  } catch (error) {
    if (LOCK_ERRORS.has(error?.code)) throw error
    console.warn('[island dig log]:', error?.message)
  }
}

/** A log row as the browser shows it. `paidWith`, `level`, `coins` and `points` are null on rows from before the log. */
const shapeLogEntry = (row) => {
  const number = (value) => (value === null || value === undefined ? null : Number(value))
  return {
    id: Number(row.id),
    wallet: row.wallet_address,
    day: row.dig_day,
    spot: Number(row.spot),
    kind: row.kind,
    plot: row.kind === 'private' ? privateSpotPlot(Number(row.spot)) : null,
    paidWith: row.paid_with,
    level: number(row.shovel_level),
    coins: number(row.coins),
    finds: row.finds ? row.finds.split(',') : [],
    goldenPiece: row.golden_piece,
    points: number(row.points),
    startedAt: number(row.started_ms) || null,
    at: Number(row.dug_at) * 1000,
  }
}

/**
 * The newest digs, one wallet's or everyone's.
 * @param {{ wallet?: string|null, limit?: number }} options
 */
export async function readDigLog(db, { wallet = null, limit = 50 } = {}) {
  // Clamped to a whole number, so it can sit in the SQL (a prepared LIMIT ? trips some MySQL versions)
  const size = Math.min(200, Math.max(1, Math.floor(Number(limit)) || 50))
  const [rows] = wallet
    ? await db.execute(`SELECT * FROM island_dig_log WHERE wallet_address = ? ORDER BY id DESC LIMIT ${size}`, [wallet])
    : await db.execute(`SELECT * FROM island_dig_log ORDER BY id DESC LIMIT ${size}`)
  return rows.map(shapeLogEntry)
}

// Digs on one page of the admin's log of everyone's digs
const LOG_PAGE_SIZE = 50

/**
 * One page of everyone's digs for the admin, newest first, with how many pages there are.
 * @param {number} page From 1; past the last page reads as the last.
 */
export async function readDigLogPage(db, page = 1) {
  const [[{ total }]] = await db.execute('SELECT COUNT(*) AS total FROM island_dig_log')
  const pages = Math.max(1, Math.ceil(Number(total) / LOG_PAGE_SIZE))
  const current = Math.min(pages, Math.max(1, Math.floor(Number(page)) || 1))
  // Whole numbers in the SQL, as in readDigLog
  const [rows] = await db.execute(`SELECT * FROM island_dig_log ORDER BY id DESC LIMIT ${LOG_PAGE_SIZE} OFFSET ${(current - 1) * LOG_PAGE_SIZE}`)
  return { entries: rows.map(shapeLogEntry), page: current, pages, total: Number(total) }
}

// --- The trading post ---

/** How many of each legendary find stand on a wallet's islands. */
async function placedTreasures(db, wallet) {
  const [rows] = await db.execute('SELECT l.objects FROM island_layouts l JOIN island_plots p ON p.plot_id = l.plot_id WHERE p.owner_address = ?', [wallet])
  const placed = new Map()
  for (const object of rows.flatMap((row) => JSON.parse(row.objects))) if (findTreasure(object.item)) placed.set(object.item, (placed.get(object.item) || 0) + 1)
  return placed
}

/**
 * Makes a trade at the trading post.
 * @param {string} tradeId one of config/islandDig's TRADES
 * @param {string} [item] for selling a legendary: which one
 */
export async function makeTrade(db, wallet, tradeId, item) {
  const trade = TRADES.find((entry) => entry.id === tradeId)
  if (!trade) throw new LayoutError('That trade is not on offer')
  const plots = await ownedPlots(db, wallet)
  const placed = tradeId === 'sell-legendary' ? await placedTreasures(db, wallet) : null

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    await connection.execute('INSERT IGNORE INTO island_diggers (wallet_address) VALUES (?)', [wallet])
    const [[row]] = await connection.execute('SELECT * FROM island_diggers WHERE wallet_address = ? FOR UPDATE', [wallet])
    const [finds] = await connection.execute('SELECT find_id, quantity FROM island_finds WHERE wallet_address = ? FOR UPDATE', [wallet])
    const held = new Map(finds.map((entry) => [entry.find_id, Number(entry.quantity)]))
    const level = shapeDigger(row, digDay(), plots).level
    const spend = async (find, quantity) => {
      if ((held.get(find) || 0) < quantity) throw new LayoutError(`You need ${quantity} ${FINDS[find].name.toLowerCase()}${quantity > 1 ? 's' : ''} for that`, 402)
      await connection.execute('UPDATE island_finds SET quantity = quantity - ? WHERE wallet_address = ? AND find_id = ?', [quantity, wallet, find])
    }

    if (trade.id === 'shells-dig') {
      await spend('shell', trade.give.shell)
      await connection.execute('UPDATE island_diggers SET shovels = shovels + 1 WHERE wallet_address = ?', [wallet])
    } else if (trade.id === 'coins-dig' || trade.id === 'coins-digs') {
      if (Number(row.coins) < trade.give.coins) throw new LayoutError(`You need ${trade.give.coins} coins for that`, 402)
      await connection.execute('UPDATE island_diggers SET coins = coins - ?, shovels = shovels + ? WHERE wallet_address = ?', [trade.give.coins, trade.digs, wallet])
    } else if (trade.id === 'iron' || trade.id === 'golden') {
      if (level >= trade.shovel) throw new LayoutError('Your shovel is already as good as that')
      if (trade.give.coins) {
        if (Number(row.coins) < trade.give.coins) throw new LayoutError(`You need ${trade.give.coins} coins for that`, 402)
        await connection.execute('UPDATE island_diggers SET coins = coins - ? WHERE wallet_address = ?', [trade.give.coins, wallet])
      } else {
        await spend('gem', trade.give.gem)
      }
      await connection.execute('UPDATE island_diggers SET shovel_level = GREATEST(shovel_level, ?) WHERE wallet_address = ?', [trade.shovel, wallet])
    } else if (trade.id === 'chest-map') {
      if (row.chest_plot) throw new LayoutError('You already have a treasure map out. Dig up that chest first!')
      await spend('map-piece', trade.give['map-piece'])
      await connection.execute('UPDATE island_diggers SET chest_plot = ? WHERE wallet_address = ?', [PLOTS[randomInt(PLOTS.length)].id, wallet])
    } else if (trade.id === 'sell-legendary') {
      const treasure = findTreasure(item)
      if (!treasure) throw new LayoutError('Choose which legendary find to sell')
      if ((held.get(item) || 0) - (placed.get(item) || 0) < 1) throw new LayoutError(`Every ${treasure.name} you hold stands on your islands. Take one down first.`)
      await spend(item, 1)
      await connection.execute('UPDATE island_diggers SET coins = coins + ? WHERE wallet_address = ?', [trade.coins, wallet])
      await addPoints(connection, wallet, trade.coins)
    } else if (trade.food || trade.water) {
      // One of Pete's snacks (config/islandNeeds.js): coins for food and water
      if (Number(row.coins) < trade.give.coins) throw new LayoutError(`You need ${trade.give.coins} coins for that`, 402)
      await connection.execute('UPDATE island_diggers SET coins = coins - ?, food = LEAST(food + ?, ?), water = LEAST(water + ?, ?) WHERE wallet_address = ?', [
        trade.give.coins,
        trade.food,
        NEEDS_MAX,
        trade.water,
        NEEDS_MAX,
        wallet,
      ])
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
  return (await readDigState(db, wallet)).me
}

/**
 * Food and water from the island itself (config/islandNeeds.js): a drink at the waterfall's pool or
 * its stream (free, any time), or a coconut shaken from a palm (free, a few each dig period). Where
 * you stand is the browser's word, as at the trading post: a free drink is all it could fake.
 * @param {'drink'|'coconut'} source
 * @returns {Promise<object>} your counts afterwards (readDigState's `me`)
 */
export async function refillNeeds(db, wallet, source) {
  if (source !== 'drink' && source !== 'coconut') throw new LayoutError('Drink or shake a palm')
  const plots = await ownedPlots(db, wallet)
  const day = digDay()
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    await connection.execute('INSERT IGNORE INTO island_diggers (wallet_address) VALUES (?)', [wallet])
    const [[row]] = await connection.execute('SELECT * FROM island_diggers WHERE wallet_address = ? FOR UPDATE', [wallet])
    const counts = shapeDigger(row, day, plots)
    if (source === 'drink') {
      // Water is free and unlimited: drink whenever you like, even when full (the meter just stays topped up)
      await connection.execute('UPDATE island_diggers SET water = LEAST(water + ?, ?) WHERE wallet_address = ?', [DRINK_WATER, NEEDS_MAX, wallet])
    } else {
      if (counts.coconutsLeft < 1) throw new LayoutError(`You’ve had your ${COCONUTS_PER_PERIOD} coconuts for now. More come with the next dig spots, or Pete sells snacks.`, 429)
      await connection.execute(
        'UPDATE island_diggers SET food = LEAST(food + ?, ?), water = LEAST(water + ?, ?), coconuts_used = IF(snack_day = ?, coconuts_used, 0) + 1, snack_day = ? WHERE wallet_address = ?',
        [COCONUT.food, NEEDS_MAX, COCONUT.water, NEEDS_MAX, day, day, wallet],
      )
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
  return (await readDigState(db, wallet)).me
}

// --- Paid digs and shovels (credited from lib/islandShop's confirmed orders) ---

/** Credits a paid dig pack. */
export async function creditShovels(connection, wallet, digs) {
  await connection.execute(
    'INSERT INTO island_diggers (wallet_address, shovels) VALUES (?, ?) ON DUPLICATE KEY UPDATE shovels = shovels + VALUES(shovels)',
    [wallet, digs],
  )
}

/** Raises a wallet's shovel to `level` (never lowers it). */
export async function creditShovelLevel(connection, wallet, level) {
  await connection.execute(
    'INSERT INTO island_diggers (wallet_address, shovel_level) VALUES (?, ?) ON DUPLICATE KEY UPDATE shovel_level = GREATEST(shovel_level, VALUES(shovel_level))',
    [wallet, level],
  )
}

/** How many diamond shovels exist (they're limited). */
export async function diamondCount(db) {
  const [[row]] = await db.execute('SELECT COUNT(*) AS n FROM island_diggers WHERE shovel_level >= 3')
  return Number(row.n)
}

/** A wallet's current shovel level (owners at least iron). */
export async function shovelLevel(db, wallet) {
  const [[row]] = await db.execute('SELECT shovel_level FROM island_diggers WHERE wallet_address = ?', [wallet])
  return shapeDigger(row, digDay(), await ownedPlots(db, wallet)).level
}

/** How many of each legendary find a wallet holds, for checking what its islands may show. */
export async function treasureCounts(db, wallet) {
  const [rows] = await db.execute('SELECT find_id, quantity FROM island_finds WHERE wallet_address = ?', [wallet])
  return new Map(rows.filter((row) => FINDS[row.find_id]?.footprint).map((row) => [row.find_id, Number(row.quantity)]))
}

// --- The leaderboard ---

/**
 * The all-time treasure board: everyone's points from every week added up, the top twenty, the
 * wallet's own rank and the points of the hunter just above it (`next`, null at #1: what you need
 * to pass them), and the champion (the board's #1, who wears the crown on the island). Bragging
 * rights only: nothing is paid out for a place on it.
 * @returns {Promise<{ top: Array<{ wallet: string, points: number }>, me: { rank: number|null, points: number, next: number|null }|null, champion: string|null }>}
 */
export async function readLeaderboard(db, wallet) {
  const [top] = await db.execute(
    'SELECT wallet_address, SUM(points) AS points FROM island_points GROUP BY wallet_address HAVING points > 0 ORDER BY points DESC, wallet_address LIMIT 20',
  )
  let me = null
  if (wallet) {
    const [[mine]] = await db.execute('SELECT COALESCE(SUM(points), 0) AS points FROM island_points WHERE wallet_address = ?', [wallet])
    const points = Number(mine?.points ?? 0)
    // The fewest points anyone ahead of you has: the next place up
    const [[above]] = await db.execute(
      'SELECT MIN(total) AS points FROM (SELECT SUM(points) AS total FROM island_points GROUP BY wallet_address) AS board WHERE total > ?',
      [points],
    )
    me = { rank: null, points, next: above?.points == null ? null : Number(above.points) }
    if (points > 0) {
      const [[ahead]] = await db.execute(
        'SELECT COUNT(*) AS n FROM (SELECT wallet_address, SUM(points) AS total FROM island_points GROUP BY wallet_address) AS board WHERE total > ? OR (total = ? AND wallet_address < ?)',
        [points, points, wallet],
      )
      me.rank = Number(ahead.n) + 1
    }
  }
  return { top: top.map((row) => ({ wallet: row.wallet_address, points: Number(row.points) })), me, champion: top[0]?.wallet_address ?? null }
}

/** The round now, for the admin page: its period, when it ends, and how many of its spots are dug. */
export async function digRound(db) {
  const day = digDay()
  const [[row]] = await db.execute('SELECT COUNT(*) AS n FROM island_dug WHERE dig_day = ?', [day])
  return { period: day, endsAt: nextDigPeriodAt(), dug: Number(row?.n) || 0, spots: digSpots(day).length }
}

/**
 * Brings back every spot dug this round (public and private), in the same places. The daily cap
 * counts on its own counter, so nobody gets extra digs from it; what was found stays found.
 */
export async function resetDigRound(db) {
  const day = digDay()
  const [result] = await db.execute('DELETE FROM island_dug WHERE dig_day = ?', [day])
  return { period: day, restored: result.affectedRows }
}

/** A wallet address the admin typed, lowercased, or an error asking for one. */
function adminWallet(address) {
  const wallet = String(address || '').trim().toLowerCase()
  if (!/^0x[0-9a-f]{40}$/.test(wallet)) throw new LayoutError('Enter a wallet address (0x…)')
  return wallet
}

/**
 * One player's digging as the admin sees it: their counts now (the same the island shows them),
 * which round their free digs were last spent in, their daily totals for two weeks and their last
 * 200 digs. For answering "where are my digs?".
 */
export async function diggerReport(db, address) {
  const wallet = adminWallet(address)
  const rounds = recentDigRounds()
  const since = Math.floor(digRoundStart(rounds.at(-1)) / 1000)
  const [state, entries, [[row]], [days], [perRound]] = await Promise.all([
    readDigState(db, wallet),
    readDigLog(db, { wallet, limit: 200 }),
    db.execute('SELECT free_day, free_used FROM island_diggers WHERE wallet_address = ?', [wallet]),
    db.execute('SELECT dig_date, digs FROM island_dig_counts WHERE wallet_address = ? ORDER BY dig_date DESC LIMIT 14', [wallet]),
    db.execute(`SELECT dig_day, ${ROUND_SUMS} FROM island_dig_log WHERE wallet_address = ? AND dug_at >= ? GROUP BY dig_day`, [wallet, since]),
  ])
  const byRound = new Map(perRound.map((entry) => [entry.dig_day, entry]))
  const byDay = new Map(days.map((day) => [day.dig_date, Number(day.digs)]))
  return {
    wallet,
    known: Boolean(row),
    period: state.day,
    nextFreeAt: nextDigPeriodAt(),
    me: state.me,
    freeDay: row?.free_day || null,
    freeUsed: Number(row?.free_used) || 0,
    days: days.map((day) => ({ date: day.dig_date, digs: Number(day.digs) })),
    // Every round of the week, dug in or not, with that UTC day's count toward the cap
    rounds: rounds.map((round) => ({
      round,
      start: digRoundStart(round),
      ...shapeRoundSums(byRound.get(round), true),
      dayDigs: byDay.get(calendarDay(round)) ?? 0,
    })),
    lastAt: entries[0]?.at ?? null,
    lastRound: entries[0]?.day ?? null,
    entries,
  }
}

// --- Rounds: who dug in each dig period ---

// The most players one round lists, dug or not
const ROUND_ROWS = 300
// What a group of logged digs adds up to (chests don't count toward the cap, so they're apart)
const ROUND_SUMS = `COUNT(*) AS digs, SUM(paid_with = 'free') AS free, SUM(paid_with = 'bought') AS bought,
  SUM(kind IN ('chest', 'jackpot')) AS chests, COALESCE(SUM(points), 0) AS points, MIN(dug_at) AS first_at, MAX(dug_at) AS last_at`

/** One wallet's sums in one round, as the browser shows them (all zero for a round they skipped). */
function shapeRoundSums(row, full) {
  const sums = {
    digs: Number(row?.digs) || 0,
    points: Number(row?.points) || 0,
    firstAt: row?.first_at ? Number(row.first_at) * 1000 : null,
    lastAt: row?.last_at ? Number(row.last_at) * 1000 : null,
  }
  if (full) Object.assign(sums, { free: Number(row?.free) || 0, bought: Number(row?.bought) || 0, chests: Number(row?.chests) || 0 })
  return sums
}

/**
 * Who dug in one dig round and who didn't. `dug`: everyone with a dig logged in it, most digs
 * first. `missed`: everyone who had dug by the time it ended (within the week shown) but not in it,
 * latest first, with their last dig before it and `capped` when that UTC day's earlier round had
 * already used up their daily cap (the reason they couldn't). `rounds`: the week's rounds, newest
 * first, each with how many dug and how many digs. `full` (the admin) adds free, bought and chest
 * digs and each wallet's count toward that day's cap (`dayDigs`, island_dig_counts).
 * @param {string} round 'YYYYMMDD-n', or anything else for the round now
 */
export async function readRoundReport(db, round, { full = false } = {}) {
  const rounds = recentDigRounds()
  const chosen = rounds.includes(round) ? round : rounds[0]
  const since = Math.floor(digRoundStart(rounds.at(-1)) / 1000)
  const start = Math.floor(digRoundStart(chosen) / 1000)
  const end = Math.floor(digRoundEnd(chosen) / 1000)
  // The UTC day's start: digs between it and the round count toward the same day's cap
  const dayStart = Math.floor(digRoundStart(`${calendarDay(chosen)}-0`) / 1000)
  const [[totals], [dugRows], [missedRows], [dayRows]] = await Promise.all([
    db.execute('SELECT dig_day, COUNT(DISTINCT wallet_address) AS diggers, COUNT(*) AS digs FROM island_dig_log WHERE dug_at >= ? GROUP BY dig_day', [since]),
    // dug_at narrows the scan by its index; a dig finishing on the boundary keeps its round's name
    db.execute(
      `SELECT wallet_address, ${ROUND_SUMS} FROM island_dig_log WHERE dug_at >= ? AND dug_at < ? AND dig_day = ?
       GROUP BY wallet_address ORDER BY digs DESC, last_at DESC LIMIT ${ROUND_ROWS}`,
      [start - 60, end + 60, chosen],
    ),
    db.execute(
      `SELECT wallet_address, MAX(dug_at) AS last_at, MAX(IF(dug_at < ?, dug_at, NULL)) AS before_at,
         SUM(dug_at >= ? AND dug_at < ? AND kind IN ('public', 'private')) AS day_before
       FROM island_dig_log WHERE dug_at >= ?
       GROUP BY wallet_address HAVING SUM(dig_day = ?) = 0 AND MIN(dug_at) < ?
       ORDER BY before_at DESC LIMIT ${ROUND_ROWS}`,
      [start, dayStart, start, since, chosen, end],
    ),
    full ? db.execute('SELECT wallet_address, digs FROM island_dig_counts WHERE dig_date = ?', [calendarDay(chosen)]) : [[]],
  ])
  const counts = new Map(totals.map((row) => [row.dig_day, row]))
  const dayDigs = new Map(dayRows.map((row) => [row.wallet_address, Number(row.digs)]))
  return {
    round: chosen,
    start: start * 1000,
    end: end * 1000,
    now: rounds[0],
    cap: DAILY_DIG_CAP,
    rounds: rounds.map((entry) => ({ round: entry, start: digRoundStart(entry), diggers: Number(counts.get(entry)?.diggers) || 0, digs: Number(counts.get(entry)?.digs) || 0 })),
    dug: dugRows.map((row) => ({
      wallet: row.wallet_address,
      ...shapeRoundSums(row, full),
      ...(full ? { dayDigs: dayDigs.get(row.wallet_address) ?? 0 } : {}),
    })),
    missed: missedRows.map((row) => ({
      wallet: row.wallet_address,
      lastAt: Number(row.last_at) * 1000,
      beforeAt: row.before_at ? Number(row.before_at) * 1000 : null,
      capped: Number(row.day_before) >= DAILY_DIG_CAP,
      ...(full ? { dayDigs: dayDigs.get(row.wallet_address) ?? 0 } : {}),
    })),
  }
}

/** Refills one player's free digs for this round and clears their count toward today's cap. */
export async function resetDigger(db, address) {
  const wallet = adminWallet(address)
  const day = digDay()
  const [found] = await db.execute('UPDATE island_diggers SET free_day = ?, free_used = 0 WHERE wallet_address = ?', [day, wallet])
  const [cleared] = await db.execute('DELETE FROM island_dig_counts WHERE dig_date = ? AND wallet_address = ?', [calendarDay(day), wallet])
  if (!found.affectedRows && !cleared.affectedRows) throw new LayoutError('That wallet hasn’t dug yet', 404)
  return { wallet, period: day }
}

// --- Seasons: the admin's side ---

/** Every season, newest first, with its winner and payment (the admin page). */
export async function listSeasons(db) {
  await settleFishingSeasons(db, { force: true })
  const [rows] = await db.execute('SELECT * FROM island_seasons ORDER BY starts_at DESC, id DESC LIMIT 50')
  // A fishing season's anglers and its longest fish so far
  const fishing = new Map()
  for (const row of rows.filter((entry) => entry.kind === FISHING_SEASON)) {
    const catches = await fishingSeasonCatches(db, row)
    fishing.set(row.id, { anglers: catches.length, leader: catches[0] ?? null })
  }
  const [counts] = await db.execute(`SELECT season_id, COUNT(DISTINCT wallet_address) AS hunters,
      SUM(CASE WHEN n = 4 THEN 1 ELSE 0 END) AS complete
    FROM (SELECT season_id, wallet_address, COUNT(*) AS n FROM island_season_pieces GROUP BY season_id, wallet_address) t GROUP BY season_id`)
  const bySeason = new Map(counts.map((row) => [row.season_id, row]))
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind ?? 'jackpot',
    jackpotLyx: Number(row.jackpot_lyx) + Number(row.pot_added_lyx || 0),
    baseLyx: Number(row.jackpot_lyx),
    potAddedLyx: Number(row.pot_added_lyx || 0),
    potShare: Number(row.pot_share ?? 0),
    startsAt: Number(row.starts_at) * 1000,
    endsAt: Number(row.ends_at) * 1000,
    chestPlot: Number(row.chest_plot),
    winner: row.winner,
    wonAt: row.won_at ? Number(row.won_at) * 1000 : null,
    paidTx: row.paid_tx,
    running: !row.winner && Number(row.starts_at) <= now() && Number(row.ends_at) > now(),
    hunters: Number(bySeason.get(row.id)?.hunters) || 0,
    complete: Number(bySeason.get(row.id)?.complete) || 0,
    anglers: fishing.get(row.id)?.anglers ?? 0,
    leader: fishing.get(row.id)?.leader ?? null,
  }))
}

/**
 * Starts a season: a prize in LYX and a window. `kind` 'jackpot' (the default) hides its chest on a
 * random mini island for whoever collects all four golden pieces; 'fishing' goes to the longest
 * single fish caught while it runs (lib/islandFish.js).
 */
export async function createSeason(db, body) {
  const name = String(body?.name ?? '').trim().slice(0, 64)
  const kind = body?.kind === FISHING_SEASON ? FISHING_SEASON : 'jackpot'
  const jackpotLyx = Number(body?.jackpotLyx)
  const startsAt = Math.floor(Number(body?.startsAt) / 1000)
  const endsAt = Math.floor(Number(body?.endsAt) / 1000)
  const potShare = body?.potShare === undefined || body?.potShare === '' ? DEFAULT_POT_SHARE : Number(body.potShare) / 100
  if (!name) throw new LayoutError('Name the season')
  if (!(jackpotLyx > 0) || jackpotLyx > 100000) throw new LayoutError('Set a jackpot in LYX')
  if (!(potShare >= 0 && potShare <= 1)) throw new LayoutError('The share of sales is between 0 and 100%')
  if (!Number.isInteger(startsAt) || !Number.isInteger(endsAt) || endsAt <= startsAt) throw new LayoutError('The season must end after it starts')
  const [[overlap]] = await db.execute('SELECT id FROM island_seasons WHERE winner IS NULL AND starts_at < ? AND ends_at > ? LIMIT 1', [endsAt, startsAt])
  if (overlap) throw new LayoutError('Another unclaimed season runs then. End it first, or pick other dates.')
  await db.execute('INSERT INTO island_seasons (name, kind, jackpot_lyx, pot_share, starts_at, ends_at, chest_plot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    name,
    kind,
    jackpotLyx,
    potShare,
    startsAt,
    endsAt,
    PLOTS[randomInt(PLOTS.length)].id,
    now(),
  ])
  return listSeasons(db)
}

/**
 * Changes a season's name, jackpot or dates while nobody has won it (after that the prize the winner
 * dug for is fixed). Its secret chest stays where it is.
 */
export async function updateSeason(db, id, body) {
  const name = String(body?.name ?? '').trim().slice(0, 64)
  const jackpotLyx = Number(body?.jackpotLyx)
  const startsAt = Math.floor(Number(body?.startsAt) / 1000)
  const endsAt = Math.floor(Number(body?.endsAt) / 1000)
  const potShare = body?.potShare === undefined || body?.potShare === '' ? DEFAULT_POT_SHARE : Number(body.potShare) / 100
  if (!name) throw new LayoutError('Name the season')
  if (!(jackpotLyx > 0) || jackpotLyx > 100000) throw new LayoutError('Set a jackpot in LYX')
  if (!(potShare >= 0 && potShare <= 1)) throw new LayoutError('The share of sales is between 0 and 100%')
  if (!Number.isInteger(startsAt) || !Number.isInteger(endsAt) || endsAt <= startsAt) throw new LayoutError('The season must end after it starts')
  const [[overlap]] = await db.execute('SELECT id FROM island_seasons WHERE id <> ? AND winner IS NULL AND starts_at < ? AND ends_at > ? LIMIT 1', [id, endsAt, startsAt])
  if (overlap) throw new LayoutError('Another unclaimed season runs then. Pick other dates.')
  const [result] = await db.execute('UPDATE island_seasons SET name = ?, jackpot_lyx = ?, pot_share = ?, starts_at = ?, ends_at = ? WHERE id = ? AND winner IS NULL', [name, jackpotLyx, potShare, startsAt, endsAt, id])
  if (!result.affectedRows) throw new LayoutError('That season has been won, so it can no longer change')
  return listSeasons(db)
}

/** Ends a season now (an unclaimed jackpot can then roll into the next one). */
export async function endSeason(db, id) {
  await db.execute('UPDATE island_seasons SET ends_at = LEAST(ends_at, ?) WHERE id = ?', [now(), id])
  return listSeasons(db)
}

/**
 * The proof for a season: every hunter with each golden piece (when it was found, and by which dig:
 * its day and spot), when they completed all four, and the winning dig's start and finish.
 */
export async function seasonProof(db, id) {
  const [[season]] = await db.execute('SELECT * FROM island_seasons WHERE id = ?', [id])
  if (!season) throw new LayoutError('That season does not exist', 404)
  // A fishing season's proof is its catches: every angler's longest, and the one that won
  if (season.kind === FISHING_SEASON) {
    return {
      id: season.id,
      kind: FISHING_SEASON,
      name: season.name,
      jackpotLyx: Number(season.jackpot_lyx) + Number(season.pot_added_lyx || 0),
      winner: season.winner,
      wonAt: season.won_at ? Number(season.won_at) * 1000 : null,
      wonCatchId: season.won_catch_id ? Number(season.won_catch_id) : null,
      paidTx: season.paid_tx,
      catches: await fishingSeasonCatches(db, season),
    }
  }
  const [rows] = await db.execute('SELECT wallet_address, piece, found_at, dig_day, spot, source FROM island_season_pieces WHERE season_id = ? ORDER BY found_at', [id])
  const hunters = new Map()
  for (const row of rows) {
    const hunter = hunters.get(row.wallet_address) ?? { wallet: row.wallet_address, pieces: [], completedAt: null }
    hunter.pieces.push({ piece: row.piece, foundAt: Number(row.found_at) * 1000, digDay: row.dig_day, spot: row.spot === null ? null : Number(row.spot), source: row.source })
    if (hunter.pieces.length === GOLDEN_PIECES.length) hunter.completedAt = Number(row.found_at) * 1000
    hunters.set(row.wallet_address, hunter)
  }
  return {
    id: season.id,
    name: season.name,
    jackpotLyx: Number(season.jackpot_lyx) + Number(season.pot_added_lyx || 0),
    winner: season.winner,
    wonDigStartedAt: season.won_dig_started_ms ? Number(season.won_dig_started_ms) : null,
    wonAt: season.won_at ? Number(season.won_at) * 1000 : null,
    paidTx: season.paid_tx,
    // Completed hunters first, in the order they completed; then the rest by pieces held
    hunters: [...hunters.values()].sort((a, b) => (a.completedAt ?? Infinity) - (b.completedAt ?? Infinity) || b.pieces.length - a.pieces.length),
  }
}

// LUKSO mainnet: where season prizes are paid
const PRIZE_CHAIN_ID = 42

/**
 * Records the transfer that paid a season's winner: sent from the admin page or from any wallet, it
 * must be a confirmed LUKSO transaction that sent LYX to the winner.
 */
export async function recordSeasonPayment(db, id, txHash) {
  const hash = String(txHash ?? '').trim().toLowerCase()
  if (!/^0x[0-9a-f]{64}$/.test(hash)) throw new LayoutError('That is not a transaction hash')
  const [[season]] = await db.execute('SELECT winner, paid_tx FROM island_seasons WHERE id = ?', [id])
  if (!season?.winner || season.paid_tx) throw new LayoutError('That season has no winner to pay, or is already paid')
  const [[used]] = await db.execute('SELECT id FROM island_seasons WHERE paid_tx = ? LIMIT 1', [hash])
  if (used) throw new LayoutError('That transaction already paid another season')
  const { paid } = await readPayment(paymentChain(PRIZE_CHAIN_ID), hash, null, season.winner)
  if (paid <= 0n) throw new LayoutError('That transaction sent no LYX to the winner')
  const [result] = await db.execute('UPDATE island_seasons SET paid_tx = ?, paid_at = ? WHERE id = ? AND paid_tx IS NULL', [hash, now(), id])
  if (!result.affectedRows) throw new LayoutError('That season is already paid')
  return listSeasons(db)
}

/** Every season that has started, newest first, with its prize, winner and payment: the players' history. */
export async function listPublicSeasons(db) {
  await settleFishingSeasons(db)
  const [rows] = await db.execute('SELECT * FROM island_seasons WHERE starts_at <= ? ORDER BY starts_at DESC, id DESC LIMIT 50', [now()])
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind ?? 'jackpot',
    prizeLyx: Number(row.jackpot_lyx) + Number(row.pot_added_lyx || 0),
    startsAt: Number(row.starts_at) * 1000,
    endsAt: Number(row.ends_at) * 1000,
    winner: row.winner ?? null,
    wonAt: row.won_at ? Number(row.won_at) * 1000 : null,
    paidTx: row.paid_tx ?? null,
    running: seasonActive(row),
  }))
}

/**
 * Adds a sale's share to the running season's jackpot: called when a dig pack or shovel order is
 * confirmed. The USD price is turned into LYX at the price of the moment. Never throws: a missed top
 * up shouldn't fail a paid order.
 */
export async function addSaleToJackpot(db, priceUsd) {
  try {
    const season = await currentSeason(db)
    if (!seasonActive(season) || !(Number(season.pot_share) > 0) || !(priceUsd > 0)) return
    const lyxUsd = await coinPrice(paymentChain(42))
    const lyx = Math.round(((priceUsd * Number(season.pot_share)) / lyxUsd) * 10000) / 10000
    if (lyx > 0) await db.execute('UPDATE island_seasons SET pot_added_lyx = pot_added_lyx + ? WHERE id = ? AND winner IS NULL', [lyx, season.id])
  } catch (error) {
    console.error('[ISLAND_JACKPOT_TOPUP_ERROR]:', error?.message)
  }
}
