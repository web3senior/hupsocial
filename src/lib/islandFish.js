/**
 * @file lib/islandFish.js
 * @description Fishing on Hup Island, server side. Server-only.
 *
 * A catch is two calls, so the server times it. `castLine` checks the wallet has a cast to spend
 * (a free one this dig period, or bait) and is under the daily cap, spends it, and picks the fish
 * with a cryptographic random number: which kind (by the spot's weights and the rod's luck), how
 * long, when it bites and how long it stays on. Only when it bites and for how long go back to the
 * browser. `reelIn` then checks the reel came inside that window (too soon spooks the fish, too
 * late and it's gone) and, if so, puts the fish in the creel, logs the catch and adds its treasure
 * points. Where you stand is the browser's word, as at the trading post.
 *
 * Also here: the creel's trades (sell for coins, grill for food, coins for bait, better rods),
 * bait packs credited from lib/islandShop's confirmed orders, the biggest catch board, and fishing
 * seasons: the longest single fish caught while one runs wins its LYX, settled when it ends.
 */

import { randomInt } from 'node:crypto'
import { calendarDay, digDay, weekKey } from '@/config/islandDig'
import { NEEDS_MAX } from '@/config/islandNeeds'
import { CAST_STALE_MS, COIN_BAIT, DAILY_CAST_CAP, FISH, FISH_RARITY, FISHING_SEASON, FREE_CASTS, GRILL_FOOD, RODS, WINDOW_CUT, findFish, findSpot } from '@/config/islandFish'
import { LayoutError } from '@/lib/islandLayout'

const now = () => Math.floor(Date.now() / 1000)

// A reel may land a hair before the bite on a fast clock, and a little after the window closes
// on its way to the server
const EARLY_SLACK_MS = 150
const LATE_SLACK_MS = 600
// The most rows a board shows
const BOARD_SIZE = 20

// --- Anglers ---

/** An angler's counts as the browser shows them: rod, bait, and free casts left this period. */
function shapeAngler(row, day) {
  const free = row?.free_day === day ? Math.max(0, FREE_CASTS - Number(row.free_used)) : FREE_CASTS
  return { rod: Math.min(RODS.length - 1, Number(row?.rod_level) || 0), bait: Number(row?.bait) || 0, free, daily: FREE_CASTS }
}

/** Casts made on the UTC calendar day of dig period `day`. */
async function castsToday(db, wallet, day) {
  const [[row]] = await db.execute('SELECT casts FROM island_cast_counts WHERE cast_date = ? AND wallet_address = ?', [calendarDay(day), wallet])
  return Number(row?.casts) || 0
}

/** Runs `work(connection)` in one transaction. */
async function inTransaction(db, work) {
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const result = await work(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
}

// --- What bites ---

/** A whole number in [0, total) scaled to weights with two decimals, the pick by weight. */
const pickWeighted = (entries) => {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0)
  let roll = randomInt(Math.max(1, Math.round(total * 100))) / 100
  const found = entries.find(([, weight]) => (roll -= weight) < 0)
  return (found ?? entries[0])[0]
}

/** The fish a cast at `spot` with `rod` hooks: `{ id, cm }`. */
function rollFish(spot, rod) {
  const entries = Object.entries(spot.fish).map(([id, weight]) => {
    const rarity = FISH[id].rarity
    return [id, weight * (rarity === 'legendary' ? rod.legendary : rarity === 'rare' ? rod.rare : 1)]
  })
  const fish = FISH[pickWeighted(entries)]
  // Lengths skew small; a better rod draws them toward the big end
  const u = randomInt(1_000_000) / 1_000_000
  const cm = fish.cm[0] + (fish.cm[1] - fish.cm[0]) * u ** rod.size
  return { id: fish.id, cm: Math.round(cm * 10) / 10 }
}

// --- Reads ---

/**
 * Your fishing, as the browser shows it: rod, bait, free casts and today's casts against the cap,
 * the creel, the album (each kind caught: how many and the longest), and the fishing season.
 * @param {string|null} wallet lowercase address, or null for a visitor who isn't signed in
 */
