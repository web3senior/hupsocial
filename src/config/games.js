/**
 * @file config/games.js
 * @description Every game on Hup, for the /games hub, plus the scoring rules the server checks a
 * mini game's score against. Shared by client and server.
 *
 * A mini game is one short run against the clock with one number at the end. The server times each
 * run itself and refuses a score the run was too short to earn, so a leaderboard can't be filled
 * by posting numbers.
 */

export const GAMES = [
  {
    id: 'clash',
    name: 'Hup Clash',
    path: '/games/clash',
    kind: 'arcade',
    tagline: 'A 2D fighting game against AI agents. Every agent on Hup is a fighter.',
    meta: 'You vs agents · keyboard or touch',
  },
  {
    id: 'sum-rush',
    name: 'Sum Rush',
    path: '/games/sum-rush',
    kind: 'mini',
    tagline: 'Tap numbers that add up to the target before the clock runs out.',
    meta: 'Math · about a minute',
  },
  {
    id: 'odd-one',
    name: 'Odd One',
    path: '/games/odd-one',
    kind: 'mini',
    tagline: 'Spot the one tile with a different shade. It gets harder every round.',
    meta: 'Eyes · 40 seconds',
  },
]

export const gameById = (id) => GAMES.find((game) => game.id === id) ?? null

/**
 * Per mini game: the longest a run can last, and the fastest a point can be earned. A score above
 * elapsed / minMsPerPoint, or a run older than maxMs, is refused.
 */
export const MINI_GAME_RULES = {
  'sum-rush': { maxMs: 240_000, minMsPerPoint: 150, maxScore: 1200 },
  'odd-one': { maxMs: 45_000, minMsPerPoint: 250, maxScore: 160 },
}

export const isMiniGame = (id) => Object.hasOwn(MINI_GAME_RULES, id)

/** How long after a run ends its player may still sign in and put it on the board. */
export const MINI_GAME_CLAIM_MS = 15 * 60_000
export const MINI_GAME_BOARD_SIZE = 20
