'use client'

import { useEffect, useState } from 'react'
import { MIN_SEARCH_LENGTH } from '@/components/SearchBox'
import { fetchSearch, isSameWord, postSearchParams } from '@/components/search/useSearchResults'
import { postKey } from '@/db/posts'

const PAGE_SIZE = 20

const askPage = async ({ query, sort, viewer, page }, signal) => {
  const { data, meta } = await fetchSearch('/api/v1/search', postSearchParams({ query, viewer, sort, page, limit: PAGE_SIZE }), signal)
  return { posts: data, page, hasMore: meta.hasMore, total: meta.total }
}

const answerKey = (query, sort, viewer) => JSON.stringify([query, sort, viewer])

// A post published while someone reads moves every later one down a place, so a page can start
// with the end of the one before it
const withoutRepeats = (posts, next) => {
  const held = new Set(posts.map(postKey))
  return [...posts, ...next.filter((post) => !held.has(postKey(post)))]
}

/**
 * The posts a search finds, a page at a time. The last answer stays up while the next one loads,
 * under the same rule as the other lookups (useSearchResults).
 * @param {Object} search
 * @param {string} search.text What is in the field, trimmed.
 * @param {string} search.settled The same once typing paused; what is searched.
 * @param {'latest'|'top'} search.sort
 * @param {string|null} search.viewer The connected wallet.
 * @param {Object|null} search.restored `{ query, sort, list, page, hasMore, total }` from an earlier
 *   visit by the same viewer, shown without asking again.
 */
export default function usePostSearch({ text, settled, sort, viewer, restored }) {
  const key = text.length >= MIN_SEARCH_LENGTH && settled.length >= MIN_SEARCH_LENGTH ? answerKey(settled, sort, viewer) : null

  const [answer, setAnswer] = useState(
    () =>
      restored && {
        key: answerKey(restored.query, restored.sort, viewer),
        query: restored.query,
        posts: restored.list,
        page: restored.page,
        hasMore: restored.hasMore,
        total: restored.total,
      },
  )
  const [failedKey, setFailedKey] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // The next page's own state: `{ key, hasFailed }` while it is on its way or stuck
  const [more, setMore] = useState(null)

  const isAnswered = answer?.key === key
  const isKnown = Boolean(answer) && isSameWord(text, answer.query)

  useEffect(() => {
    if (!key || isAnswered) return

    const controller = new AbortController()
    askPage({ query: settled, sort, viewer, page: 1 }, controller.signal).then(
      (found) => {
        if (!controller.signal.aborted) setAnswer({ key, query: settled, ...found })
      },
      () => {
        if (!controller.signal.aborted) setFailedKey(key)
      },
    )
    return () => controller.abort()
  }, [key, isAnswered, settled, sort, viewer, attempt])

  const isOwnMore = more?.key === answer?.key
  const isLoadingMore = isOwnMore && Boolean(more) && !more.hasFailed

  const loadMore = async () => {
    if (!isAnswered || !answer.hasMore || isLoadingMore) return
    setMore({ key, hasFailed: false })
    try {
      const next = await askPage({ query: answer.query, sort, viewer, page: answer.page + 1 })
      // Another search may have taken over while this page was on its way
      setAnswer((now) =>
        now?.key === key && now.page === answer.page ? { ...now, page: next.page, hasMore: next.hasMore, posts: withoutRepeats(now.posts, next.posts) } : now,
      )
      setMore((now) => (now?.key === key ? null : now))
    } catch {
      setMore((now) => (now?.key === key ? { key, hasFailed: true } : now))
    }
  }

  const hasFailed = key !== null && failedKey === key && !isAnswered

  return {
    rows: isKnown ? answer.posts : [],
    page: answer?.page ?? 1,
    total: isKnown ? answer.total : null,
    query: answer?.query ?? '',
    isKnown,
    // The rows are this very search's, and not still the previous one's
    isAnswered: key !== null && isAnswered,
    hasFailed,
    isLoading: key !== null && !isAnswered && !hasFailed,
    retry: () => {
      setFailedKey(null)
      setAttempt((count) => count + 1)
    },
    // Only the answer on screen can go on; an old one is about to be replaced
    hasMore: isAnswered && answer.hasMore,
    isLoadingMore,
    hasMoreFailed: isOwnMore && Boolean(more?.hasFailed),
    loadMore,
  }
}