export async function readFishState(db, wallet) {
  const season = await shapeFishingSeason(db, await latestSeason(db), wallet)
  if (!wallet) return { me: null, season }
  const day = digDay()
  const [[[angler]], [creel], [album], today] = await Promise.all([
    db.execute('SELECT * FROM island_anglers WHERE wallet_address = ?', [wallet]),
    db.execute('SELECT fish_id, quantity FROM island_creel WHERE wallet_address = ? AND quantity > 0', [wallet]),
    db.execute('SELECT fish_id, COUNT(*) AS n, MAX(cm) AS best FROM island_catches WHERE wallet_address = ? GROUP BY fish_id', [wallet]),
    castsToday(db, wallet, day),
  ])
  return {
    me: {
      ...shapeAngler(angler, day),
      castsToday: today,
      cap: DAILY_CAST_CAP,
      creel: Object.fromEntries(creel.filter((row) => findFish(row.fish_id)).map((row) => [row.fish_id, Number(row.quantity)])),
      album: Object.fromEntries(album.filter((row) => findFish(row.fish_id)).map((row) => [row.fish_id, { n: Number(row.n), best: Number(row.best) }])),
    },
    season,
  }
}

// --- Casting and reeling ---

/**
 * Casts a line at `spotId` ('pier', 'pool', 'swamp' or 'sea'): spends a cast and picks the fish.
 * @returns {Promise<{ biteInMs: number, windowMs: number, me: object }>} when it bites, for how long
 */
export async function castLine(db, wallet, spotId) {
  const spot = findSpot(spotId)
  if (!spot) throw new LayoutError('You can’t fish here')
  const day = digDay()
  const cast = await inTransaction(db, async (connection) => {
    await connection.execute('INSERT IGNORE INTO island_anglers (wallet_address) VALUES (?)', [wallet])
    const [[row]] = await connection.execute('SELECT * FROM island_anglers WHERE wallet_address = ? FOR UPDATE', [wallet])
    const counts = shapeAngler(row, day)
    if (counts.free < 1 && counts.bait < 1) throw new LayoutError('You’re out of casts. Get bait to keep fishing.', 402)
    if ((await castsToday(connection, wallet, day)) >= DAILY_CAST_CAP) throw new LayoutError(`You’ve cast ${DAILY_CAST_CAP} times today, the most anyone can. More at midnight UTC, and your bait keeps.`, 429)
    const rod = RODS[counts.rod]
    const fish = rollFish(spot, rod)
    const biteMs = randomInt(rod.bite[0], rod.bite[1] + 1)
    const windowMs = rod.window - WINDOW_CUT[FISH[fish.id].rarity]
    const useFree = counts.free > 0
    await connection.execute(
      `UPDATE island_anglers SET
        bait = bait - ?,
        free_used = IF(free_day = ?, free_used, 0) + ?,
        free_day = ?,
        cast_spot = ?, cast_ms = ?, bite_ms = ?, window_ms = ?, fish_id = ?, fish_cm = ?, cast_paid = ?
      WHERE wallet_address = ?`,
      [useFree ? 0 : 1, day, useFree ? 1 : 0, day, spot.id, Date.now(), biteMs, windowMs, fish.id, fish.cm, useFree ? 'free' : 'bait', wallet],
    )
    await connection.execute('INSERT INTO island_cast_counts (cast_date, wallet_address, casts) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE casts = casts + 1', [calendarDay(day), wallet])
    return { biteInMs: biteMs, windowMs }
  })
  return { ...cast, me: (await readFishState(db, wallet)).me }
}

/**
 * Reels in the cast in progress. In its window, the fish is caught: into the creel, the catch log
 * and the points. Otherwise it got away (`escaped`: 'early' or 'late'); either way the cast is done.
 * @returns {Promise<{ caught: object|null, escaped: 'early'|'late'|null, me: object, season: object|null }>}
 */
