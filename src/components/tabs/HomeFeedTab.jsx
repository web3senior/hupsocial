'use client'

import { FeedSpinner } from '@/components/Loading'
import { useRouter } from 'next/navigation'
import { Fragment, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useConnection } from 'wagmi'
import { isSolanaNetworkId } from '@/config/solana'
import { useSolanaWallet } from '@/hooks/useSolanaWallet'
import clsx from 'clsx'
import { useBlockedUsers } from '@/hooks/useBlockedUsers'
import { getPosts } from '@/lib/api'
import { rememberCardPointerDown, isTextSelectionDrag } from '@/lib/cardClick'
import { useClientMounted } from '@/hooks/useClientMount'
import { useFeedScrollRestore } from '@/hooks/useFeedScrollRestore'
import { PostCard } from '@/components/Post'
import PendingPost from '@/components/PendingPost'
import WhoToFollow from '@/components/home/WhoToFollow'
import { usePostStore } from '@/stores/usePostStore'
import { usePendingPosts } from '@/db/pendingPosts'
import { postKey } from '@/db/posts'
import { getListPosts, useListPosts, writeList } from '@/db/lists'
import { feedScope, readFeedCache, saveFeedState } from '@/db/feedCache'
import PageTitle from '@/components/PageTitle'
import Avatar from '@/components/ui/Avatar'
import { profileFallbackFromRow, useProfile } from '@/hooks/useProfile'
import { ArrowUpIcon } from '@phosphor-icons/react'
import { openPost } from '@/stores/usePostOverlayStore'
import PostSkeletonGrid from '@/components/ui/PostSkeleton'
import FeedError from '@/components/ui/FeedError'
import PullToRefresh from '@/components/ui/PullToRefresh'
import { usePullToRefresh } from '@/hooks/usePullToRefresh'
import { useStateRef } from '@/hooks/useStateRef'
import styles from '@/app/page.module.scss'

// Must stay consistent across all getPosts() calls: the API's offset is (page - 1) * limit,
// so mixing page sizes shifts the offset and re-fetches an already-loaded window.
const POSTS_PAGE_SIZE = 20

// Each tick refetches a full page 1 to diff against, so the interval is the dominant cost of an
// open feed. Returning to the tab polls immediately, which is what keeps this from feeling slow.
const POLL_INTERVAL_MS = 90_000

// Floor on that catch-up poll. Without it, switching back and forth between browser tabs fires a
// full page-1 fetch per return, which costs more than the always-on poll this replaced.
const CATCH_UP_MIN_GAP_MS = 30_000

// How far down the author can be and still have their freshly indexed post merged in place of
// being queued — roughly "hasn't really left the top of the feed yet".
const AUTHORED_MERGE_MAX_SCROLL_PX = 200

// Distinct authors of the waiting posts shown as overlapping faces on the pill.
const PILL_MAX_FACES = 3

// "Who to follow" sits after this post, once, and only when another post follows it.
const SUGGESTIONS_AFTER_INDEX = 4

// Cards drawn with their media at high priority — the top of the feed, where the LCP image is.
// Every card below lazy-loads its media.
const PRIORITY_MEDIA_CARDS = 2

// Cards from here on skip rendering while offscreen (content-visibility). Those above stay
// fully rendered: they are on the first screen, and deferring them would delay the first paint.
const DEFERRED_RENDER_FROM_INDEX = 3

// How far a row's block time may sit before its ghost's own clock and still be that ghost's
// post — the browser and the chain never quite agree on the time
const GHOST_MATCH_SKEW_S = 60

// One author's face on the new-posts pill: paints with the picture the row carries, then the
// fetched profile replaces it, as the status strip does.
function PillFace({ row }) {
  const { profile } = useProfile(row.wallet_address, profileFallbackFromRow(row))
  return <Avatar className={styles['new-posts__face']} src={profile?.profileImage ?? row.profile_image} alt="" size={20} />
}

