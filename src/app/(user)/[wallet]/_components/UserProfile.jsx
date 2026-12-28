'use client'

import { Spinner } from '@/components/Loading'
import Link from 'next/link'
import { isEvmAddress, isSolanaAddress, sameAddress, shortAddress } from '@/lib/address'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useProfilePin } from '@/hooks/useProfilePin'
import { useSolanaWalletStore } from '@/stores/useSolanaWalletStore'
import { SOLANA_DEVNET_ID, solanaExplorerUrl } from '@/config/solana'
import { useEffect, useLayoutEffect, useState, useCallback, useMemo, lazy, useRef } from 'react'
import useSWR from 'swr'
import { useParams, useRouter } from 'next/navigation'
import { getPosts, getPostCount, recordProfileView } from '@/lib/api'
import { useChatDockStore } from '@/stores/useChatDockStore'
import { initHupContract } from '@/lib/communication'
import { useClientMounted } from '@/hooks/useClientMount'
import { useFeedScrollRestore } from '@/hooks/useFeedScrollRestore'
import { feedScope, readFeedCache, saveFeedCache, saveFeedState } from '@/db/feedCache'
import { invalidateLists, useListPosts, writeList } from '@/db/lists'
import { PostCard } from '@/components/Post'
import { getActiveChain } from '@/lib/communication'
import { CommunityBadge } from '@/components/Profile'
import { useBalance, useConnection, useDisconnect } from 'wagmi'
import { ThreeDotIcon } from '@/components/Icons'
import UPlogo from '@/../public/up.png'
import { rememberCardPointerDown, isTextSelectionDrag } from '@/lib/cardClick'
import AssetsTab from '@/components/tabs/AssetsTab'
import PostSkeletonGrid from '@/components/ui/PostSkeleton'
import { openPost } from '@/stores/usePostOverlayStore'
import UniversalIdentity from '@/components/ui/UniversalIdentity/UniversalIdentity'
import { useProfile } from '@/hooks/useProfile'
import { useFollowState } from '@/hooks/useFollowState'
import AgentBadge from '@/components/ui/AgentBadge'
import AchievementBadge from '@/components/ui/AchievementBadge'
import AgentIdentityChip from '@/components/ui/AgentIdentityChip'
import { nameLogoPixels } from '@/components/ui/nameBadgeSize'
import PremiumBadge from '@/components/ui/PremiumBadge'
import Avatar from '@/components/ui/Avatar'
import clsx from 'clsx'
import StatusEditorSheet, { describeStatus } from '@/components/status/StatusEditorSheet'
import ProfileMenu from './ProfileMenu'
import FollowListDialog from './FollowListDialog'
import ReplyContext from '@/components/ReplyContext'
import ProfileLinks from './ProfileLinks'
import PremiumNudge from './PremiumNudge'
import ProfileSetup from './ProfileSetup'
import ProfileEditor from './editor/ProfileEditor'
import ProfileAbout from './ProfileAbout'
import ProfileGlance from './ProfileGlance'
import ProfileMusic from './ProfileMusic'
import ProfileTabs, { tabId } from './ProfileTabs'
import useMediaQuery from '@/hooks/useMediaQuery'
import { useStateRef } from '@/hooks/useStateRef'
import { useArtistsOf } from '@/hooks/useMusic'
import BirthdayConfetti from '@/components/ui/BirthdayConfetti'
import { CakeIcon, MapPinIcon, PushPinIcon, SparkleIcon } from '@phosphor-icons/react'
import DecorationsSheet from '@/components/decorations/DecorationsSheet'
import IntroEditorSheet from '@/components/intro/IntroEditorSheet'
import ProfileIntro from '@/components/intro/ProfileIntro'
import ReportSheet from '@/components/ReportSheet'
import AvatarViewer from '@/components/ui/AvatarViewer'
import { introSubject } from '@/lib/contentReports'
import { formatBirthday, isBirthdayToday } from '@/lib/birthday'
import { coverObjectPosition, readCoverPosition } from '@/lib/coverPosition'
import styles from './UserProfile.module.scss'

// import SettingsTab from '@/components/tabs/SettingsTab'
// const SettingsTab = lazy(() => import('@/components/tabs/SettingsTab'))
// todo: this cause to handle loading.jsx again

// Must stay consistent across all getPosts() calls: the API's offset is (page - 1) * limit,
// so mixing page sizes shifts the offset and re-fetches an already-loaded window.
const POSTS_PAGE_SIZE = 20

// Follower and view counts, e.g. 47.7K
const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

// From here on About has room beside the posts; must match .page__beside in the stylesheet
const BESIDE_QUERY = '(min-width: 1280px)'

/** The total a paginated list says it has, for lists whose rows are not wanted yet. */
const readTotal = async (url) => {
  const answer = await (await fetch(url)).json()
  if (!answer.success) throw new Error(answer.error || 'Request failed')
  return answer.meta.total
}

/**
 * Posts, Replies and Reposts are the same wallet-scoped feed under a different post_type filter,
 * so all of those tabs ride this hook. Every tab's badge count loads with the page (a count-only
 * request), but its posts wait until the tab is opened (`enabled`) and load page 1 then.
 * A loaded tab keeps its pages, so switching back to it never refetches.
 *
 * Like the home feed (tabs/HomeFeedTab), the posts live as a list in the session post store, so
 * every card renders the newest copy of its post: a save, like or delete made in a post opened
 * on top of the profile shows here at once. On exit only the pagination state is recorded; the
 * next visit repaints the loaded pages from the store instead of refetching page 1. (Saving local
 * copies on exit, as this used to, wrote stale rows back over whatever the reader had just done.)
 */