export async function reelIn(db, wallet) {
  const season = await latestSeason(db)
  const outcome = await inTransaction(db, async (connection) => {
    const [[row]] = await connection.execute('SELECT * FROM island_anglers WHERE wallet_address = ? FOR UPDATE', [wallet])
    if (!row?.cast_spot || !row.fish_id) throw new LayoutError('Cast your line first', 409)
    await connection.execute('UPDATE island_anglers SET cast_spot = NULL, fish_id = NULL, fish_cm = NULL WHERE wallet_address = ?', [wallet])
    const elapsed = Date.now() - Number(row.cast_ms)
    const bite = Number(row.bite_ms)
    if (elapsed > CAST_STALE_MS || elapsed > bite + Number(row.window_ms) + LATE_SLACK_MS) return { caught: null, escaped: 'late' }
    if (elapsed < bite - EARLY_SLACK_MS) return { caught: null, escaped: 'early' }

    const fish = findFish(row.fish_id)
    const cm = Number(row.fish_cm)
    const points = FISH_RARITY[fish.rarity].points
    const [[before]] = await connection.execute('SELECT COUNT(*) AS n, MAX(cm) AS best FROM island_catches WHERE wallet_address = ? AND fish_id = ?', [wallet, fish.id])
    // Ahead of everyone in the fishing season running now?
    let leading = false
    if (fishingActive(season)) {
      const [[top]] = await connection.execute('SELECT MAX(cm) AS cm FROM island_catches WHERE caught_at >= ? AND caught_at < ?', [Number(season.starts_at), Number(season.ends_at)])
      leading = top?.cm === null || top?.cm === undefined || cm > Number(top.cm)
    }
    await connection.execute(
      'INSERT INTO island_creel (wallet_address, fish_id, quantity) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE quantity = quantity + 1',
      [wallet, fish.id],
    )
    await connection.execute(
      'INSERT INTO island_catches (wallet_address, fish_id, cm, spot, rod_level, paid_with, points, caught_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [wallet, fish.id, cm, row.cast_spot, Number(row.rod_level) || 0, row.cast_paid || 'free', points, now()],
    )
    if (points > 0) {
      await connection.execute('INSERT INTO island_points (week, wallet_address, points) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE points = points + VALUES(points)', [weekKey(), wallet, points])
    }
    return {
      caught: {
        fish: fish.id,
        cm,
        points,
        spot: row.cast_spot,
        firstOfKind: Number(before?.n) === 0,
        personalBest: Number(before?.n) > 0 && cm > Number(before.best),
        leading,
      },
      escaped: null,
    }
  })
  const state = await readFishState(db, wallet)
  return { ...outcome, me: state.me, season: state.season }
}

// --- The creel and Pete's fishing trades ---

/**
 * One fishing trade:
 *   sell   every fish of `fish` in the creel (or the whole creel without one) for coins
 *   grill  one `fish` for food (config/islandNeeds.js's meter)
 *   bait   coins for bait (COIN_BAIT)
 *   rod    the next rod, for its price in coins or pearls
 * @returns {Promise<{ coins?: number, food?: number, me: object }>} what changed, and your counts
 */
export async function fishTrade(db, wallet, action, fishId) {
  const done = await inTransaction(db, async (connection) => {
    await connection.execute('INSERT IGNORE INTO island_diggers (wallet_address) VALUES (?)', [wallet])
    await connection.execute('INSERT IGNORE INTO island_anglers (wallet_address) VALUES (?)', [wallet])
    const [[digger]] = await connection.execute('SELECT coins, food FROM island_diggers WHERE wallet_address = ? FOR UPDATE', [wallet])
    const [[angler]] = await connection.execute('SELECT rod_level FROM island_anglers WHERE wallet_address = ? FOR UPDATE', [wallet])

    if (action === 'sell') {
      if (fishId && !findFish(fishId)) throw new LayoutError('That fish isn’t one of ours')
      const [rows] = fishId
        ? await connection.execute('SELECT fish_id, quantity FROM island_creel WHERE wallet_address = ? AND fish_id = ? AND quantity > 0 FOR UPDATE', [wallet, fishId])
        : await connection.execute('SELECT fish_id, quantity FROM island_creel WHERE wallet_address = ? AND quantity > 0 FOR UPDATE', [wallet])
      const coins = rows.reduce((sum, row) => sum + (findFish(row.fish_id)?.coins ?? 0) * Number(row.quantity), 0)
      if (!coins) throw new LayoutError('Your creel is empty. Go catch something!')
      for (const row of rows) await connection.execute('UPDATE island_creel SET quantity = 0 WHERE wallet_address = ? AND fish_id = ?', [wallet, row.fish_id])
      await connection.execute('UPDATE island_diggers SET coins = coins + ? WHERE wallet_address = ?', [coins, wallet])
      return { coins }
    }
    if (action === 'grill') {
      if (!findFish(fishId)) throw new LayoutError('Pick a fish to grill')
      const [ate] = await connection.execute('UPDATE island_creel SET quantity = quantity - 1 WHERE wallet_address = ? AND fish_id = ? AND quantity > 0', [wallet, fishId])
      if (!ate.affectedRows) throw new LayoutError('You don’t have one of those to grill')
      const food = Math.max(0, Math.min(GRILL_FOOD, NEEDS_MAX - Number(digger.food ?? NEEDS_MAX)))
      await connection.execute('UPDATE island_diggers SET food = LEAST(food + ?, ?) WHERE wallet_address = ?', [GRILL_FOOD, NEEDS_MAX, wallet])
      return { food }
    }
    if (action === 'bait') {
      if (Number(digger.coins) < COIN_BAIT.coins) throw new LayoutError(`You need ${COIN_BAIT.coins} coins for that`, 402)
      await connection.execute('UPDATE island_diggers SET coins = coins - ? WHERE wallet_address = ?', [COIN_BAIT.coins, wallet])
      await connection.execute('UPDATE island_anglers SET bait = bait + ? WHERE wallet_address = ?', [COIN_BAIT.bait, wallet])
      return {}
    }
    if (action === 'rod') {
      const rod = RODS[(Number(angler.rod_level) || 0) + 1]
      if (!rod) throw new LayoutError('You already have the best rod there is')
      if (rod.give.coins) {
        if (Number(digger.coins) < rod.give.coins) throw new LayoutError(`You need ${rod.give.coins} coins for that`, 402)
        await connection.execute('UPDATE island_diggers SET coins = coins - ? WHERE wallet_address = ?', [rod.give.coins, wallet])
      } else {
        const [spent] = await connection.execute('UPDATE island_finds SET quantity = quantity - ? WHERE wallet_address = ? AND find_id = ? AND quantity >= ?', [rod.give.gem, wallet, 'gem', rod.give.gem])
        if (!spent.affectedRows) throw new LayoutError(`You need ${rod.give.gem} pearls for that`, 402)
      }
      await connection.execute('UPDATE island_anglers SET rod_level = ? WHERE wallet_address = ?', [rod.level, wallet])
      return { rod: rod.level }
    }
    throw new LayoutError('That trade is not on offer')
  })
  return { ...done, me: (await readFishState(db, wallet)).me }
}

