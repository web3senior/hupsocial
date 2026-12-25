'use client'

import useSWR from 'swr'
import { MIN_SEARCH_LENGTH } from '@/components/SearchBox'
import { CONTRACTS, config } from '@/config/wagmi'
import { useDebounced } from '@/hooks/launchpad/useDebounced'
import { searchRecipients } from '@/lib/recipientSearch'

// How long typing has to pause before anything is looked up
export const SETTLE_MS = 300
// The people route's own default; fewer would change who comes first
const MIN_PEOPLE = 8
const POPUP_LIMITS = { people: 4, communities: 3, posts: 5 }

// Each network pinned to its current contract, so rows from retired deployments stay out
const COMMUNITY_CONTRACTS = config.chains
  .filter((chain) => CONTRACTS[`chain${chain.id}`]?.community)
  .map((chain) => `${chain.id}:${CONTRACTS[`chain${chain.id}`].community}`)
  .join(',')

/** One page of a search route's answer. Throws when it failed, so a failure never reads as "nothing found". */
export const fetchSearch = async (path, params, signal) => {
  const response = await fetch(`${path}?${new URLSearchParams(params)}`, { signal })
  const body = await response.json()
  if (!response.ok || !body.success) throw new Error('Search failed')
  return body
}

/** The parameters that find posts, in the popup and on the results page alike. */
export const postSearchParams = ({ query, viewer, ...rest }) => ({ q: query, ...rest, ...(viewer && { viewer_address: viewer }) })

const LOOKUPS = {
  people: async (query, viewer, limit) => (await searchRecipients(query, { viewer, limit: Math.max(limit, MIN_PEOPLE) })).slice(0, limit),
  communities: async (query, viewer, limit) =>
    COMMUNITY_CONTRACTS ? (await fetchSearch('/api/v1/networks/communities', { contracts: COMMUNITY_CONTRACTS, search: query, limit })).data : [],
  posts: async (query, viewer, limit) => (await fetchSearch('/api/v1/search', postSearchParams({ query, viewer, limit }))).data,
}

/** Whether one is what the other becomes with a few more letters: the same word, still being typed. */
export const isSameWord = (text, query) => text.startsWith(query) || query.startsWith(text)

/**
 * One kind of result. The last answer stays up while the next one loads, so the list does not
 * blink on every letter, but only while the same word is being typed: a new word clears it.
 * @param {'people'|'communities'|'posts'} kind
 * @param {Object} lookup
 * @param {string} lookup.text What is in the field, trimmed.
 * @param {string} lookup.settled The same once typing paused; what is looked up.
 * @param {string|null} lookup.viewer The connected wallet.
 * @param {number} lookup.limit
 * @returns {{rows: Array, query: string, isKnown: boolean, hasFailed: boolean, isLoading: boolean, retry: Function}}
 *   `query` is the one the rows answer; `isKnown` says there is an answer for this word at all.
 */
export function useSearchLookup(kind, { text, settled, viewer, limit }) {
  const canAsk = text.length >= MIN_SEARCH_LENGTH && settled.length >= MIN_SEARCH_LENGTH
  const { data, error, isLoading, mutate } = useSWR(
    canAsk ? ['search', kind, settled, viewer, limit] : null,
    async () => ({ query: settled, rows: await LOOKUPS[kind](settled, viewer, limit) }),
    { revalidateOnFocus: false, keepPreviousData: true },
  )
  const isKnown = Boolean(data) && isSameWord(text, data.query)
  return { rows: isKnown ? data.rows : [], query: data?.query ?? '', isKnown, hasFailed: Boolean(error), isLoading, retry: () => mutate() }
}

/**
 * What the search popup finds for the words in its field, once typing pauses.
 * @param {string} text The trimmed query.
 * @param {string|null} viewer The connected wallet.
 * @returns {{people: Object, communities: Object, posts: Object, isPending: boolean}} Each kind as
 *   useSearchLookup returns it.
 */
export default function useSearchResults(text, viewer) {
  const lookup = { text, settled: useDebounced(text, SETTLE_MS), viewer }
  const people = useSearchLookup('people', { ...lookup, limit: POPUP_LIMITS.people })
  const communities = useSearchLookup('communities', { ...lookup, limit: POPUP_LIMITS.communities })
  const posts = useSearchLookup('posts', { ...lookup, limit: POPUP_LIMITS.posts })

  const isPending = text.length >= MIN_SEARCH_LENGTH && (lookup.settled !== text || people.isLoading || communities.isLoading || posts.isLoading)
  return { people, communities, posts, isPending }
}
