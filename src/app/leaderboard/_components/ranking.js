import { profileFallbackFromRow } from '@/hooks/useProfile'

const PAGE_SIZE = 20

/**
 * The orders the standings can be read in (lib/leaderboard.js SORTS) and the row field each one
 * reads. The first is the ranking itself: the one ranks, medals and weekly changes mean.
 */
export const SORTS = [
  { value: 'score', label: 'Score', field: 'score' },
  { value: 'posts', label: 'Posts and comments', field: 'total_posts' },
  { value: 'engagement', label: 'Likes received', field: 'likes_received' },
  { value: 'views', label: 'Views', field: 'views_received' },
  { value: 'tips', label: 'Tips received', field: 'tips_received' },
  { value: 'followers', label: 'Followers', field: 'follower_count' },
  { value: 'transactions', label: 'Transactions', field: 'tx_count' },
  { value: 'agents', label: 'Agents launched', field: 'agents_launched' },
]
export const MAIN_SORT = SORTS[0]

/**
 * The API request for one page of the standings, or for one wallet's own row. Ranks a week ago exist
 * only for the ranking itself over every network, so only there are they asked for.
 */
export function standingsUrl({ sort = MAIN_SORT.value, networkId = 'all', page = 1, wallet }) {
  const params = new URLSearchParams({ period: 'all', sort, limit: String(wallet ? 1 : PAGE_SIZE) })
  if (networkId !== 'all') params.set('network_id', networkId)
  else if (sort === MAIN_SORT.value) params.set('movement', '1')
  if (wallet) params.set('wallet_address', wallet)
  else params.set('page', String(page))
  return `/api/v1/leaderboard?${params}`
}

export async function fetchStandings(url) {
  const response = await fetch(url)
  const json = await response.json()
  if (!response.ok || !json.success) throw new Error(json.error || 'The standings failed to load')
  return json
}

/** One wallet's standing: its row, null for a wallet nobody has ranked, and the places either side. */
export async function fetchStanding(url) {
  const response = await fetch(url)
  // Not being ranked is an answer, not a failure
  if (response.status === 404) return { row: null }
  const { success, error, data, meta } = await response.json()
  if (!response.ok || !success) throw new Error(error || 'Your standing failed to load')
  return { row: data, ahead: meta.ahead, behind: meta.behind, ranked: meta.total, comparedTo: meta.compared_to }
}

/**
 * The name and picture a row already carries, to paint its byline at once. A nameless wallet comes
 * back under its shortened address ("0x47df...DDf0"), which the byline would show as a name, so it
 * waits for its profile instead.
 */
export const rowFallback = (row) => (row.username || !row.display_name?.includes('...') ? profileFallbackFromRow(row) : undefined)

const plainNumber = new Intl.NumberFormat('en-US')
const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

export const formatNumber = (value) => plainNumber.format(value ?? 0)
/** In full while it fits a column, short from a million up. */
export const formatWorth = (value) => ((value ?? 0) >= 1e6 ? compactNumber : plainNumber).format(value ?? 0)
export const formatCompact = (value) => compactNumber.format(value ?? 0)
/** "Dec 21" */
export const formatDay = (value) => dayFormat.format(new Date(value))