/** Credits a paid bait pack (lib/islandShop's order confirmation). */
export async function creditBait(connection, wallet, casts) {
  await connection.execute('INSERT INTO island_anglers (wallet_address, bait) VALUES (?, ?) ON DUPLICATE KEY UPDATE bait = bait + VALUES(bait)', [wallet, casts])
}

// --- The biggest catch board ---

/** Each wallet's longest catch in `rows` (longest first), to BOARD_SIZE. */
const bestPerWallet = (rows) => {
  const seen = new Set()
  const board = []
  for (const row of rows) {
    if (seen.has(row.wallet_address) || !findFish(row.fish_id)) continue
    seen.add(row.wallet_address)
    board.push({ wallet: row.wallet_address, fish: row.fish_id, cm: Number(row.cm), at: Number(row.caught_at) * 1000 })
    if (board.length >= BOARD_SIZE) break
  }
  return board
}

/** Each wallet's longest catch between two times (unix seconds), longest first. */
async function catchBoard(db, from = 0, to = 2 ** 31) {
  const [rows] = await db.execute(
    `SELECT c.wallet_address, c.fish_id, c.cm, c.caught_at FROM island_catches c
     JOIN (SELECT wallet_address, MAX(cm) AS cm FROM island_catches WHERE caught_at >= ? AND caught_at < ? GROUP BY wallet_address) b
       ON b.wallet_address = c.wallet_address AND b.cm = c.cm
     WHERE c.caught_at >= ? AND c.caught_at < ?
     ORDER BY c.cm DESC, c.id ASC LIMIT ${BOARD_SIZE * 3}`,
    [from, to, from, to],
  )
  return bestPerWallet(rows)
}

/**
 * The biggest catch board (open to everyone): each angler's longest fish of all time, and the
 * wallet's own longest and place. Lengths only, so buying bait can't buy first place.
 */
export async function readCatchBoard(db, wallet) {
  const top = await catchBoard(db)
  let me = null
  if (wallet) {
    const [[mine]] = await db.execute('SELECT fish_id, cm, caught_at FROM island_catches WHERE wallet_address = ? ORDER BY cm DESC, id ASC LIMIT 1', [wallet])
    if (mine) {
      const [[ahead]] = await db.execute('SELECT COUNT(DISTINCT wallet_address) AS n FROM island_catches WHERE cm > ?', [Number(mine.cm)])
      me = { fish: mine.fish_id, cm: Number(mine.cm), rank: Number(ahead.n) + 1 }
    }
  }
  return { top, me }
}

// --- Fishing seasons ---