// First occurrence wins, so callers put the copy they want to keep first.
const dedupePosts = (list) => {
  const seen = new Set()
  return list.filter((post) => {
    const key = postKey(post)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Renders a single feed of posts: the unscoped "Home" feed, one locked to a
 * specific network (chainId), or the cross-network "premium" feed (posts with
 * an active HupBazaar listing — the bazaar page). Extracted from app/page.jsx so
 * it can be mounted per-tab from HomeTabStrip's tab dispatch.
 *
 * The posts are a list in the session post store (db/lists), one per feed scope, so every card
 * renders the newest copy of its post — an edit, or a refetch on the post page, shows up here
 * without this feed refetching. Pagination state stays local to the instance: multiple tabs
 * (Home, several network tabs) can exist at once, each with its own scope.
 */
export default function HomeFeedTab({
  feedMode = 'foryou',
  networkId = null,
  title = 'Home',
  changeDocumentTitle = false,
  // Section pages (bazaar) run wider so the feed lines up with their sibling tabs
  containerWidth = 'small',
  // Rendered at the top of the feed card, above the posts (home passes its compose prompt)
  lead = null,
  // Shown in place of the skeleton once a feed has loaded and turned out empty. Feeds that are
  // never empty in practice leave it null and keep the skeleton as before.
  emptyState = null,
}) {
  const { isBlocked } = useBlockedUsers()
  const feedRefreshNonce = usePostStore((state) => state.feedRefreshNonce)
  const authoredPostNonce = usePostStore((state) => state.authoredPostNonce)
  const pendingPosts = usePendingPosts()

  const mounted = useClientMounted()
  const { address: evmAddress } = useConnection()
  const solanaWallet = useSolanaWallet()
  const router = useRouter()

  const scopedNetworkId = feedMode === 'network' ? networkId : null
  // The viewer of a Solana feed is the Solana wallet — has_liked and the basket key off it
  const address = isSolanaNetworkId(scopedNetworkId) ? solanaWallet.address : evmAddress
  const feedType = feedMode === 'premium' ? 'premium' : feedMode === 'nft' ? 'nft' : feedMode === 'hupsters' ? 'hupsters' : null
  // Home-style feeds hide NFT-sale posts — those live in the dedicated NFTs tab.
  const excludeNft = feedMode === 'foryou' || feedMode === 'network'
  // Follows are LSP26 on an EVM chain, so a Solana feed has no one to suggest.
  const showSuggestions = feedMode === 'foryou' || (feedMode === 'network' && !isSolanaNetworkId(networkId))
  const feedCacheKey =
    feedMode === 'network' ? `network-${networkId}` : ['premium', 'nft', 'hupsters'].includes(feedMode) ? feedMode : 'foryou'
  const listScope = feedScope(feedCacheKey)

  // Feed snapshot from an earlier visit this session, if any. Safe to read in
  // an initializer: the store is in-memory, so it's always empty during SSR
  // hydration, and cache hits only ever happen on client-side remounts.
  const [initialCache] = useState(() => readFeedCache(feedCacheKey, address ?? null))

  // The scope whose list has been written for this viewer — by the snapshot above or a fetch.
  // Until then the stored list may be an expired visit's or another wallet's, so none of it shows.
  const [readyScope, setReadyScope] = useState(() => (initialCache ? listScope : null))
  const hasInitialized = readyScope === listScope
  const storedPosts = useListPosts(listScope)
  const posts = useMemo(() => ({ list: hasInitialized ? storedPosts : [] }), [hasInitialized, storedPosts])
  const postsLoaded = posts.list.length
  const [hasMore, setHasMore, hasMoreRef] = useStateRef(initialCache?.hasMore ?? false)
  const [isFetching, setIsFetching, isFetchingRef] = useStateRef(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [page, setPage, pageRef] = useStateRef(initialCache?.page ?? 1)
  const [newPostsQueue, setNewPostsQueue] = useState([])
  // First page failed. Without it a dead request leaves the skeleton shimmering forever, since
  // client fetch() is outside the framework's offline retry.
  const [loadError, setLoadError] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)

  // Latest loadMorePosts, re-synced every render: the scroll listener below is
  // registered once (on mount), so calling the callback directly would freeze
  // its closure — `address` still undefined pre-wagmi-reconnect (appended pages
  // then fetch without viewer_address and lose is_liked).
  const loadMorePostsRef = useRef(() => {})
  // The list as committed is read from the store at the moment a poll response lands
  // (getListPosts), so a merge or refresh that happened while the request was in flight is
  // already accounted for — otherwise those posts come straight back behind the pill.
  // Page 1 as the latest poll saw it; the merge restarts from it when it no longer overlaps the
  // list at all (more arrived than a page holds), instead of prepending across a hole.
  const pendingPageRef = useRef(null)
  // Polls can overtake each other on a slow gateway; only the newest response may speak.
  const pollSeqRef = useRef(0)
  // Raised each time the list starts over: another wallet, a refresh, the pill after a long gap.
  // A further page asked for before that belongs to the old list and is dropped when it lands.
  const generationRef = useRef(0)
  // When the last poll left, so a tab return can tell "been away a while" from "just glanced off".
  const lastPollAtRef = useRef(0)

  // Params of the feed data currently applied ("address|networkId"); the init
  // effect only fetches when they differ, so a cache hydration skips the mount
  // fetch while later address changes still refetch. Set on data application
  // (not fetch start) to stay correct under StrictMode's double-run.
  const appliedParamsRef = useRef(initialCache ? `${address ?? null}|${scopedNetworkId}` : null)
  const cacheSnapshotRef = useRef(null)
  const containerRef = useRef(null)
  // Where the reader was and how tall every card stood when they left; restored in place so the
  // feed repaints exactly as it was instead of jumping while cards regrow.
  const { snapshot, containerStyle, cardStyle, clearReservations } = useFeedScrollRestore({
    containerRef,
    restore: initialCache,
    ready: posts.list.length > 0,
  })

  // Snapshot the cacheable state every render for the save-on-exit cleanup below. The posts
  // themselves are already in the store; only whether there are any matters here.
  useEffect(() => {
    cacheSnapshotRef.current = { count: posts.list.length, page, hasMore, address: address ?? null }
  })

  useEffect(() => {
    // Read once per frame: each read forces a layout, and scroll events fire far denser than paints
    let frame = 0
    const checkNearEnd = () => {
      frame = 0
      const scrollElement = document.documentElement
      if (!scrollElement) return
      // Hidden under a post opened in place (PostOverlayHost): the window is scrolling the post
      if (containerRef.current && containerRef.current.getClientRects().length === 0) return

      const { scrollTop, clientHeight, scrollHeight } = scrollElement
      const SCROLL_THRESHOLD = 300

      if (scrollTop + clientHeight >= scrollHeight - SCROLL_THRESHOLD) {
        if (hasMoreRef.current && !isFetchingRef.current) {
          loadMorePostsRef.current()
        }
      }
    }

    const handleScroll = () => {
      if (!frame) frame = requestAnimationFrame(checkNearEnd)
    }

    if (mounted) {
      window.addEventListener('scroll', handleScroll, { passive: true })
      return () => {
        window.removeEventListener('scroll', handleScroll)
        if (frame) cancelAnimationFrame(frame)
      }
    }
  }, [mounted, hasMoreRef, isFetchingRef])

  // Page 1 makes the list exactly these rows (duplicates dropped by the store, first wins).
  const setInitialData = useCallback(
    (postsResponse) => {
      writeList(listScope, postsResponse?.data || [], { mode: 'replace' })
      setPage(1)
      setHasMore(postsResponse?.meta?.hasMore || false)
      setReadyScope(listScope)
    },
    [listScope, setHasMore, setPage],
  )

  const appendPosts = useCallback(
    (postsResponse) => {
      writeList(listScope, postsResponse?.data || [], { mode: 'append' })
      setHasMore(postsResponse?.meta?.hasMore || false)
    },
    [listScope, setHasMore],
  )

  // Pill merge: newer posts go on top and the pagination below stays exactly as it was —
  // routing this through setInitialData reset hasMore and killed infinite scroll.
  const prependPosts = useCallback(
    (newPosts) => {
      writeList(listScope, newPosts, { mode: 'prepend' })
    },
    [listScope],
  )

  // Snapshot this feed's state when it goes away — unmount (navigation to
  // another route, tab switch) or scope change (React reuses the instance when
  // jumping between two network tabs, so cleanup, not unmount, is the exit).
  useEffect(() => {
    return () => {
      const { count, ...state } = cacheSnapshotRef.current ?? {}
      if (!count) return
      saveFeedState(feedCacheKey, { ...state, ...snapshot() })
    }
  }, [feedCacheKey, snapshot])

  useEffect(() => {
    let cancelled = false
    const params = `${address ?? null}|${scopedNetworkId}`

    const initializeData = async () => {
      // Loading until page 1 is here, so scrolling can't ask for the next page by the old count
      const generation = ++generationRef.current
      setIsFetching(true)

      try {
        const postsRes = await getPosts(1, POSTS_PAGE_SIZE, scopedNetworkId, null, address, null, feedType, excludeNft)
        if (!cancelled) {
          setInitialData(postsRes)
          setLoadError(false)
          appliedParamsRef.current = params
        }
      } catch (error) {
        console.error('Initialization error:', error)
        // appliedParamsRef stays unset, so a retryNonce bump re-runs this effect and refetches.
        if (!cancelled) setLoadError(true)
      } finally {
        if (generation === generationRef.current) setIsFetching(false)
      }
    }

    // Skip when data for these params is already applied — either hydrated
    // from the session cache (posts + scroll position restored, so no page-1
    // refetch behind a shimmer; the background polling below surfaces anything new)
    // or fetched by a previous run of this effect.
    if (mounted && appliedParamsRef.current !== params) {
      initializeData()
    }

    return () => {
      cancelled = true
    }
    // Re-initializes whenever this tab's scope changes (e.g. mounted fresh per tab switch).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, address, scopedNetworkId, retryNonce])

  // Clearing the error first swaps the retry card back to the skeleton, so a retry looks like
  // the original load rather than a frozen button.
  const handleRetry = useCallback(() => {
    setLoadError(false)
    setRetryNonce((nonce) => nonce + 1)
  }, [])

  // Fetches page 1 and parks whatever the feed doesn't hold yet behind the "Show N posts" pill,
  // leaving the reader's scroll position untouched. Shared by the background poll and the
  // nonce below, which needs the same non-intrusive pull on demand.
  //
  // "New" is a set difference against the list as it stands when the response lands — not an
  // index hunt for a top-card id captured when the request left. The id hunt broke two ways: a
  // same-id post on another chain matched in its place, and a merge or refresh landing mid-flight
  // left the snapshot stale, so the posts just shown were queued a second time.
  const pollNewPosts = useCallback(async () => {
    const seq = ++pollSeqRef.current
    lastPollAtRef.current = Date.now()

    try {
      const response = await getPosts(1, POSTS_PAGE_SIZE, scopedNetworkId, null, address, null, feedType, excludeNft)
      if (seq !== pollSeqRef.current || !response.success) return

      const known = new Set(getListPosts(listScope).map(postKey))
      const fresh = dedupePosts(response.data).filter((post) => !known.has(postKey(post)))

      pendingPageRef.current = { data: response.data, hasMore: Boolean(response.meta?.hasMore) }
      // Keep the same empty array between quiet polls so the feed does not re-render on every tick.
      setNewPostsQueue((prev) => (prev.length === 0 && fresh.length === 0 ? prev : fresh))
    } catch (error) {
      console.error('Polling error:', error)
    }
  }, [address, scopedNetworkId, feedType, excludeNft, listScope])

  // Background polling for new posts. Skipping the tick while hidden loses nothing: every poll
  // rebuilds the queue from a fresh page 1, so the catch-up poll on visibilitychange sees
  // everything the skipped ticks would have.
  useEffect(() => {
    if (!mounted || !hasInitialized) return

    const pollWhenVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastPollAtRef.current < CATCH_UP_MIN_GAP_MS) return
      pollNewPosts()
    }

    const pollingInterval = setInterval(pollWhenVisible, POLL_INTERVAL_MS)
    document.addEventListener('visibilitychange', pollWhenVisible)

    return () => {
      clearInterval(pollingInterval)
      document.removeEventListener('visibilitychange', pollWhenVisible)
    }
  }, [mounted, hasInitialized, pollNewPosts])

  // Hover only: a touch-scroll starts on every card it crosses, so prefetching on touch fired a
  // request per card per swipe. On touch the tap itself opens the post, seeded from this row.
  const handlePostPrefetch = (item) => {
    router.prefetch(`/networks/${item.network_id}/${item.id}`)
  }

  const handlePostClick = (item) => {
    openPost(item, router)
  }

  const loadMorePosts = useCallback(async () => {
    if (isFetchingRef.current || !hasMoreRef.current) return

    setIsFetching(true)
    const nextPage = pageRef.current + 1
    const generation = generationRef.current

    try {
      const response = await getPosts(nextPage, POSTS_PAGE_SIZE, scopedNetworkId, null, address, null, feedType, excludeNft)
      if (generation !== generationRef.current) return

      if (response.success && response.data.length > 0) {
        appendPosts(response)
        setPage(nextPage)
      }
    } catch (error) {
      console.error('Error loading more posts:', error)
    } finally {
      if (generation === generationRef.current) setIsFetching(false)
    }
  }, [appendPosts, address, scopedNetworkId, feedType, excludeNft, hasMoreRef, isFetchingRef, pageRef, setIsFetching, setPage])

  useEffect(() => {
    loadMorePostsRef.current = loadMorePosts
  }, [loadMorePosts])

  const handleMergeNewPosts = useCallback(() => {
    if (newPostsQueue.length === 0) return

    const pending = pendingPageRef.current
    const pageKeys = new Set((pending?.data ?? []).map(postKey))
    const overlaps = getListPosts(listScope).some((post) => pageKeys.has(postKey(post)))

    if (pending && !overlaps) {
      // More arrived than one page holds: prepending would leave a hole between the two, so
      // the feed restarts from the server's page 1 the way a refresh does.
      generationRef.current += 1
      setIsFetching(false)
      setInitialData({ success: true, data: pending.data, meta: { hasMore: pending.hasMore } })
    } else {
      prependPosts(newPostsQueue)
    }

    setNewPostsQueue([])
    clearReservations()

    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [newPostsQueue, prependPosts, setInitialData, clearReservations, listScope, setIsFetching])

  // Always a real page-1 fetch. Draining the pill instead used to hand the author a queue that
  // was polled before their post existed, so the post itself surfaced one poll later — behind
  // a second pill.
  const refreshingRef = useRef(false)
  const handleManualRefresh = useCallback(async () => {
    // A double-click on the home link bumps the nonce twice; one page-1 fetch is enough.
    if (refreshingRef.current) return
    refreshingRef.current = true
    const generation = ++generationRef.current
    setIsRefreshing(true)
    setIsFetching(true)
    try {
      const postsRes = await getPosts(1, POSTS_PAGE_SIZE, scopedNetworkId, null, address, null, feedType, excludeNft)
      if (generation !== generationRef.current) return
      setInitialData(postsRes)
      setNewPostsQueue([])
      clearReservations()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      console.error('Refresh error:', error)
    } finally {
      refreshingRef.current = false
      if (generation === generationRef.current) setIsFetching(false)
      setIsRefreshing(false)
    }
  }, [address, scopedNetworkId, feedType, excludeNft, setInitialData, clearReservations, setIsFetching])

  // Refresh requested from outside (Aside home link while already at top).
  // Nonce ref guard: only fire on an actual bump, not on callback identity changes.
  const lastRefreshNonceRef = useRef(feedRefreshNonce)
  useEffect(() => {
    if (feedRefreshNonce === lastRefreshNonceRef.current) return
    lastRefreshNonceRef.current = feedRefreshNonce
    handleManualRefresh()
  }, [feedRefreshNonce, handleManualRefresh])

  // Pulling the top of the feed down runs the same page-1 refresh as the home link; the pull slot
  // carries the loader, so the inline spinner stays hidden for that refresh.
  const pullState = usePullToRefresh({ onRefresh: handleManualRefresh })

  // The viewer's own post just finished indexing (lib/postPublication.js). Merge it straight in
  // while they are still parked at the top — that is the whole point of the wait — but if they
  // have scrolled away in the meantime, queue it behind the pill instead of snatching the page.
  // Hidden under a post opened in place, window.scrollY is the post's, not the feed's: a quote
  // published from there must queue too, or the reader returns to a feed reset to the top.
  const handleAuthoredPost = useCallback(async () => {
    const hidden = containerRef.current?.getClientRects().length === 0
    if (!hidden && window.scrollY <= AUTHORED_MERGE_MAX_SCROLL_PX) await handleManualRefresh()
    else await pollNewPosts()
  }, [handleManualRefresh, pollNewPosts])

  // The viewer's own posts still in flight, drawn above the list as ghost cards. A ghost stops
  // being drawn the moment the row it resolved to is actually in this feed — that is the handover,
  // and doing it per feed means a tab that has not refreshed yet keeps its ghost instead of
  // blanking because some other tab got there first.
  //
  // A feed refresh can bring the row in before the indexer lookup has named it, so the row's
  // metadata (the pinned URI both share) counts as the handover too — otherwise ghost and row
  // sit there side by side. Only a row from around the ghost's own time counts: the same words
  // posted again pin to the same URI, and the older copy is not this post. A thread's first
  // part is the exception: its ghost keeps publishing
  // until the last part lands, and the row it already resolved to stays out of the list until then.
  const { ghostPosts, heldKeys } = useMemo(() => {
    const held = new Set()
    if (pendingPosts.length === 0) return { ghostPosts: [], heldKeys: held }
    // Only feeds a plain new post belongs in: the bazaar and NFT tabs list posts by what they
    // carry, which nothing can know before the post is indexed.
    if (feedMode !== 'foryou' && feedMode !== 'network') return { ghostPosts: [], heldKeys: held }

    const list = posts?.list ?? []
    const listedKeys = new Set(list.map(postKey))
    // The poll's queue too: a held thread part the indexer has not named yet still has to stay
    // out of the pill, or the author is told their own half-published thread is a new post.
    const candidates = newPostsQueue.length ? [...list, ...newPostsQueue] : list
    const rowByMetadata = (entry) =>
      candidates.find(
        (item) =>
          item.metadata === entry.metadata &&
          Number(item.network_id) === Number(entry.networkId) &&
          Date.parse(item.created_at) >= (entry.createdAt - GHOST_MATCH_SKEW_S) * 1000
      )
    const ghosts = pendingPosts.filter((entry) => {
      if (feedMode === 'network' && Number(entry.networkId) !== Number(networkId)) return false
      const matched = entry.resolvedKey ? null : rowByMetadata(entry)
      const rowKey = entry.resolvedKey ?? (matched ? postKey(matched) : null)
      if (entry.held && entry.status === 'publishing' && rowKey) {
        held.add(rowKey)
        return true
      }
      return !(rowKey && listedKeys.has(rowKey))
    })
    return { ghostPosts: ghosts, heldKeys: held }
  }, [pendingPosts, posts.list, newPostsQueue, feedMode, networkId])
  const visiblePosts = useMemo(
    () => (posts.list ?? []).filter((item) => !heldKeys.has(postKey(item)) && !isBlocked(item.wallet_address) && !isBlocked(item.repost_original?.wallet_address)),
    [posts.list, heldKeys, isBlocked]
  )
  // A held row is the author's own thread mid-publish, already drawn as its ghost — not news.
  // Once the thread is released, the authored-post pull surfaces it the ordinary way.
  const pillPosts = useMemo(
    () => newPostsQueue.filter((item) => !heldKeys.has(postKey(item)) && !isBlocked(item.wallet_address) && !isBlocked(item.repost_original?.wallet_address)),
    [newPostsQueue, heldKeys, isBlocked]
  )
  const pillCount = pillPosts.length
  // Newest authors first, each once
  const pillFaces = useMemo(() => {
    const seen = new Set()
    const faces = []
    for (const item of pillPosts) {
      const key = item.wallet_address?.toLowerCase()
      if (!key || seen.has(key)) continue
      seen.add(key)
      faces.push(item)
      if (faces.length === PILL_MAX_FACES) break
    }
    return faces
  }, [pillPosts])

  const hasPill = pillCount > 0

  const lastAuthoredNonceRef = useRef(authoredPostNonce)
  useEffect(() => {
    if (authoredPostNonce === lastAuthoredNonceRef.current) return
    lastAuthoredNonceRef.current = authoredPostNonce
    handleAuthoredPost()
  }, [authoredPostNonce, handleAuthoredPost])

  return (
    <div className={styles.page} ref={containerRef} style={containerStyle}>
      <PageTitle name={title} changeDocumentTitle={changeDocumentTitle} spacer={false} showInHeader={false} />

      <div className={clsx('__container')} data-width={containerWidth}>
        {hasPill && (
          <div className={styles['new-posts']}>
            <button
              type="button"
              className={styles['new-posts__pill']}
              onClick={handleMergeNewPosts}
              aria-label={`See ${pillCount} new post${pillCount > 1 ? 's' : ''}`}
            >
              {/* Faces and the arrow share one overlapping stack: the arrow is its last disc */}
              <span className={styles['new-posts__stack']} aria-hidden="true">
                {pillFaces.map((row) => (
                  <PillFace key={row.wallet_address} row={row} />
                ))}
                <span className={styles['new-posts__arrow']}>
                  <ArrowUpIcon size={11} weight="bold" />
                </span>
              </span>
              <span className={styles['new-posts__label']}>See {pillCount} more {pillCount === 1 ? 'post' : 'posts'}</span>
            </button>
          </div>
        )}

        <div className={clsx(styles.tabContent, styles.feedTab, 'relative')}>
          <div className={clsx(styles.page, 'motion-slideDownIn')}>
            <div className={clsx('__container', styles.page__container)} data-width={containerWidth}>
              <PullToRefresh {...pullState} label="Refreshing feed" />
              {lead}
              {isRefreshing && !pullState.isRefreshing && (
                <div className={clsx(styles.refreshSpinnerWrap, 'animate fade')}>
                  <FeedSpinner size={24} label="Refreshing feed" />
                </div>
              )}

            {ghostPosts.map((entry) => (
              <section key={entry.id} className={styles.post}>
                <PendingPost entry={entry} />
                {visiblePosts?.length > 0 && <hr />}
              </section>
            ))}

            {postsLoaded === 0 &&
              (loadError ? <FeedError onRetry={handleRetry} /> : hasInitialized && emptyState ? emptyState : <PostSkeletonGrid count={14} />)}

            {hasInitialized && postsLoaded > 0 && visiblePosts.length === 0 && <p>No posts to show. You can unblock users from their profiles.</p>}

            {visiblePosts?.map((item, i) => (
              <Fragment key={postKey(item)}>
                <section
                  // What the scroll restore anchors to and measures; see useFeedScrollRestore.
                  data-post-key={postKey(item)}
                  style={cardStyle(postKey(item))}
                  // Restored feeds must repaint identically in place — no entrance replay.
                  className={clsx(styles.post, i >= DEFERRED_RENDER_FROM_INDEX && styles['post--deferred'], !initialCache && ['animate', 'fade'])}
                  onPointerDown={rememberCardPointerDown}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (isTextSelectionDrag(e)) return
                    handlePostClick(item)
                  }}
                  onMouseEnter={() => handlePostPrefetch(item)}
                >
                  <PostCard
                    item={item}
                    networkName={item.network_name}
                    actions={['like', 'comment', 'share', 'repost', 'tip', 'view', 'quote', 'bookmark']}
                    mediaPriority={i < PRIORITY_MEDIA_CARDS}
                  />
                  {i < visiblePosts.length - 1 && <hr />}
                </section>
                {showSuggestions && i === SUGGESTIONS_AFTER_INDEX && i < visiblePosts.length - 1 && <WhoToFollow />}
              </Fragment>
            ))}
          </div>

          {hasMore && (
            <div className="flex justify-content-center p-100">
              <button
                className={clsx(styles.loadMore)}
                onClick={(e) => {
                  e.stopPropagation()
                  loadMorePosts()
                }}
                disabled={isFetching}
              >
                {isFetching ? <><FeedSpinner size={16} /> Loading...</> : 'Load More'}
              </button>
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  )
}