const useProfileFeed = ({ wallet, viewer, postType, enabled }) => {
  const cacheKey = `profile-${wallet}-${postType}`
  const listScope = feedScope(cacheKey)
  // In-memory store: always empty during hydration, so cache hits only happen on client remounts.
  const [initialCache] = useState(() => readFeedCache(cacheKey, viewer ?? null))

  // The scope whose list has been written for this viewer — by the snapshot above or a fetch.
  // Until then the stored list may be an expired visit's or another wallet's, so none of it shows.
  const [readyScope, setReadyScope] = useState(() => (initialCache ? listScope : null))
  const isLoaded = readyScope === listScope
  const storedPosts = useListPosts(listScope)
  const posts = useMemo(() => ({ list: isLoaded ? storedPosts : [] }), [isLoaded, storedPosts])
  const [total, setTotal] = useState(initialCache?.total ?? 0)
  const [pinnedPostKey, setPinnedPostKey] = useState(initialCache?.pinnedPostKey ?? null)
  const [revision, setRevision] = useState(0)
  const generation = useRef(0)
  const [page, setPage, pageRef] = useStateRef(initialCache?.page ?? 1)
  const [hasMore, setHasMore, hasMoreRef] = useStateRef(initialCache?.hasMore ?? false)
  const [isFetching, setIsFetching, isFetchingRef] = useStateRef(false)

  // Params the applied data was fetched for; the mount effect only fetches when they differ, so a
  // cache hydration skips the page-1 fetch while a viewer change still refetches.
  const appliedParamsRef = useRef(initialCache ? `${wallet}|${viewer ?? null}|${postType}` : null)
  const cacheSnapshotRef = useRef(null)

  useEffect(() => {
    cacheSnapshotRef.current = { total, page, hasMore, pinnedPostKey, loaded: isLoaded, address: viewer ?? null }
  })

  // An empty feed is cached too once its first page has answered: a profile with no reposts would
  // otherwise refetch that empty page on every visit.
  useEffect(() => {
    return () => {
      const { loaded, ...state } = cacheSnapshotRef.current ?? {}
      if (!loaded) return
      saveFeedState(cacheKey, state)
    }
  }, [cacheKey])

  const loadMore = useCallback(async () => {
    if (isFetchingRef.current || !hasMoreRef.current) return

    setIsFetching(true)
    const nextPage = pageRef.current + 1
    const requestGeneration = generation.current

    try {
      const response = await getPosts(nextPage, POSTS_PAGE_SIZE, null, wallet, viewer, null, null, false, postType)
      if (requestGeneration !== generation.current) return

      if (response.success && response.data.length > 0) {
        // The store dedupes on (network_id, id) — posts are keyed per network — first copy wins
        writeList(listScope, response.data, { mode: 'append' })
        setPage(nextPage)
      }
      setHasMore(response?.meta?.hasMore || false)
    } catch (error) {
      console.error('Error loading more posts:', error)
    } finally {
      if (requestGeneration === generation.current) setIsFetching(false)
    }
  }, [wallet, viewer, postType, listScope, hasMoreRef, isFetchingRef, pageRef, setHasMore, setIsFetching, setPage])

  // The badge loads with the page, open or not: one COUNT(*) per tab, no posts. Skipped when a
  // cached visit already knows the total; a fetched page 1 overwrites it with the same number.
  const countParamsRef = useRef(initialCache ? `${wallet}|${viewer ?? null}|${postType}` : null)
  useEffect(() => {
    if (!wallet) return
    const params = `${wallet}|${viewer ?? null}|${postType}`
    if (countParamsRef.current === params) return
    let cancelled = false

    getPostCount(wallet, viewer, postType)
      .then((count) => {
        if (cancelled) return
        countParamsRef.current = params
        setTotal(count)
      })
      .catch((error) => console.error('Error loading post count:', error))

    return () => {
      cancelled = true
    }
  }, [wallet, viewer, postType])

  // A replaced pin changes page boundaries. Discard in-flight pages and restart from page one.
  const refresh = () => {
    generation.current += 1
    appliedParamsRef.current = null
    invalidateLists(listScope)
    setReadyScope(null)
    setHasMore(false)
    setRevision((value) => value + 1)
  }

  // Waits for the tab to open. Re-runs when the viewer connects so has_liked/has_bookmarked flags
  // reflect their wallet.
  useEffect(() => {
    if (!enabled) return
    const params = `${wallet}|${viewer ?? null}|${postType}`
    if (appliedParamsRef.current === params) return
    let cancelled = false
    // The list starts over: older pages still on their way are dropped, and it counts as loading
    // until page 1 is here, so scrolling can't ask for the next page by the old count
    const requestGeneration = ++generation.current
    setIsFetching(true)

    getPosts(1, POSTS_PAGE_SIZE, null, wallet, viewer, null, null, false, postType)
      .then((res) => {
        if (cancelled) return
        setTotal(res.meta?.total ?? res.meta?.count ?? 0)
        setPinnedPostKey(res.meta?.pinnedPostKey ?? null)
        writeList(listScope, res.data || [], { mode: 'replace' })
        setPage(1)
        setHasMore(res.meta?.hasMore || false)
        appliedParamsRef.current = params
        setReadyScope(listScope)
      })
      .catch((error) => {
        console.error('Error loading posts:', error)
        // Settle on the empty state rather than shimmer forever; appliedParamsRef stays unset,
        // so the next visit refetches.
        if (cancelled) return
        writeList(listScope, [], { mode: 'replace' })
        setReadyScope(listScope)
      })
      .finally(() => {
        if (requestGeneration === generation.current) setIsFetching(false)
      })

    return () => {
      cancelled = true
    }
  }, [enabled, wallet, viewer, postType, listScope, revision, setHasMore, setIsFetching, setPage])

  return { posts, total, hasMore, isFetching, isLoaded, loadMore, refresh, pinnedPostKey, restored: Boolean(initialCache) }
}