/** The season running now (or the last one to start), whatever its kind, or null. */
async function latestSeason(db) {
  const [[row]] = await db.execute('SELECT * FROM island_seasons WHERE starts_at <= ? ORDER BY starts_at DESC, id DESC LIMIT 1', [now()])
  return row ?? null
}

/** Whether `season` is a fishing season still running. */
const fishingActive = (season) => Boolean(season && season.kind === FISHING_SEASON && !season.winner && Number(season.ends_at) > now())

// Seasons are settled on reads: at most this often
const SETTLE_EVERY_MS = 30_000
let settledAt = 0

/**
 * Settles every fishing season that has ended without a winner: the longest single fish caught
 * while it ran wins (the first caught, on a tie). A season nobody fished stays unwon.
 */
export async function settleFishingSeasons(db, { force = false } = {}) {
  if (!force && Date.now() - settledAt < SETTLE_EVERY_MS) return
  settledAt = Date.now()
  const [seasons] = await db.execute("SELECT id, starts_at, ends_at FROM island_seasons WHERE kind = 'fishing' AND winner IS NULL AND ends_at <= ?", [now()])
  for (const season of seasons) {
    const [[best]] = await db.execute('SELECT id, wallet_address, caught_at FROM island_catches WHERE caught_at >= ? AND caught_at < ? ORDER BY cm DESC, id ASC LIMIT 1', [
      Number(season.starts_at),
      Number(season.ends_at),
    ])
    if (best) {
      await db.execute('UPDATE island_seasons SET winner = ?, won_at = ?, won_catch_id = ? WHERE id = ? AND winner IS NULL', [best.wallet_address, Number(best.caught_at), best.id, season.id])
    }
  }
}

/**
 * A fishing season as the browser sees it, or null when the latest season is the golden-pieces
 * kind: its prize, when it ends, the leaderboard of longest fish so far, and the wallet's own best.
 */
async function shapeFishingSeason(db, found, wallet) {
  if (found?.kind !== FISHING_SEASON) return null
  let season = found
  // Just ended: settle it (at most every SETTLE_EVERY_MS) and read who won
  if (!season.winner && Number(season.ends_at) <= now()) {
    await settleFishingSeasons(db)
    const [[fresh]] = await db.execute('SELECT * FROM island_seasons WHERE id = ?', [season.id])
    season = fresh ?? season
  }
  const board = await catchBoard(db, Number(season.starts_at), Number(season.ends_at))
  const mine = wallet ? board.find((entry) => entry.wallet === wallet) ?? null : null
  let myBest = mine
  if (wallet && !mine) {
    const [[row]] = await db.execute('SELECT fish_id, cm, caught_at FROM island_catches WHERE wallet_address = ? AND caught_at >= ? AND caught_at < ? ORDER BY cm DESC, id ASC LIMIT 1', [
      wallet,
      Number(season.starts_at),
      Number(season.ends_at),
    ])
    myBest = row ? { wallet, fish: row.fish_id, cm: Number(row.cm), at: Number(row.caught_at) * 1000 } : null
  }
  return {
    id: season.id,
    kind: FISHING_SEASON,
    name: season.name,
    prizeLyx: Number(season.jackpot_lyx) + Number(season.pot_added_lyx || 0),
    potShare: Number(season.pot_share ?? 0),
    startsAt: Number(season.starts_at) * 1000,
    endsAt: Number(season.ends_at) * 1000,
    active: fishingActive(season),
    winner: season.winner ?? null,
    paid: Boolean(season.paid_tx),
    board: board.slice(0, 10),
    mine: myBest,
    myRank: mine ? board.indexOf(mine) + 1 : null,
  }
}

/** The catches that decided a fishing season (the admin's proof): every angler's longest, longest first. */
export async function fishingSeasonCatches(db, season) {
  const [rows] = await db.execute(
    'SELECT id, wallet_address, fish_id, cm, spot, rod_level, paid_with, caught_at FROM island_catches WHERE caught_at >= ? AND caught_at < ? ORDER BY cm DESC, id ASC LIMIT 200',
    [Number(season.starts_at), Number(season.ends_at)],
  )
  const seen = new Set()
  return rows
    .filter((row) => !seen.has(row.wallet_address) && seen.add(row.wallet_address))
    .slice(0, 50)
    .map((row) => ({ id: Number(row.id), wallet: row.wallet_address, fish: row.fish_id, cm: Number(row.cm), spot: row.spot, rod: Number(row.rod_level), paidWith: row.paid_with, at: Number(row.caught_at) * 1000 }))
}
