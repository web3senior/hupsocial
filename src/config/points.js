/**
 * @file config/points.js
 * @description Hup points seasons: what counts toward the $HUP airdrop, and over which window.
 * A season scores everything a wallet does on Hup between its start and its end; an open season
 * (no end) runs until the end is announced. Changing a weight here rescores the season live, so
 * settle the rules before a season starts and publish them with it.
 */

export const POINTS_SEASONS = [
  {
    id: 1,
    name: 'Season 1',
    // UTC, as SQL datetimes, compared against the activity tables' own timestamps
    startsAt: '2026-11-05 00:00:00',
    // Open until the token launch: set it to the snapshot moment, announced 2 weeks ahead, so the
    // airdrop list is final before launch and nobody can farm a surprise cutoff
    endsAt: null,
  },
]

export const POINTS_RULES = {
  // Social activity scores as the leaderboard's total score over the season (lib/leaderboard.js)
  socialWeight: 1,
  // A coin launched counts like a post. Trading earns nothing: points must never be a reason to put
  // money at risk, and a launch needs no buy
  perLaunch: 10,
  // A day on Hup Island: any UTC day the wallet finished at least one dig. Once a day however many
  // digs, so buying digs never buys points: the free ones are enough. Island tips earn nothing (two
  // wallets could pass LYX back and forth)
  perIslandDay: 5,
  // A wallet ranks only once its Hup profile is this old: fresh wallets farm, old ones rarely do
  minAccountAgeDays: 7,
}

/**
 * The leaderboard score's weights — lib/leaderboard.js builds its SQL from these, and the season
 * page explains points with them, so the two can never disagree. Every action a wallet takes
 * (post, comment, repost, like, tip) also earns `perAction` on top of its own weight. Followers
 * score `followerScale × √followers`, so follow farming flattens out fast. Each hosted agent a wallet
 * launched scores `agent`: creating one is free, but an owner holds at most AGENT_LIMIT
 * (lib/hostedAgentMessages.js) and only agents still held count, so deleting and recreating never
 * adds up past that cap.
 */
export const SOCIAL_SCORE_WEIGHTS = {
  post: 10,
  comment: 4,
  repost: 5,
  likeReceived: 8,
  likeGiven: 1,
  view: 1,
  tipReceived: 25,
  tipGiven: 10,
  followerScale: 40,
  agent: 10,
  perAction: 2,
}

/**
 * Orders the season standings can be read in (the "Rank by" filter). Only `points` decides the
 * airdrop; the rest re-order the same ranked wallets by one row field, so a reader can see who
 * leads at what. Shared by /api/v1/points and the filter so both list the same choices.
 */
export const STANDINGS_SORTS = [
  { value: 'points', label: 'Season points', field: 'points' },
  { value: 'social', label: 'Social points', field: 'social_points' },
  { value: 'achievements', label: 'Achievement points', field: 'achievement_points' },
  { value: 'posts', label: 'Posts', field: 'root_posts' },
  { value: 'likes', label: 'Likes received', field: 'likes_received' },
  { value: 'tips', label: 'Tips received', field: 'tips_received' },
  { value: 'followers', label: 'Followers', field: 'follower_count' },
  { value: 'agents', label: 'Agents launched', field: 'agents_launched' },
  { value: 'island', label: 'Island days', field: 'island_days' },
]

export const standingsSort = (value) => STANDINGS_SORTS.find((sort) => sort.value === value) ?? STANDINGS_SORTS[0]

/** What `followers` qualified followers add to a score. */
export const followerPoints = (followers) => Math.floor(Math.sqrt(followers) * SOCIAL_SCORE_WEIGHTS.followerScale)

/**
 * Achievement bonuses (config/achievements.js ids), added to a wallet's season points. Only rare and
 * rarer ones count: the common ones reward what points already score. A bonus lands in the season
 * the achievement was earned (`awarded_at` inside it), except:
 *   - `seasons`: counts only in these seasons, whenever it was earned (OG rewards being early once);
 *   - `nextSeason`: a per-season achievement pays in the season after the one it names.
 * Granted achievements together pay at most `grantedCap` a season, so an admin grant never decides
 * the airdrop. A bonus only tops up a wallet that scored this season: an idle holder earns nothing.
 */
export const ACHIEVEMENT_BONUSES = {
  og: { points: 500, seasons: [1] },
  'season-top-10': { points: 250, nextSeason: true },
  'rising-voice': { points: 100 },
  generous: { points: 100 },
  'early-tester': { points: 100, granted: true },
  'bug-hunter': { points: 100, granted: true },
}

export const ACHIEVEMENT_GRANTED_CAP = 100

/** An achievement's airdrop bonus in words, or null when it pays none. */
export function achievementBonusLabel(id) {
  const rule = ACHIEVEMENT_BONUSES[id]
  if (!rule) return null
  const points = `+${rule.points} airdrop points`
  if (rule.seasons) return `${points} in Season ${rule.seasons.join(', ')}`
  if (rule.nextSeason) return `${points} the season after`
  return points
}

/** The season running now, else the last one that ran. */
export function currentSeason(now = Date.now()) {
  const started = POINTS_SEASONS.filter((season) => Date.parse(`${season.startsAt.replace(' ', 'T')}Z`) <= now)
  return started.at(-1) ?? POINTS_SEASONS[0]
}

export const seasonById = (id) => POINTS_SEASONS.find((season) => season.id === Number(id)) ?? null