/**
 * @param {Object} props
 * @param {string} [props.address] The wallet this page is about, already resolved from the route
 *   segment — which may have been a handle. Everything below is keyed by address, never by what
 *   was in the URL.
 * @param {boolean} [props.hasCover] Whether the profile has a cover, for its place while it loads.
 */
export default function UserProfile({ address: routeAddress, provisional = false, hasCover = false }) {
  const params = useParams()
  const profileAddress = routeAddress || params.wallet
  const router = useRouter()
  const { address: evmAddress } = useConnection()
  // The viewer is the wallet for the active network; the balance card stays EVM
  const { address, isConnected } = useActiveWallet()
  const { web3, contract } = initHupContract()
  const activeChain = getActiveChain()
  const balance = useBalance({
    address: evmAddress,
  })

  // The tab and viewport the reader left this profile on, alongside the feeds' own snapshots.
  const pageCacheKey = `profile-${profileAddress}`
  const [initialPageCache] = useState(() => readFeedCache(pageCacheKey, address ?? null))
  const [openedTab, setActiveTab] = useState(initialPageCache?.activeTab ?? 'posts')
  const containerRef = useRef(null)
  const tabsRef = useRef(null)
  const panelRef = useRef(null)

  // The field the profile editor opens at, '' for its beginning. Null while it is closed
  const [editingFrom, setEditingFrom] = useState(null)
  // The steps are saved with an EVM wallet's signature, so only its owner gets them
  const canSetUp = Boolean(isConnected && isEvmAddress(profileAddress) && sameAddress(address, profileAddress))
  // Keyed by its URL, so anything else on the page showing this number shares the one request
  const { data: followingCount } = useSWR(canSetUp ? `/api/v1/users/${profileAddress}/following?limit=1` : null, readTotal, { revalidateOnFocus: false })

  const isAboutBeside = useMediaQuery(BESIDE_QUERY)
  const music = useArtistsOf(isEvmAddress(profileAddress) ? profileAddress : null)
  // A window made wider moves About out of the tabs, and a last song taken down takes the tab with it
  const isTabGone = (openedTab === 'about' && isAboutBeside) || (openedTab === 'music' && music.isLoaded && music.songs === 0)
  const activeTab = isTabGone ? 'posts' : openedTab

  const feedProps = (tab, postType) => ({ wallet: profileAddress, viewer: address, postType, enabled: activeTab === tab })
  const postsFeed = useProfileFeed(feedProps('posts', 'original'))
  const profilePin = useProfilePin(profileAddress, postsFeed)
  const repostsFeed = useProfileFeed(feedProps('reposts', 'repost'))
  const repliesFeed = useProfileFeed(feedProps('replies', 'reply'))
  const mediaFeed = useProfileFeed(feedProps('media', 'media'))

  const FEEDS_BY_TAB = { posts: postsFeed, replies: repliesFeed, media: mediaFeed, reposts: repostsFeed }
  const activeFeed = FEEDS_BY_TAB[activeTab] ?? null
  const { snapshot, containerStyle, cardStyle } = useFeedScrollRestore({
    containerRef,
    restore: initialPageCache,
    // A feed tab restores once its cards are in the tree; the other tabs go by offset alone.
    ready: activeFeed ? activeFeed.posts.list.length > 0 : true,
  })

  const pageSnapshotRef = useRef(null)
  useEffect(() => {
    pageSnapshotRef.current = { activeTab, address: address ?? null }
  })

  useEffect(() => {
    return () => {
      saveFeedCache(pageCacheKey, { ...pageSnapshotRef.current, ...snapshot() })
    }
  }, [pageCacheKey, snapshot])

  const TABS_DATA = [
    { id: 'posts', label: 'Posts', count: postsFeed.total },
    { id: 'replies', label: 'Replies', count: repliesFeed.total },
    { id: 'media', label: 'Media', count: mediaFeed.total },
    ...(music.songs > 0 ? [{ id: 'music', label: 'Music', count: music.songs }] : []),
    { id: 'reposts', label: 'Reposts', count: repostsFeed.total },
    { id: 'assets', label: 'Assets' },
    ...(isAboutBeside ? [] : [{ id: 'about', label: 'About', narrowOnly: true }]),
  ]

  /* A tab opened from halfway down another one begins at its own beginning, right under the row of
     tabs. Nothing moves while the top of the profile is still in view. */
  const shownTabRef = useRef(activeTab)
  useLayoutEffect(() => {
    if (shownTabRef.current === activeTab) return
    shownTabRef.current = activeTab
    const start = panelRef.current.getBoundingClientRect().top - tabsRef.current.getBoundingClientRect().bottom
    if (start < 0) window.scrollBy({ top: start, behavior: 'instant' })
  }, [activeTab])

  // From the line in the header, which is above the tabs: they may still be below the screen
  const openAbout = () => {
    setActiveTab('about')
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    tabsRef.current.scrollIntoView({ block: 'start', behavior: isCalm ? 'instant' : 'smooth' })
  }

  // Only the post feeds paginate; the other tabs opt out of the scroll listener entirely.
  const activeFeedLoadMore = activeFeed?.loadMore ?? null

  // Same infinite-scroll trigger as the home feed: load the next page when the
  // viewport nears the bottom of the document.
  useEffect(() => {
    if (!activeFeedLoadMore) return

    // Read once per frame: each read forces a layout, and scroll events fire far denser than paints
    let frame = 0
    const checkNearEnd = () => {
      frame = 0
      // Hidden under a post opened in place (PostOverlayHost): the window is scrolling the post
      if (containerRef.current && containerRef.current.getClientRects().length === 0) return
      const { scrollTop, clientHeight, scrollHeight } = document.documentElement
      const SCROLL_THRESHOLD = 300

      if (scrollTop + clientHeight >= scrollHeight - SCROLL_THRESHOLD) {
        activeFeedLoadMore()
      }
    }
    const handleScroll = () => {
      if (!frame) frame = requestAnimationFrame(checkNearEnd)
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', handleScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [activeFeedLoadMore])

  useEffect(() => {
    recordProfileView(profileAddress, address || null)
  }, [profileAddress])

  const handlePostPrefetch = (postId, chainId) => {
    router.prefetch(`/networks/${chainId}/${postId}`)
  }

  // Opens the post in place, the way the home feed does. The old relative push
  // (`networks/…`, no leading slash) only landed right because profile paths sit one level deep.
  const handlePostClick = (item) => {
    openPost(item, router)
  }

  return (
    <>
      <div className={`${styles.page} ms-motion-slideDownIn`}>
        <div className={`__container ${styles.page__container}`} data-width={`small`} ref={containerRef} style={containerStyle}>
          <div className={`${styles.profileWrapper}`}>
            <Profile
              addr={profileAddress}
              provisional={provisional}
              hasCover={hasCover}
              onOpenAbout={isAboutBeside ? undefined : openAbout}
              isEditing={editingFrom !== null}
              onEdit={() => setEditingFrom('')}
            />
          </div>

          <ProfileTabs ref={tabsRef} tabs={TABS_DATA} active={activeTab} onOpen={setActiveTab} />

          <div ref={panelRef} role="tabpanel" className={styles.page__panel} aria-labelledby={tabId(activeTab)}>
            {activeTab === 'posts' && (
              <div className={`${styles.tabContent} ${styles.postTab} relative`}>
                {canSetUp && (
                  <ProfileSetup
                    key={profileAddress}
                    address={profileAddress}
                    followingCount={followingCount}
                    onEditProfile={setEditingFrom}
                    onPosted={postsFeed.refresh}
                  />
                )}
                <PostFeed feed={postsFeed} profilePin={profilePin} emptyLabel="posts" cardStyle={cardStyle} onPostClick={handlePostClick} onPostPrefetch={handlePostPrefetch} />
              </div>
            )}

            {activeTab === 'replies' && (
              <div className={`${styles.tabContent} ${styles.postTab} relative`}>
                <PostFeed feed={repliesFeed} emptyLabel={`replies`} cardStyle={cardStyle} onPostClick={handlePostClick} onPostPrefetch={handlePostPrefetch} />
              </div>
            )}

            {activeTab === 'media' && (
              <div className={`${styles.tabContent} ${styles.postTab} relative`}>
                <PostFeed feed={mediaFeed} emptyLabel={`media`} cardStyle={cardStyle} onPostClick={handlePostClick} onPostPrefetch={handlePostPrefetch} />
              </div>
            )}

            {activeTab === 'assets' && (
              <div className={`${styles.tabContent} ${styles.assets} relative`}>
                {/* The resolved wallet, never the URL segment: most profiles are reached as /@handle,
                    and a handle read as an address skipped the balance read entirely, leaving
                    "No tokens yet" on wallets the header showed holding thousands */}
                <AssetsTab walletAddress={profileAddress} />
              </div>
            )}

            {activeTab === 'music' && (
              <div className={styles.plainTab}>
                <ProfileMusic owner={profileAddress} artists={music.artists} isOwn={sameAddress(address, profileAddress)} />
              </div>
            )}

            {activeTab === 'about' && (
              <div className={styles.plainTab}>
                <ProfileAbout address={profileAddress} />
              </div>
            )}

            {activeTab === 'reposts' && (
              <div className={`${styles.tabContent} ${styles.postTab} ${styles.reposts} relative`}>
                <PostFeed feed={repostsFeed} emptyLabel={`reposts`} cardStyle={cardStyle} onPostClick={handlePostClick} onPostPrefetch={handlePostPrefetch} />
              </div>
            )}
          </div>
        </div>

        {isAboutBeside && (
          <aside className={styles.page__beside} aria-label="About">
            <div className={styles.page__stay}>
              <ProfileAbout address={profileAddress} cards />
            </div>
          </aside>
        )}
      </div>

      {/* Beside the page and not in it, where the buttons lose their borders */}
      {editingFrom !== null && <ProfileEditor wallet={profileAddress} startAt={editingFrom} onExited={() => setEditingFrom(null)} />}
    </>
  )
}

/**
 * Paginated post list shared by the Posts and Reposts tabs — a repost row renders
 * through the same <PostCard> as the home feed, which resolves it to the original it points at.
 * @param {*} param0
 * @returns
 */
// Cards from here on skip rendering while offscreen; the profile header pushes the feed far
// enough down that only the first couple are ever on the first screen
const DEFERRED_RENDER_FROM_INDEX = 2

// Cards whose media loads at high priority (see MediaGallery's `priority`)
const PRIORITY_MEDIA_CARDS = 1

const PostFeed = ({ feed, profilePin, emptyLabel, cardStyle, onPostClick, onPostPrefetch }) => {
  // Shimmer until the first page settles so the empty state can't flash mid-fetch. The grid's
  // default count fills a tall screen; six rows left the bottom of the page bare.
  if (feed.posts.list.length === 0) return feed.isLoaded ? <NoData name={emptyLabel} /> : <PostSkeletonGrid />

  return (
    <>
      <div className={`${styles.grid} flex flex-column`}>
        {feed.posts.list.map((item, i) => {
          const key = `${item.network_id}:${item.id}`
          return (
            <section
              key={key}
              // What the scroll restore anchors to and measures; see useFeedScrollRestore.
              data-post-key={key}
              style={cardStyle(key)}
              // Restored feeds must repaint identically in place — no entrance replay.
              // Cards below the profile header and first post skip rendering while offscreen
              className={clsx(styles.post, i >= DEFERRED_RENDER_FROM_INDEX && styles['post--deferred'], !feed.restored && ['animate', 'fade'])}
              onPointerDown={rememberCardPointerDown}
              onClick={(e) => {
                if (isTextSelectionDrag(e)) return
                onPostClick(item)
              }}
              // Hover only: a touch-scroll starts on every card it crosses, so prefetching on
              // touch fired a request per card per swipe
              onMouseEnter={() => onPostPrefetch(item.id, item.network_id)}
            >
              {feed.pinnedPostKey === key && (
                <div className={styles.post__pin}>
                  <PushPinIcon size={15} weight="fill" aria-hidden="true" />
                  Pinned
                </div>
              )}
              <ReplyContext parent={item.reply_parent} />
              <PostCard
                item={item}
                profilePin={profilePin}
                networkName={item.network_name}
                actions={['like', 'comment', 'share', 'repost', 'tip', 'view', 'quote', 'bookmark']}
                // The profile header fills most of the first screen, so only the first card's
                // media can be in view on load
                mediaPriority={i < PRIORITY_MEDIA_CARDS}
              />
              {i < feed.posts.list.length - 1 && <hr />}
            </section>
          )
        })}
      </div>

      {feed.hasMore && (
        <div className="flex justify-content-center p-100">
          <button className={styles.loadMore} onClick={feed.loadMore} disabled={feed.isFetching}>
            {feed.isFetching ? <><Spinner size={16} color="currentColor" /> Loading...</> : 'Load More'}
          </button>
        </div>
      )}
    </>
  )
}

/**
 * No data in tab content
 * @param {*} param0
 * @returns
 */
const NoData = ({ name }) => {
  return (
    <div className={`${styles.tabContent} ${styles.posts} d-f-c`}>
      <p style={{ color: `var(--gray-400)` }}>No {name} yet.</p>
    </div>
  )
}

const Nav = ({ item }) => {
  const [showPostDropdown, setShowPostDropdown] = useState()

  return (
    <div className={`relative`}>
      <button
        className={`${styles.btnPostMenu} rounded`}
        onClick={(e) => {
          e.stopPropagation()
          setShowPostDropdown(!showPostDropdown)
        }}
      >
        <ThreeDotIcon />
      </button>

      {showPostDropdown && (
        <div className={`${styles.postDropdown} animate fade flex flex-column align-items-center justify-content-start gap-050`}>
          <ul>
            <li>
              <Link href={`p/${item.postId}`}>View post</Link>
            </li>
          </ul>
        </div>
      )}
    </div>
  )
}
/**
 * Loading state for the profile block. It mirrors the real markup below — same
 * containers, same avatar sizing — so the block occupies its final footprint and
 * the page doesn't jump when the profile resolves. Bars use the global `shimmer`
 * treatment, matching the post skeleton.
 */
const ProfileSkeleton = ({ hasCover, withGlance }) => (
  <section className={clsx(styles.profile, styles.profileSkeleton, 'relative flex flex-column align-items-start justify-content-start')} aria-hidden="true">
    {hasCover && <div className={clsx('shimmer', styles.profile__cover)} />}

    <header className={clsx(styles.profile__identity, hasCover && styles['profile__identity--over'])}>
      <div className="flex-1 flex flex-column align-items-start justify-content-center gap-025">
        <div className={clsx('shimmer rounded', styles.profileSkeleton__name)} />
        <div className={clsx('shimmer rounded', styles.profileSkeleton__wallet)} />
      </div>

      <div className={clsx(styles.profile__pfp, 'rounded relative')}>
        <div className={clsx('shimmer', styles.profileSkeleton__pfp)} />
      </div>
    </header>

    <div className={styles.profileSkeleton__bio}>
      <div className={clsx('shimmer rounded', styles.profileSkeleton__bioLine)} />
      <div className={clsx('shimmer rounded', styles.profileSkeleton__bioLine, styles['profileSkeleton__bioLine--short'])} />
    </div>

    <footer className={styles.profileSkeleton__footer}>
      <div className={clsx('shimmer rounded', styles.profileSkeleton__stats)} />
      <div className={clsx('shimmer', styles.profileSkeleton__actions)} />
      {withGlance && <div className={clsx('shimmer', styles.profileSkeleton__glance)} />}
    </footer>
  </section>
)

/**
 * Detailed Profile View Layer
 * Handles data mapping for local profiles and native LUKSO Universal Profiles.
 * @param {Object} props
 * @param {string} props.addr
 * @param {boolean} [props.provisional]
 * @param {boolean} [props.hasCover]
 * @param {() => void} [props.onOpenAbout] Where About is a tab. Without it, About stands beside the posts.
 * @param {boolean} props.isEditing Whether the profile editor is open; held by the page, whose setup steps open it too.
 * @param {() => void} props.onEdit Opens it.
 */
const Profile = ({ addr, provisional = false, hasCover = false, onOpenAbout, isEditing, onEdit }) => {
  const [data, setData] = useState(null)
  const [isItUp, setIsItUp] = useState(false)
  const [viewCount, setViewCount] = useState(null)
  const [birthdayBurstKey, setBirthdayBurstKey] = useState(0) // bumped to replay the confetti burst on tap
  // A cover whose bytes have died counts as no cover: the strip collapses rather than showing a
  // broken image where the profile's own header should be.
  const [coverFailed, setCoverFailed] = useState(false)
  const followListDialogRef = useRef(null)
  const introEditorRef = useRef(null)
  const pictureViewerRef = useRef(null)
  const decorationsRef = useRef(null)
  const reportRef = useRef(null)

  const params = useParams()
  // Self-view and disconnect follow the active network's wallet
  const { address, isConnected, kind: walletKind } = useActiveWallet()
  const selfView = Boolean(isConnected && address && sameAddress(address, addr))
  const { disconnect: disconnectEvm } = useDisconnect()
  const disconnectSolana = useSolanaWalletStore((state) => state.disconnect)
  const activeChain = getActiveChain()
  const { profile, isLoading, mutate } = useProfile(addr)

  useEffect(() => {
    fetch(`/api/v1/users/${addr}/view`)
      .then((r) => r.json())
      .then((res) => res.success && setViewCount(res.total))
      .catch(() => {})
  }, [addr])

  // A new cover deserves its own chance to load — without this, one dead picture would hide
  // every replacement the user saved after it.
  useEffect(() => setCoverFailed(false), [profile?.profileHeader])

  /* A profile opened by address writes its handle into the address bar once it knows it. Plenty of
     links can only carry an address — an @mention stores one by design, and so does every link
     shared before its owner claimed a handle — and they all land on the right page either way;
     this is what makes the URL they leave behind the canonical one. replaceState rather than a
     route change: the page is already the right page, so re-running the route would cost a
     loading state to arrive back where it is. */
  useEffect(() => {
    // Painted from the route's loading state, a navigation is still in flight; rewriting the URL
    // under it would race the router. The real page that replaces this one does it instead.
    if (provisional || !profile?.username || typeof window === 'undefined') return
    // The editor has an entry of its own on the history (NativeDialog), and a username can be claimed
    // in it: the page's entry is the one to rewrite, so this waits until the editor is gone
    if (isEditing) return

    const canonical = `/@${profile.username}`
    if (decodeURIComponent(window.location.pathname) === canonical) return

    window.history.replaceState(null, '', `${canonical}${window.location.search}${window.location.hash}`)
  }, [provisional, profile?.username, isEditing])

  // The counts are the aggregate of every follow (offchain, LUKSO and older chains); the button is the
  // viewer's own relation, read and written through the one offchain graph
  const { data: followerCount, mutate: setFollowerCount } = useSWR(addr ? `/api/v1/users/${addr}/followers?limit=1` : null, readTotal, { revalidateOnFocus: false })
  const { data: followingCount } = useSWR(addr ? `/api/v1/users/${addr}/following?limit=1` : null, readTotal, { revalidateOnFocus: false })

  const {
    isFollowing: isFollowingTarget,
    isLoading: isFollowStateLoading,
    isBusy: isFollowBusy,
    toggle: follow,
  } = useFollowState(walletKind === 'solana' ? null : addr, {
    onConfirmed: (nowFollowing) => setFollowerCount((prev) => prev === undefined ? prev : Math.max(0, prev + (nowFollowing ? 1 : -1)), { revalidate: false }),
  })

  const handleDisconnect = async () => {
    if (walletKind === 'solana') await disconnectSolana()
    else disconnectEvm()
  }

  if (isLoading) return <ProfileSkeleton hasCover={hasCover} withGlance={Boolean(onOpenAbout)} />

  /* The resolved address leads: the route segment can be a handle, and everything below — the
     explorer link, the share link, and which side of the self-view check this page is on — is
     about the wallet, never about what was typed in the URL. */
  const targetWallet = addr || params?.wallet || ''
  const displayWalletString = shortAddress(targetWallet)

  const explorerBaseUrl = activeChain?.[0]?.blockExplorers?.default?.url || 'https://etherscan.io'
  // A base58 wallet lives on Solana whatever chain the viewer is on; devnet until mainnet ships
  const walletExplorerUrl = isSolanaAddress(targetWallet)
    ? solanaExplorerUrl(SOLANA_DEVNET_ID, 'address', targetWallet)
    : `${explorerBaseUrl}/address/${targetWallet}`
  const birthdayLabel = formatBirthday(profile.birthday)
  const isCelebratingBirthday = isBirthdayToday(profile.birthday)
  const cover = coverFailed ? null : profile.profileHeader
  /* Message opens a private conversation with this wallet in the chat card. Messages keys are
     secp256k1, so only an EVM wallet can be written to. */
  const messageTarget = isEvmAddress(targetWallet) ? targetWallet.toLowerCase() : null
  // Decorations and intros are saved with an EVM wallet's signature
  const canSign = selfView && isEvmAddress(addr)
  // Read at click time: this sits below the early returns, where a hook may not be called
  const openDm = (wallet) => useChatDockStore.getState().openDm(wallet)

  const names = (
    <div className={styles.profile__names}>
      <div className={styles.profile__header}>
        <h1 className={styles.profile__name}>{profile.name ? profile.name : 'hup-user'}</h1>

        {/* Straight after the name, the same marks every post header shows. */}
        <PremiumBadge roles={profile?.roles} interactive premium={profile.premium} size="lg" />
        <AchievementBadge featured={profile.achievements?.featured} size="lg" />

        {/* The worn tag, from the same component every post header uses. Verified
            server-side on each read — see lib/badge.js. */}
        <CommunityBadge badge={profile.badge} size="lg" />

        {/* The profile page has room for the word where the feed shows the glyph alone. */}
        <AgentBadge agent={profile.agent} size="lg" />

        {profile.source === `universal_profile` && (
          <a
            className={styles.badge}
            href={`https://universaleverything.io/${addr}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open on Universal Everything"
          >
            <img alt="" src={UPlogo.src} width={nameLogoPixels('lg')} height={nameLogoPixels('lg')} />
          </a>
        )}
      </div>

      {/* The handle leads and the address follows it: one is how people refer to this
          account, the other is what it actually is. */}
      <p className={styles.profile__handles}>
        {profile.username && <span className={styles.profile__handle}>{`@${profile.username}`}</span>}
        <code className={styles.profile__wallet}>{displayWalletString}</code>
      </p>

      {/* Small facts someone volunteered: under the handle, none of them louder than the name */}
      {(birthdayLabel || profile.origin) && (
        <div className={styles.profile__meta}>
          {birthdayLabel &&
            (isCelebratingBirthday ? (
              <button
                type="button"
                className={clsx(styles.profile__birthday, styles['profile__birthday--today'])}
                onClick={() => setBirthdayBurstKey((k) => k + 1)}
                aria-label="Replay birthday celebration"
              >
                <CakeIcon size={14} weight="fill" />
                {`Birthday today · ${birthdayLabel}`}
              </button>
            ) : (
              <span className={styles.profile__birthday}>
                <CakeIcon size={14} />
                {birthdayLabel}
              </span>
            ))}

          {/* Resolved server-side into { emoji, label }. A country arrives without an emoji —
              Windows has no flag glyphs — and the pin alone marks those. */}
          {profile.origin && (
            <span className={styles.profile__origin}>
              <MapPinIcon size={14} />
              {profile.origin.emoji && <span aria-hidden="true">{profile.origin.emoji}</span>}
              {profile.origin.label}
            </span>
          )}
        </div>
      )}

      {/* A row of its own: an agent registers once per chain, and the name row does not wrap. */}
      {profile.erc8004?.length > 0 && (
        <div className={styles.profile__identities}>
          {profile.erc8004.map((identity) => (
            <AgentIdentityChip key={`${identity.network_id}-${identity.agent_id}`} identity={identity} size="lg" />
          ))}
        </div>
      )}
    </div>
  )

  return (
    <>
      <FollowListDialog ref={followListDialogRef} addr={addr} />
      {canSign && (
        <>
          <DecorationsSheet
            ref={decorationsRef}
            decorations={profile.decorations}
            profileImage={profile.profileImage}
            onSaved={(decorations) => mutate({ ...profile, decorations }, { revalidate: false })}
          />
          <IntroEditorSheet ref={introEditorRef} profile={profile} onSaved={(intro) => mutate({ ...profile, intro }, { revalidate: false })} />
        </>
      )}
      {profile.intro && (
        <>
          <AvatarViewer ref={pictureViewerRef} src={profile.profileImage} alt={`${profile.name}'s avatar`} />
          <ReportSheet ref={reportRef} />
        </>
      )}

      {/* A premium accent overrides the chain colour for this card only, the same way
          networkColorStyle scopes a chain's — :root keeps speaking for the connected wallet. */}
      <section
        className={clsx(styles.profile, 'relative flex flex-column align-items-start justify-content-start')}
        style={profile?.accent ? { '--network-color-primary': profile.accent, '--network-color-text': '#fff' } : undefined}
      >
        {isCelebratingBirthday && <BirthdayConfetti burst={birthdayBurstKey} />}

        {/* The cover — a Universal Profile's LSP3 backgroundImage, or the one set here. It runs
            the full width of the card, so it escapes the wrapper's own padding rather than
            sitting inside it; only a profile that has one gets the strip at all. */}
        {cover && (
          <div className={styles.profile__cover}>
            {/* The largest thing on the first screen, so the likely LCP element: fetched first */}
            <img
              src={cover}
              alt=""
              fetchPriority="high"
              decoding="async"
              style={{ objectPosition: coverObjectPosition(readCoverPosition(profile.profileHeaderPosition)) }}
              onError={() => setCoverFailed(true)}
            />
          </div>
        )}

        {/* Who this is: name and handle on the left, the picture on the right. With an intro the
            picture is a hologram that says it, and what was on the picture moves to the ⋯ menu */}
        {profile.intro ? (
          <ProfileIntro
            profile={profile}
            figureClassName={clsx(styles.profile__pfp, styles['profile__pfp--hologram'])}
            extras={<Status addr={addr} profile={profile} selfView={selfView} />}
          >
            {names}
          </ProfileIntro>
        ) : (
          <header className={clsx(styles.profile__identity, cover && styles['profile__identity--over'])}>
            {names}

            <div className={clsx(styles.profile__pfp, 'rounded relative')}>
              <UniversalIdentity
                displayName={profile.name}
                profileImageUrl={profile.profileImage}
                decorations={profile.decorations}
                smartContractAddress={addr}
                profile={profile}
                selfView={selfView}
              />

              <Status addr={addr} profile={profile} selfView={selfView} />
              {canSign && <Decorate onClick={() => decorationsRef.current?.open()} />}
            </div>
          </header>
        )}

        {/* Visitors see nothing where a bio would be; only the owner is nudged to write one */}
        {(profile.description || selfView) && (
          <p className={clsx(styles.profile__description, !profile.description && styles['profile__description--empty'])}>
            {profile.description || 'Add a bio so people know who you are.'}
          </p>
        )}

        {/* Where the links used to sit behind a tab: one line under the bio, the rest in a modal */}
        <ProfileLinks links={profile.links} />

        <div className={styles.profile__stats}>
          <Count number={followerCount} one="follower" many="followers" onClick={() => followListDialogRef.current?.open('followers')} />
          <Count number={followingCount} one="following" many="following" onClick={() => followListDialogRef.current?.open('following')} />
          {viewCount !== null && <Count number={viewCount + 1} one="recent view" many="recent views" />}
        </div>

        {/* What a visitor came to do, before anything there is to read: the rest sits behind the ⋯ */}
        <div className={styles.profile__actions}>
          {selfView && (
            <button className={styles.profile__btnSecondary} type="button" onClick={onEdit}>
              Edit profile
            </button>
          )}
          {canSign && (
            <button className={styles.profile__btnSecondary} type="button" onClick={() => introEditorRef.current?.open()}>
              {profile.intro ? 'Edit intro' : 'Add intro'}
            </button>
          )}
          {/* Shown without a wallet too: a press opens the window to connect one (useFollowState) */}
          {!selfView && messageTarget && (
            <button
              className={clsx(styles.profile__btnPrimary, isFollowingTarget && styles['profile__btnPrimary--following'])}
              type="button"
              onClick={follow}
              disabled={isFollowBusy || isFollowStateLoading}
            >
              {isFollowBusy ? 'Saving...' : isFollowingTarget ? 'Following' : 'Follow'}
            </button>
          )}
          {!selfView && isConnected && messageTarget && (
            <button type="button" className={styles.profile__btnSecondary} onClick={() => openDm(messageTarget)} title="Send a private message">
              Message
            </button>
          )}
          <ProfileMenu
            addr={addr}
            username={profile.username}
            explorerUrl={walletExplorerUrl}
            isUniversalProfile={profile.source === 'universal_profile'}
            selfView={selfView}
            onDisconnect={handleDisconnect}
            {...(profile.intro && {
              onViewPicture: () => pictureViewerRef.current?.open(),
              onDecorate: canSign ? () => decorationsRef.current?.open() : undefined,
              onReportIntro: () =>
                reportRef.current?.open({ kind: 'intro', subject: introSubject(profile.wallet_address, profile.intro.updatedAt), title: 'Report intro' }),
            })}
          />
        </div>

        {onOpenAbout && <ProfileGlance address={addr} achievements={profile.achievements} onOpen={onOpenAbout} />}

        {/* The "you aren't Premium yet" card, on the viewer's own profile only. */}
        {selfView && <PremiumNudge key={address} address={address} profile={profile} />}
      </section>
    </>
  )
}

/** One of the numbers under the bio. With `onClick` it opens the people it counts. */
const Count = ({ number, one, many, onClick }) => {
  const Tag = onClick ? 'button' : 'span'
  return (
    <Tag className={clsx(styles.profile__count, onClick && styles['profile__count--opens'])} {...(onClick && { type: 'button', onClick })}>
      <strong>{number === undefined ? '–' : compactNumber.format(number)}</strong> {number === 1 ? one : many}
    </Tag>
  )
}

/**
 * The status bubble over the avatar. On the viewer's own profile it opens the status sheet to
 * set or clear it; on anyone else's it only shows what they wrote.
 */
const Status = ({ addr, profile, selfView }) => {
  const editorRef = useRef(null)
  const [status, setStatus] = useState(null)

  useEffect(() => {
    // Statuses are signed by EVM wallets; a Solana profile has none to read
    if (!isEvmAddress(addr)) return
    let cancelled = false
    fetch(`/api/v1/users/status?address=${encodeURIComponent(addr)}`, { cache: 'no-store' })
      .then((response) => response.json())
      .then((res) => {
        if (cancelled) return
        if (!res?.success) throw new Error(res?.error || 'Failed to fetch status')
        setStatus(res.data)
      })
      .catch((error) => console.error('Failed to fetch status:', error))
    return () => {
      cancelled = true
    }
  }, [addr])

  const hasStatus = Boolean(status?.content)

  // Nothing to read and nothing to write: on another profile an empty bubble is a dead end.
  // Statuses are signed by EVM wallets, so a Solana profile never has one to show.
  if (!isEvmAddress(addr) || (!hasStatus && !selfView)) return null

  const statusTitle = hasStatus ? describeStatus(status) : 'Share a short status'

  if (!selfView) {
    return (
      <div className={clsx(styles.status, styles['status--readonly'])} title={statusTitle}>
        <p>{status.content}</p>
      </div>
    )
  }

  return (
    <>
      <button
        type="button"
        className={clsx(styles.status, !hasStatus && styles['status--empty'], 'animate')}
        title={statusTitle}
        onClick={() => editorRef.current?.open()}
      >
        <p>{hasStatus ? status.content : 'Share a status'}</p>
      </button>
      <StatusEditorSheet ref={editorRef} status={status} profileImage={profile.profileImage} onSaved={setStatus} />
    </>
  )
}

/** The owner's way into avatar decorations: a corner button on their own picture. */
const Decorate = ({ onClick }) => (
  <button type="button" className={styles.decorate} title="Decorate your avatar" aria-label="Decorate your avatar" onClick={onClick}>
    <SparkleIcon size={16} weight="fill" />
  </button>
)
