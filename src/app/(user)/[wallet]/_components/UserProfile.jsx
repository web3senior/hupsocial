'use client'

import { Spinner } from '@/components/Loading'
import Link from 'next/link'
import { isEvmAddress, isSolanaAddress, sameAddress, shortAddress } from '@/lib/address'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useProfilePin } from '@/hooks/useProfilePin'
import { useSolanaWalletStore } from '@/stores/useSolanaWalletStore'
import { SOLANA_DEVNET_ID, solanaExplorerUrl } from '@/config/solana'
import { useEffect, useLayoutEffect, useState, useCallback, useMemo, lazy, useRef, useId } from 'react'
import useSWR from 'swr'
import { useParams, useRouter } from 'next/navigation'
import { updateProfile, subscribeUser, unsubscribeUser, sendNotification, getPosts, getPostCount, recordProfileView, getUserBadges, getCountries } from '@/lib/api'
import { ORIGIN_OPTIONS } from '@/config/originOptions'
import { INTEREST_OPTIONS, MAX_INTERESTS, normalizeInterests } from '@/config/interestOptions'
import InterestIcon from '@/components/ui/InterestIcon'
import { isCountryCode } from '@/lib/origin'
import { parseTunnelAddress, tunnelLookupText } from '@/lib/tunnel'
import { useChatDockStore } from '@/stores/useChatDockStore'
import { formatName } from 'readable-sdk'
import { useQuery } from '@tanstack/react-query'
import { readableRegistry } from '@/config/readable'
import { usePremium } from '@/hooks/usePremium'
import { initHupContract } from '@/lib/communication'
import { toast } from '@/components/NextToast'
import { useClientMounted } from '@/hooks/useClientMount'
import { useFeedScrollRestore } from '@/hooks/useFeedScrollRestore'
import { feedScope, readFeedCache, saveFeedCache, saveFeedState } from '@/db/feedCache'
import { invalidateLists, useListPosts, writeList } from '@/db/lists'
import { PostCard } from '@/components/Post'
import { getActiveChain } from '@/lib/communication'
import { CommunityBadge } from '@/components/Profile'
import { useBalance, useConnection, useDisconnect, usePublicClient, useSignMessage } from 'wagmi'
import { lukso } from 'wagmi/chains'
import moment from 'moment'
import { ThreeDotIcon } from '@/components/Icons'
import { SealCheckIcon } from '@phosphor-icons/react'
import UPlogo from '@/../public/up.png'
import { uploadFileToIPFS } from '@/lib/ipfs'
import { isUniversalProfile, linksToRows, normalizeIpfsUri, readImageSize, readLsp3Profile } from '@/lib/lsp3'
import { syncProfileToUniversalProfile } from '@/lib/profileUpdateTracking'
import { rememberCardPointerDown, isTextSelectionDrag } from '@/lib/cardClick'
import AssetsTab from '@/components/tabs/AssetsTab'
import PostSkeletonGrid from '@/components/ui/PostSkeleton'
import DialogSheet from '@/components/ui/DialogSheet'
import { openPost } from '@/stores/usePostOverlayStore'
import UniversalIdentity from '@/components/ui/UniversalIdentity/UniversalIdentity'
import { useProfile } from '@/hooks/useProfile'
import { useFollowState } from '@/hooks/useFollowState'
import { handleBrokenAvatar } from '@/lib/utils'
import AgentBadge from '@/components/ui/AgentBadge'
import AchievementBadge from '@/components/ui/AchievementBadge'
import AgentIdentityChip from '@/components/ui/AgentIdentityChip'
import { nameLogoPixels } from '@/components/ui/nameBadgeSize'
import PremiumBadge from '@/components/ui/PremiumBadge'
import Avatar from '@/components/ui/Avatar'
import UsernameField from '@/components/UsernameField'
import clsx from 'clsx'
import StatusEditorSheet, { describeStatus } from '@/components/status/StatusEditorSheet'
import ProfileMenu from './ProfileMenu'
import FollowListDialog from './FollowListDialog'
import ReplyContext from '@/components/ReplyContext'
import ProfileLinks from './ProfileLinks'
import PremiumNudge from './PremiumNudge'
import ProfileSetup from './ProfileSetup'
import ProfileAbout from './ProfileAbout'
import ProfileGlance from './ProfileGlance'
import ProfileMusic from './ProfileMusic'
import ProfileTabs, { tabId } from './ProfileTabs'
import useMediaQuery from '@/hooks/useMediaQuery'
import { useArtistsOf } from '@/hooks/useMusic'
import BirthdayConfetti from '@/components/ui/BirthdayConfetti'
import { CakeIcon, MapPinIcon, PushPinIcon, SparkleIcon } from '@phosphor-icons/react'
import DecorationsSheet from '@/components/decorations/DecorationsSheet'
import IntroEditorSheet from '@/components/intro/IntroEditorSheet'
import ProfileIntro from '@/components/intro/ProfileIntro'
import ReportSheet from '@/components/ReportSheet'
import AvatarViewer from '@/components/ui/AvatarViewer'
import { introSubject } from '@/lib/contentReports'
import BannerEditor from '@/components/ui/BannerEditor'
import { coverObjectPosition, readCoverPosition } from '@/lib/coverPosition'
import styles from './UserProfile.module.scss'

// Compares month/day only — the stored year is irrelevant to "is it their birthday today".
const isBirthdayToday = (birthday) => {
  if (!birthday) return false
  const bday = new Date(birthday)
  if (Number.isNaN(bday.getTime())) return false
  const today = new Date()
  return bday.getUTCMonth() === today.getMonth() && bday.getUTCDate() === today.getDate()
}

const formatBirthday = (birthday) => {
  if (!birthday) return null
  const bday = new Date(birthday)
  if (Number.isNaN(bday.getTime())) return null
  return new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(bday)
}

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
  const [page, setPage] = useState(initialCache?.page ?? 1)
  const [hasMore, setHasMore] = useState(initialCache?.hasMore ?? false)
  const [isFetching, setIsFetching] = useState(false)

  // Refs mirror the pagination state so the scroll handler never acts on a stale closure.
  const isFetchingRef = useRef(false)
  const hasMoreRef = useRef(initialCache?.hasMore ?? false)
  const pageRef = useRef(initialCache?.page ?? 1)
  // Params the applied data was fetched for; the mount effect only fetches when they differ, so a
  // cache hydration skips the page-1 fetch while a viewer change still refetches.
  const appliedParamsRef = useRef(initialCache ? `${wallet}|${viewer ?? null}|${postType}` : null)
  const cacheSnapshotRef = useRef(null)

  useEffect(() => {
    isFetchingRef.current = isFetching
    hasMoreRef.current = hasMore
    pageRef.current = page
  }, [isFetching, hasMore, page])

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
      setIsFetching(false)
    }
  }, [wallet, viewer, postType, listScope])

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

    return () => {
      cancelled = true
    }
  }, [enabled, wallet, viewer, postType, listScope, revision])

  return { posts, total, hasMore, isFetching, isLoaded, loadMore, refresh, pinnedPostKey, restored: Boolean(initialCache) }
}

// What an unset colour input shows. Picking it still counts as choosing — the field only
// writes an accent once the editor actually moves it.
const DEFAULT_ACCENT = '#0095f6'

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

  const [isEditingProfile, setIsEditingProfile] = useState(false)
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
              showProfileModal={isEditingProfile}
              setShowProfileModal={setIsEditingProfile}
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
                    onEditProfile={() => setIsEditingProfile(true)}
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
 * @param {boolean} props.showProfileModal Whether the editor is open; held by the page, whose setup steps open it too.
 * @param {(open: boolean) => void} props.setShowProfileModal
 */
const Profile = ({ addr, provisional = false, hasCover = false, onOpenAbout, showProfileModal, setShowProfileModal }) => {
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

    const canonical = `/@${profile.username}`
    if (decodeURIComponent(window.location.pathname) === canonical) return

    window.history.replaceState(null, '', `${canonical}${window.location.search}${window.location.hash}`)
  }, [provisional, profile?.username])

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

  const editProfile = () => {
    setShowProfileModal(true)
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
      {showProfileModal && profile && (
        <ProfileModal
          getActiveChain={getActiveChain}
          profile={profile}
          isUP={profile.source === 'universal_profile'}
          setShowProfileModal={setShowProfileModal}
          mutate={mutate}
        />
      )}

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
            <button className={styles.profile__btnSecondary} type="button" onClick={editProfile}>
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

// Identity of a wearable badge: its deployment plus its id. Used for the React key and for
/* What a profile picture may weigh.
 *
 * Animated GIFs are the only avatars that come anywhere near it — the biggest one in our own
 * users table is 13.6MB — and they are the reason there is a ceiling at all rather than a
 * smaller one. Past 32MB the media cache stops holding an original, so every rung of the avatar
 * ladder re-downloads the whole picture on every cold instance; this sits above the real GIFs
 * and well below that cliff. */
const PLACEHOLDER_NAMES = new Set(['new-user', 'hup-user'])

const MAX_AVATAR_MB = 16
const MAX_AVATAR_BYTES = MAX_AVATAR_MB * 1024 * 1024

/* A cover is served at one width and never animated in a 26px circle, so the ceiling above buys
   it nothing — this is simply the largest photograph anyone sensibly uploads for a 1200px strip. */
const MAX_COVER_MB = 8
const MAX_COVER_BYTES = MAX_COVER_MB * 1024 * 1024

// "is this the selected one" — community ids are only unique within one deployment.
const badgeKey = (badge) => (badge ? `${badge.networkId}:${badge.contractAddress}:${badge.communityId}` : '')

/**
 * Profile Modal Component
 * @param {Object} props
 * @param {Object} props.profile - The profile data object.
 * @param {Function} props.setShowProfileModal - State setter to control modal visibility.
 * @param {Function} props.getActiveChain - Helper to get the current active blockchain network.
 * @returns {JSX.Element}
 */
const ProfileModal = ({ profile, setShowProfileModal, getActiveChain, mutate, isUP = false }) => {
  // Mounted on demand, so it opens as it mounts. Every close path goes through the dialog, so the
  // exit animation plays before the parent unmounts it (onExited).
  const dialogRef = useRef(null)
  const titleId = useId()
  useEffect(() => {
    dialogRef.current?.open()
  }, [])
  const closeDialog = () => dialogRef.current?.close()
  // Safe helper to parse the tag list from DB and strip away malformed or empty entries. Links
  // go through linksToRows instead: they arrive titled two different ways depending on whether
  // the profile came from our own row or from the LUKSO indexer.
  const parseSafeList = (data) => {
    try {
      if (!data || data === '[]') return []
      const parsed = typeof data === 'string' ? JSON.parse(data) : data
      if (!Array.isArray(parsed)) return []

      return parsed.filter((item) => typeof item === 'string' && item.trim() !== '')
    } catch (e) {
      // Handles completely malformed JSON syntax safely without crashing
      console.error('Failed to parse list from database profile data:', e)
      return []
    }
  }

  // State
  const [error, setError] = useState(null)
  const [isPending, setIsPending] = useState(false)
  /* Saving asks the wallet to sign. An extension prompt can open behind the window and the
     embedded email wallet signs without prompting at all, so the button says which it is. */
  const [isSigning, setIsSigning] = useState(false)
  const [tags, setTags] = useState({ list: parseSafeList(profile?.tags) })
  // Picked from a catalogue rather than typed, so the stored value is always a list of slugs
  const [interests, setInterests] = useState(() => normalizeInterests(profile?.interests))
  const [links, setLinks] = useState({ list: linksToRows(profile?.links) })
  // The community tag worn beside the name. `badgesLoaded` is not cosmetic: without it a failed
  // fetch would submit an empty picker as an explicit "wear nothing" and quietly strip a badge
  // the user never touched.
  const [badges, setBadges] = useState([])
  const [badgesLoaded, setBadgesLoaded] = useState(false)
  const [selectedBadge, setSelectedBadge] = useState(profile?.badge ?? null)
  // The profile's own accent, a premium perk. Empty string means "no accent", which is what
  // the save sends to clear one — the colour input itself cannot express absence.
  const [accent, setAccent] = useState(profile?.accent ?? '')
  // Controlled so a Readable number can be looked up as it is typed
  const [tunnelInput, setTunnelInput] = useState(profile?.tunnelAddress ?? '')
  const [tunnelQuery, setTunnelQuery] = useState(null)
  const [numberInput, setNumberInput] = useState(profile?.readableNumber ?? '')
  const [numberQuery, setNumberQuery] = useState(null)
  const { isPremium } = usePremium()
  // The country half of the origin picker, from the same table the save validates against. The
  // onchain half ships with the build, so the picker is usable the instant the modal opens and
  // this only fills in the rest.
  const [countries, setCountries] = useState([])
  /* Controlled, not defaultValue: when the list lands, the stand-in option holding the saved
     country is swapped for the real one, and an uncontrolled select drops to "Not shown" the moment
     its selected option leaves the DOM — the next save then erased the country. A controlled value
     is re-applied by React after every render, so the swap keeps the selection. */
  const [originCode, setOriginCode] = useState(profile?.origin?.code || '')
  /* The picked files wait in state until save, when they are pinned (see handleSubmit). `coverCleared`
     is separate from `coverPreview` being null: only the former is an instruction to erase what is
     stored, and a profile that simply never had a cover must not send one. */
  const [coverPreview, setCoverPreview] = useState(profile?.profileHeader || null)
  const [coverFile, setCoverFile] = useState(null)
  const [coverCleared, setCoverCleared] = useState(false)
  const [coverPosition, setCoverPosition] = useState(() => readCoverPosition(profile?.profileHeaderPosition))
  const [avatarPreview, setAvatarPreview] = useState(profile?.profileImage || null)
  const [avatarFile, setAvatarFile] = useState(null)
  // Mirrors of the uncontrolled name and bio inputs, so the header preview reads as typed
  const [previewName, setPreviewName] = useState(PLACEHOLDER_NAMES.has(profile?.name) ? '' : profile?.name || '')
  const [previewBio, setPreviewBio] = useState(profile?.description || '')
  /* A stored cover whose bytes have died draws the empty state, but it is still a cover as far as
     the save is concerned — a picture nobody can load is not the user asking for it to go. */
  const [coverBroken, setCoverBroken] = useState(false)
  const [editingLinkIndex, setEditingLinkIndex] = useState(null)
  const [activeChain, setActiveChain] = useState()
  const { address, isConnected } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const luksoClient = usePublicClient({ chainId: lukso.id })

  // A Readable name is looked up once the typing pauses, so the wallet behind it shows before saving
  useEffect(() => {
    const timer = setTimeout(() => setTunnelQuery(tunnelLookupText(tunnelInput)), 400)
    return () => clearTimeout(timer)
  }, [tunnelInput])
  const tunnelLookup = useQuery({
    queryKey: ['readable-address', tunnelQuery],
    queryFn: () => readableRegistry.getAddress(tunnelQuery, 'eth'),
    enabled: Boolean(tunnelQuery),
    retry: false,
  })
  // Only the lookup of what is in the field now counts
  const showTunnelLookup = Boolean(tunnelQuery) && tunnelQuery === tunnelLookupText(tunnelInput)

  // The profile's own Readable number, checked against the registry the same way as it is typed
  useEffect(() => {
    const timer = setTimeout(() => setNumberQuery(numberInput.trim() || null), 400)
    return () => clearTimeout(timer)
  }, [numberInput])
  const numberLookup = useQuery({
    queryKey: ['readable-profile', numberQuery],
    queryFn: () => readableRegistry.getProfile(numberQuery),
    enabled: Boolean(numberQuery),
    retry: false,
  })
  const showNumberLookup = Boolean(numberQuery) && numberQuery === numberInput.trim()
  /* `isUP` says only that the LUKSO indexer answered for this wallet, and it answers for nobody
     when it is unreachable or rate limiting us. The chain is asked separately, and it is the one
     that decides whether saving here also writes LSP3Profile. */
  const [isOnchainUP, setIsOnchainUP] = useState(false)
  const syncsOnchain = isUP || isOnchainUP

  // This modal only exists while it is open, so mounting is the right moment to ask. The list is
  // memberships that can actually become a badge — see api/v1/users/[address]/badges.
  useEffect(() => {
    if (!address) return
    let cancelled = false

    getUserBadges(address).then((list) => {
      if (cancelled) return
      setBadges(list)
      setBadgesLoaded(true)
    })

    return () => {
      cancelled = true
    }
  }, [address])

  // Countries change roughly never and the helper memoises the request, so reopening the editor
  // costs nothing. A failed load is survivable here in a way the badge picker's is not: the
  // select keeps an option for whatever origin is already set (see currentOrigin below), so
  // submitting an unloaded picker cannot silently erase it.
  useEffect(() => {
    let cancelled = false

    getCountries().then((list) => {
      if (!cancelled) setCountries(list)
    })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!address || !luksoClient) return
    let cancelled = false

    isUniversalProfile(luksoClient, address).then((confirmed) => {
      if (!cancelled) setIsOnchainUP(confirmed)
    })

    return () => {
      cancelled = true
    }
  }, [address, luksoClient])

  // Refs
  const previewUrlRef = useRef(null)
  const coverUrlRef = useRef(null)
  const nameRef = useRef(null)
  const descriptionRef = useRef(null)
  const tagRef = useRef()
  const linkNameRef = useRef()
  const linkURLRef = useRef()

  /* Object URLs outlive the elements pointing at them, and a picked GIF avatar is the heaviest
     thing this modal ever holds — the blob stays in memory until it is handed back. */
  useEffect(
    () => () => {
      for (const held of [previewUrlRef, coverUrlRef]) {
        if (held.current) URL.revokeObjectURL(held.current)
      }
    },
    [],
  )

  /* Hup's row can be thinner than the profile onchain — one created while the LUKSO indexer was
     unreachable holds no name at all — and a form seeded from that alone would push blanks over a
     real name, tags and links the moment it was saved. So the onchain document fills whatever
     the row does not hold, and only that: anything already here is left alone, including a list
     the user has just emptied on purpose. */
  useEffect(() => {
    if (!syncsOnchain || !address || !luksoClient) return
    let cancelled = false

    readLsp3Profile(luksoClient, address).then((doc) => {
      if (cancelled || !doc) return

      setTags((current) => (current.list.length === 0 && Array.isArray(doc.tags) && doc.tags.length > 0 ? { list: doc.tags } : current))
      setLinks((current) => (current.list.length === 0 && linksToRows(doc.links).length > 0 ? { list: linksToRows(doc.links) } : current))

      for (const [ref, value, setPreview] of [
        [nameRef, doc.name, setPreviewName],
        [descriptionRef, doc.description, setPreviewBio],
      ]) {
        const input = ref.current
        if (!input || !value) continue

        const held = input.value.trim()
        if (held === '' || PLACEHOLDER_NAMES.has(held)) {
          input.value = value
          setPreview(value)
        }
      }
    })

    return () => {
      cancelled = true
    }
  }, [syncsOnchain, address, luksoClient])

  // Handlers
  // The badge field as the API expects it; null when the picker never loaded, which it reads as
  // "leave the badge alone".
  const badgeField = () => {
    if (!badgesLoaded) return null

    return selectedBadge
      ? JSON.stringify({
          networkId: selectedBadge.networkId,
          contractAddress: selectedBadge.contractAddress,
          communityId: selectedBadge.communityId,
        })
      : ''
  }

  /* Pushes what Hup already holds out to the Universal Profile. Reachable when an earlier save
     stored the profile here but never made it onchain — a declined signature, a wallet on the
     wrong network, LUKSO unreachable at the time. */
  const syncOnchain = () => {
    closeDialog()
    syncProfileToUniversalProfile({
      address,
      fields: {
        name: String(profile?.name ?? '').trim(),
        description: String(profile?.description ?? '').trim(),
        tags: parseSafeList(profile?.tags),
        links: linksToRows(profile?.links),
        imageUri: profile?.profileImageRef ?? null,
        /* A cover removed here but never pushed onchain — the one case where having nothing to
           send IS the thing to send. */
        backgroundUri: profile?.profileHeaderRef ?? null,
        removeBackground: Boolean(profile?.coverRemoved),
      },
      mutate,
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!isConnected) {
      setError('Your wallet is not connected. Connect it and save again.')
      return
    }

    setIsPending(true)
    setError(null)

    const formData = new FormData(e.target)

    // Checked before anything is uploaded or signed, so a typo costs nothing to fix
    let tunnelAddress = parseTunnelAddress(tunnelInput)
    const tunnelName = tunnelAddress ? null : tunnelLookupText(tunnelInput)
    if (tunnelName) {
      // Looked up again at save: a number can change hands after it was typed
      try {
        tunnelAddress = parseTunnelAddress(await readableRegistry.getAddress(tunnelName, 'eth'))
      } catch {
        setError('The Readable registry could not be read. Try again in a moment.')
        setIsPending(false)
        return
      }
      if (!tunnelAddress) {
        setError(`${formatName(tunnelName)} doesn’t point to a wallet. Check it and try again.`)
        setIsPending(false)
        return
      }
    }
    if (tunnelInput.trim() !== '' && !tunnelAddress) {
      setError('That is not a Tunnel address or Readable number. Paste the 0x… address, a number like +0 4242, or the link from My QR code in Tunnel.')
      setIsPending(false)
      return
    }
    formData.set('tunnelAddress', tunnelAddress ?? '')

    // The save checks it again; asking here keeps a typo from costing a signature
    let readableNumber = null
    if (numberInput.trim() !== '') {
      try {
        readableNumber = (await readableRegistry.getProfile(numberInput.trim()))?.name ?? null
      } catch {
        setError('The Readable registry could not be read. Try again in a moment.')
        setIsPending(false)
        return
      }
      if (!readableNumber) {
        setError(`${formatName(numberInput.trim())} isn’t a registered Readable number. Check it on readable.name and try again.`)
        setIsPending(false)
        return
      }
    }
    formData.set('readableNumber', readableNumber ?? '')

    const file = avatarFile
    const hasNewImage = file instanceof File && file.size > 0

    /* Pinned before the save rather than after it, because both halves need the same reference:
       the row stores it, and the onchain document has to carry it too. */
    let imageUri = null
    let imageSize = null
    if (hasNewImage) {
      if (file.size > MAX_AVATAR_BYTES) {
        setError(`That picture is too large. Profile pictures have to be ${MAX_AVATAR_MB}MB or smaller.`)
        setIsPending(false)
        return
      }

      try {
        toast('Uploading image ...', 'info')
        // Dimensions are read from the file itself; the LSP3 image entry has to declare them
        const [uploaded, size] = await Promise.all([uploadFileToIPFS(file), readImageSize(file)])

        if (!uploaded) {
          throw new Error('Failed to upload')
        }

        imageUri = normalizeIpfsUri(uploaded)
        imageSize = size
      } catch (uploadErr) {
        console.error('Profile image upload error:', uploadErr)
        setError(uploadErr.message || 'Failed to upload image to decentralized storage.')
        setIsPending(false)
        return
      }
    }

    // The cover, pinned on the same terms and for the same two readers as the picture above
    const hasNewCover = coverFile instanceof File && coverFile.size > 0

    let coverUri = null
    let coverSize = null
    if (hasNewCover) {
      if (coverFile.size > MAX_COVER_BYTES) {
        setError(`That cover is too large. Cover images have to be ${MAX_COVER_MB}MB or smaller.`)
        setIsPending(false)
        return
      }

      try {
        toast('Uploading cover ...', 'info')
        const [uploaded, size] = await Promise.all([uploadFileToIPFS(coverFile), readImageSize(coverFile)])

        if (!uploaded) {
          throw new Error('Failed to upload')
        }

        coverUri = normalizeIpfsUri(uploaded)
        coverSize = size
      } catch (uploadErr) {
        console.error('Profile cover upload error:', uploadErr)
        setError(uploadErr.message || 'Failed to upload the cover to decentralized storage.')
        setIsPending(false)
        return
      }
    }

    /* The same check the composer runs before a post, here before the signature: the save
       refuses a picture the moderator flags anyway, and hearing that after signing would cost a
       second signature for the retry. */
    for (const [ref, what] of [[imageUri, 'profile picture'], [coverUri, 'cover']]) {
      if (!ref) continue
      const verdict = await fetch('/api/moderation/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: [ref] }),
      })
        .then((res) => res.json())
        .catch(() => ({}))
      if (verdict?.rejected) {
        setError(`That ${what} can't be used on Hup.`)
        setIsPending(false)
        return
      }
      if (verdict?.unreadable?.length) {
        setError(`That ${what} could not be checked — try again in a moment, or pick a PNG, JPEG, GIF or WebP.`)
        setIsPending(false)
        return
      }
    }

    /* An untouched file input still sends an empty File, which must never overwrite the stored
       picture — the API keeps what it has when this arrives empty. */
    formData.set('profileImage', imageUri ?? formData.get('profileImage_hidden') ?? '')
    /* Same rule for the cover, which is why removing one has to be said in a field of its own
       rather than by sending nothing. */
    formData.set('profileHeader', coverUri ?? '')
    const removesCover = !coverUri && coverCleared
    formData.set('removeProfileHeader', removesCover ? '1' : '')
    // Hup-only framing; sent whenever there is a cover to frame, and cleared server-side with it
    formData.set('profileHeaderPosition', coverPreview ? String(coverPosition) : '')
    formData.set('tags', JSON.stringify(tags.list))
    formData.set('interests', JSON.stringify(interests))
    formData.set('links', JSON.stringify(links.list))

    const badge = badgeField()
    if (badge !== null) formData.set('badge', badge)

    /* Sent only when this account can actually set one. The colour input is unmounted for a
       non-premium editor, and an absent field leaves the stored colour alone — which is what
       keeps a lapsed subscriber's accent from being wiped by an unrelated save. */
    if (isPremium) formData.set('accent', accent || '')

    /* Awaited rather than read off state, so a save made moments after the modal opened still
       syncs. The check is memoised, so it costs nothing once it has answered. */
    const writesOnchain = syncsOnchain || (await isUniversalProfile(luksoClient, address))

    /* Hup is where every save lands first, a Universal Profile's included. The stamp records the
       indexer state this row now overtakes, so the profile reads back as what was just typed
       instead of what LUKSO still says — see cidex/scripts/add-profile-sync-stamp.sql. */
    if (writesOnchain) formData.set('syncStamp', String(profile?.lastMetadataUpdate ?? ''))

    let saved
    try {
      /* The chain id only matters for a smart account: verifyWalletSignature falls back to an
         ERC-1271 call, and a Universal Profile can only answer on its own chain. */
      saved = await updateProfile(
        formData,
        address,
        async (message) => {
          setIsSigning(true)
          try {
            return await signMessageAsync({ message })
          } finally {
            setIsSigning(false)
          }
        },
        getActiveChain()?.[0]?.id,
      )
    } catch (err) {
      console.error(err)
      setError('An unexpected error occurred')
      setIsPending(false)
      return
    }

    if (!saved.success) {
      setError(saved.error || 'Failed to update profile')
      setIsPending(false)
      return
    }

    mutate()
    closeDialog()

    if (writesOnchain) {
      /* Owns its own toast from here: pinning the document, the signature and the receipt all
         outlive this modal, and the save above stands whatever the chain decides. */
      syncProfileToUniversalProfile({
        address,
        fields: {
          name: String(formData.get('name') ?? '').trim(),
          description: String(formData.get('description') ?? '').trim(),
          tags: tags.list,
          links: links.list,
          imageUri,
          imageSize,
          backgroundUri: coverUri,
          backgroundSize: coverSize,
          removeBackground: removesCover,
        },
        mutate,
      })
      return
    }

    toast(`Your profile has been updated.`, 'success')
  }

  const showPFP = (file) => {
    /* Caught here as well as on submit, so a picture that cannot be used is refused while the
       file picker is still the thing the user is thinking about. */
    if (file.size > MAX_AVATAR_BYTES) {
      setError(`That picture is too large. Profile pictures have to be ${MAX_AVATAR_MB}MB or smaller.`)
      return
    }

    setError(null)

    /* An object URL rather than a FileReader data URL. Animated GIFs are the heaviest avatars
       anyone uploads, and base64 puts a third more than the file's own weight into the DOM as a
       string — on a 13MB GIF that is an 18MB attribute for a 96px circle. This also plays: a
       data URL animates too, but only after the whole thing has been read and re-encoded. */
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    previewUrlRef.current = URL.createObjectURL(file)
    setAvatarFile(file)
    setAvatarPreview(previewUrlRef.current)
  }

  const showCover = (file) => {
    if (file.size > MAX_COVER_BYTES) {
      setError(`That cover is too large. Cover images have to be ${MAX_COVER_MB}MB or smaller.`)
      return
    }

    setError(null)

    if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current)
    coverUrlRef.current = URL.createObjectURL(file)
    setCoverFile(file)
    setCoverPreview(coverUrlRef.current)
    // Picking a replacement is not a removal, however the empty state was reached
    setCoverCleared(false)
    setCoverBroken(false)
  }

  /* Dropping the picked file is what makes this a removal rather than a re-upload of whatever was
     picked a moment ago — the submit pins coverFile, not the preview. */
  const removeCover = () => {
    if (coverUrlRef.current) {
      URL.revokeObjectURL(coverUrlRef.current)
      coverUrlRef.current = null
    }
    setCoverFile(null)
    setCoverPreview(null)
    setCoverCleared(true)
    setCoverBroken(false)
  }

  const addTag = (e) => {
    const newTag = tagRef.current.value.trim()
    if (newTag === '') return

    const isRedundant = tags.list.some((tag) => tag.toLowerCase() === newTag.toLowerCase())
    if (!isRedundant) {
      setTags({ list: [...tags.list, newTag] })
    }
    tagRef.current.value = ''
  }

  const removeTag = (e, tagToRemove) => {
    setTags({ list: tags.list.filter((tag) => tag !== tagToRemove) })
  }

  /* Deselecting always works; selecting stops at the cap, so the row on the profile stays one
     line of cards rather than becoming a second bio. */
  const toggleInterest = (slug) => {
    setInterests((current) => {
      if (current.includes(slug)) return current.filter((entry) => entry !== slug)
      return current.length >= MAX_INTERESTS ? current : [...current, slug]
    })
  }

  const addLink = (e) => {
    const newLinkName = linkNameRef.current.value.trim()
    const newLinkURL = linkURLRef.current.value.trim()
    if (newLinkName === '' || newLinkURL === '') return

    // The row currently under edit is exempt from the duplicate-name check
    const isRedundant = links.list.some((link, i) => i !== editingLinkIndex && link.name.toLowerCase() === newLinkName.toLowerCase())
    if (!isRedundant) {
      if (editingLinkIndex !== null) {
        setLinks({
          list: links.list.map((link, i) => (i === editingLinkIndex ? { name: newLinkName, url: newLinkURL } : link)),
        })
      } else {
        setLinks({ list: [...links.list, { name: newLinkName, url: newLinkURL }] })
      }
    }
    setEditingLinkIndex(null)
    linkNameRef.current.value = ''
    linkURLRef.current.value = ''
  }

  const startEditLink = (e, index) => {
    const link = links.list[index]
    linkNameRef.current.value = link.name
    linkURLRef.current.value = link.url
    setEditingLinkIndex(index)
    linkNameRef.current.focus()
  }

  const cancelEditLink = () => {
    setEditingLinkIndex(null)
    linkNameRef.current.value = ''
    linkURLRef.current.value = ''
  }

  const removeLink = (e, indexToRemove) => {
    setLinks({ list: links.list.filter((_, i) => i !== indexToRemove) })
    if (editingLinkIndex !== null) {
      if (indexToRemove === editingLinkIndex) {
        cancelEditLink()
      } else if (indexToRemove < editingLinkIndex) {
        setEditingLinkIndex(editingLinkIndex - 1)
      }
    }
  }

  // Effects
  // The preview URL is only alive while this modal is
  useEffect(
    () => () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    },
    [],
  )

  useEffect(() => {
    if (typeof getActiveChain === 'function') {
      setActiveChain(getActiveChain())
    }
  }, [getActiveChain])

  // A <select> can only submit a value it holds an option for. Until the country list lands — or
  // if the request failed outright — the saved country has no option, the select falls back to
  // its first one, and saving anything else on the form would quietly wipe it. Carrying the saved
  // country as its own option closes that door; onchain origins ship with the build and are
  // always present already.
  const coverArt = Boolean(coverPreview) && !coverBroken

  const savedOrigin = profile?.origin ?? null
  const savedCountryMissing =
    Boolean(savedOrigin) && isCountryCode(savedOrigin.code) && !countries.some((country) => country.iso_code === savedOrigin.code)

  return (
    <DialogSheet
      ref={dialogRef}
      className={styles.profileModal}
      aria-labelledby={titleId}
      lightDismiss
      onClose={(e) => e.stopPropagation()}
      onCancel={(e) => e.stopPropagation()}
      onExited={() => setShowProfileModal(false)}
    >
      <div className={styles.profileModal__card}>
        <header className={styles.profileModal__header}>
          <button type="button" className={styles.profileModal__closeBtn} aria-label="Close" onClick={closeDialog}>
            <svg
              fill="none"
              height="16"
              width="16"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
          <h3 id={titleId} className={styles.profileModal__title}>Edit Profile</h3>
          <div className={styles.profileModal__headerSpacer} />
        </header>

        <form className={styles.profileModal__form} onSubmit={handleSubmit} encType="multipart/form-data">
          <main className={styles.profileModal__body}>
            {syncsOnchain && (
              <p className={styles.profileModal__upHint}>
                Changes save to Hup straight away, then sync to your{' '}
                <a href={`https://universaleverything.io/${profile?.wallet_address}`} target="_blank" rel="noopener noreferrer">
                  Universal Profile
                </a>{' '}
                onchain — your wallet asks you to sign that part. Birthday and origin stay on Hup.
              </p>
            )}

            {/* An earlier save that never reached the chain: the profile here is right, the
                Universal Profile behind it is still the old one. */}
            {profile?.syncPending && (
              <div className={styles.profileModal__syncNotice}>
                <span>Saved on Hup, not yet on your Universal Profile.</span>
                <button type="button" className={styles.profileModal__syncBtn} onClick={syncOnchain}>
                  Sync
                </button>
              </div>
            )}

            {/* Cover — first here because it is first on the profile. A Universal Profile's is
                the LSP3 backgroundImage; everyone else's is Hup's own. */}
            {/* The picture and cover on a live copy of the profile header, avatar on the right as
                the page draws it. Files wait in state and are pinned on save. */}
            <BannerEditor
              title={previewName}
              subtitle={previewBio}
              titlePlaceholder="Your name"
              subtitlePlaceholder="Your bio shows here"
              coverSrc={coverArt ? coverPreview : null}
              avatarSrc={avatarPreview}
              coverPosition={coverPosition}
              onCoverPositionChange={setCoverPosition}
              onCoverPick={showCover}
              onAvatarPick={showPFP}
              onCoverRemove={removeCover}
              onCoverError={() => setCoverBroken(true)}
              onAvatarError={handleBrokenAvatar}
              avatarShape="circle"
              avatarSide="end"
              labels={{ addCover: 'Add a cover', addCoverHint: 'Runs across the top of your profile' }}
            />
            <input type="hidden" name="profileImage_hidden" defaultValue={profile?.profileImageName} />

            {/* Username — saves itself, against its own signature, so it sits outside the form's
                fields even while it sits among them. */}
            <UsernameField
              key={profile?.wallet_address}
              address={profile?.wallet_address}
              username={profile?.username}
              onClaimed={() => mutate?.()}
            />

            {/* Name */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label}>Name</label>
              <input
                ref={nameRef}
                className={styles.profileModal__input}
                type="text"
                name="name"
                defaultValue={PLACEHOLDER_NAMES.has(profile?.name) ? '' : profile?.name}
                onChange={(e) => setPreviewName(e.target.value)}
                placeholder="Your name"
              />
            </div>

            {/* Bio */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label}>Bio</label>
              <textarea
                ref={descriptionRef}
                className={styles.profileModal__textarea}
                name="description"
                defaultValue={profile?.description}
                onChange={(e) => setPreviewBio(e.target.value)}
                placeholder="Tell us about yourself..."
                rows={3}
              />
            </div>

            {/* Birthday */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label}>Birthday</label>
              <input
                className={styles.profileModal__input}
                type="date"
                name="birthday"
                defaultValue={profile?.birthday || ''}
                max={new Date().toISOString().slice(0, 10)}
              />
            </div>

            {/* From — Hup-native like the birthday above it, so a Universal Profile sets it here
                too. Country-level and no finer: a post is permanent, and this is the one thing on
                a profile that could tie a pseudonym to a place, so it stays coarse, opt-in and
                erasable. The onchain origins sit on top for everyone whose honest answer is a
                chain rather than a country. */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label} htmlFor="pm-origin">
                From
              </label>
              <select
                id="pm-origin"
                name="origin"
                className={styles.profileModal__select}
                value={originCode}
                onChange={(e) => setOriginCode(e.target.value)}
              >
                <option value="">Not shown</option>
                <optgroup label="Onchain">
                  {ORIGIN_OPTIONS.map((option) => (
                    <option key={option.slug} value={option.slug}>
                      {`${option.emoji} ${option.label}`}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Countries">
                  {savedCountryMissing && (
                    <option value={savedOrigin.code}>{savedOrigin.label}</option>
                  )}
                  {countries.map((country) => (
                    <option key={country.iso_code} value={country.iso_code}>
                      {country.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <small className={styles.profileModal__badgeHint}>Shown next to your name on your profile. Leave it unset to keep it to yourself.</small>
            </div>

            {/* Accent — a premium perk, so the field is a link to /premium until it is bought.
                Rendered rather than hidden: an unexplained absence reads as a missing feature. */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label} htmlFor="pm-accent">
                Accent colour
              </label>
              {isPremium ? (
                <div className={styles.profileModal__accentRow}>
                  <input
                    id="pm-accent"
                    name="accent"
                    type="color"
                    className={styles.profileModal__accentInput}
                    value={accent || DEFAULT_ACCENT}
                    onChange={(e) => setAccent(e.target.value)}
                  />
                  <code className={styles.profileModal__accentValue}>{accent || 'Not set'}</code>
                  {accent && (
                    <button type="button" className={styles.profileModal__accentClear} onClick={() => setAccent('')}>
                      Clear
                    </button>
                  )}
                </div>
              ) : (
                <Link href="/premium" className={styles.profileModal__accentLocked}>
                  <SealCheckIcon size={14} weight="fill" />
                  Choose your own colour with Premium
                </Link>
              )}
              <small className={styles.profileModal__badgeHint}>
                Themes your profile page instead of the connected chain&apos;s colour.
              </small>
            </div>

            {/* Community tag — only offered when the wallet actually belongs somewhere that grants one */}
            {badges.length > 0 && (
              <div className={styles.profileModal__field}>
                <label className={styles.profileModal__label}>Community tag</label>
                <div className={styles.profileModal__chips}>
                  <button
                    type="button"
                    className={clsx(styles.profileModal__badge, !selectedBadge && styles['profileModal__badge--selected'])}
                    onClick={() => setSelectedBadge(null)}
                  >
                    None
                  </button>
                  {badges.map((badge) => (
                    <button
                      key={badgeKey(badge)}
                      type="button"
                      className={clsx(
                        styles.profileModal__badge,
                        badgeKey(selectedBadge) === badgeKey(badge) && styles['profileModal__badge--selected'],
                      )}
                      onClick={() => setSelectedBadge(badge)}
                      title={`Member of ${badge.communityName}`}
                    >
                      {badge.logoUrl && <img src={badge.logoUrl} alt="" width={12} height={12} />}
                      {badge.tag}
                    </button>
                  ))}
                </div>
                <small className={styles.profileModal__badgeHint}>
                  Worn next to your name. It comes off by itself if you leave the community.
                </small>
              </div>
            )}

            {/* Tags */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label}>Tags</label>
              {tags.list.length > 0 && (
                <div className={styles.profileModal__chips}>
                  {tags.list.map((tag, i) => (
                    <span key={`tag-${i}`} className={styles.profileModal__chip}>
                      #{tag}
                      <button type="button" onClick={(e) => removeTag(e, tag)} aria-label={`Remove ${tag}`}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className={styles.profileModal__addRow}>
                <input
                  ref={tagRef}
                  type="text"
                  placeholder="Add a tag…"
                  className={styles.profileModal__input}
                  onKeyDown={(e) => {
                    // Enter that confirms an IME composition (Chinese, Japanese, Korean input) is
                    // not a submit: the tag would be added half-typed
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
                    e.preventDefault()
                    addTag()
                  }}
                />
                <button type="button" onClick={addTag} className={styles.profileModal__addBtn}>
                  Add
                </button>
              </div>
            </div>

            {/* Interests */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label}>Interests</label>
              <div className={styles.profileModal__interests}>
                {INTEREST_OPTIONS.map((option) => {
                  const picked = interests.includes(option.slug)

                  return (
                    <button
                      key={`interest-${option.slug}`}
                      type="button"
                      className={clsx(styles.profileModal__interest, picked && styles['profileModal__interest--picked'])}
                      /* The chip wears the card's own gradient once picked, so the row in the
                         modal and the row on the profile are recognisably the same object. */
                      style={picked ? { '--interest-from': option.gradient[0], '--interest-to': option.gradient[1] } : undefined}
                      aria-pressed={picked}
                      disabled={!picked && interests.length >= MAX_INTERESTS}
                      onClick={() => toggleInterest(option.slug)}
                    >
                      <InterestIcon slug={option.slug} size={14} weight={picked ? 'fill' : 'regular'} />
                      {option.label}
                    </button>
                  )
                })}
              </div>
              <small className={styles.profileModal__badgeHint}>
                {interests.length} of {MAX_INTERESTS} picked. They show as cards under your bio.
              </small>
            </div>

            {/* Links */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label}>Links</label>
              {links.list.length > 0 && (
                <div className={styles.profileModal__linkList}>
                  {links.list.map((link, i) => (
                    <div
                      key={`link-${i}`}
                      className={clsx(styles.profileModal__linkItem, i === editingLinkIndex && styles['profileModal__linkItem--editing'])}
                    >
                      <div className={styles.profileModal__linkInfo}>
                        <span className={styles.profileModal__linkName}>{link.name}</span>
                        <span className={styles.profileModal__linkUrl}>{link.url}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => startEditLink(e, i)}
                        aria-label={`Edit ${link.name}`}
                        className={styles.profileModal__linkEdit}
                      >
                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => removeLink(e, i)}
                        aria-label={`Remove ${link.name}`}
                        className={styles.profileModal__linkRemove}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className={styles.profileModal__addRow}>
                <input ref={linkNameRef} type="text" placeholder="Label" className={styles.profileModal__input} />
                <input ref={linkURLRef} type="text" placeholder="https://…" className={styles.profileModal__input} />
                <button type="button" onClick={addLink} className={styles.profileModal__addBtn}>
                  {editingLinkIndex !== null ? 'Update' : 'Add'}
                </button>
                {editingLinkIndex !== null && (
                  <button
                    type="button"
                    onClick={cancelEditLink}
                    className={clsx(styles.profileModal__addBtn, styles['profileModal__addBtn--ghost'])}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {/* Readable — Hup-native like the origin: the number shown under the name. */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label} htmlFor="pm-readable">
                Readable number
              </label>
              <input
                id="pm-readable"
                name="readableNumber"
                type="text"
                inputMode="tel"
                className={styles.profileModal__input}
                value={numberInput}
                onChange={(e) => setNumberInput(e.target.value)}
                placeholder="+0 4242"
                autoComplete="off"
                spellCheck={false}
              />
              {showNumberLookup && (
                <small className={styles.profileModal__badgeHint} role="status">
                  {numberLookup.isPending && `Looking up ${formatName(numberQuery)}…`}
                  {numberLookup.isError && 'The Readable registry could not be read. Try again in a moment.'}
                  {numberLookup.isSuccess &&
                    (numberLookup.data ? (
                      <>
                        <strong>{numberLookup.data.name}</strong>
                        {numberLookup.data.address ? (
                          <>
                            {' '}
                            points to <code>{shortAddress(numberLookup.data.address)}</code>.
                          </>
                        ) : (
                          ' is registered.'
                        )}
                      </>
                    ) : (
                      `${formatName(numberQuery)} isn’t a registered Readable number.`
                    ))}
                </small>
              )}
              <small className={styles.profileModal__badgeHint}>
                Shown under your name, linked to its page on readable.name. Leave it empty to show the primary name this wallet chose there.
              </small>
            </div>

            {/* Tunnel — Hup-native like the origin: the account Message on this profile opens. */}
            <div className={styles.profileModal__field}>
              <label className={styles.profileModal__label} htmlFor="pm-tunnel">
                Tunnel address
              </label>
              <input
                id="pm-tunnel"
                name="tunnelAddress"
                type="text"
                className={styles.profileModal__input}
                value={tunnelInput}
                onChange={(e) => setTunnelInput(e.target.value)}
                placeholder="0x…, +0 4242 or your Tunnel invite link"
                autoComplete="off"
                spellCheck={false}
              />
              {/* Where a Readable number points now, which is the wallet that will be saved */}
              {showTunnelLookup && (
                <small className={styles.profileModal__badgeHint} role="status">
                  {tunnelLookup.isPending && `Looking up ${formatName(tunnelQuery)}…`}
                  {tunnelLookup.isError && 'The Readable registry could not be read. Try again in a moment.'}
                  {tunnelLookup.isSuccess &&
                    (tunnelLookup.data ? (
                      <>
                        <strong>{formatName(tunnelQuery)}</strong> points to <code>{shortAddress(tunnelLookup.data)}</code>. That wallet is what gets saved.
                      </>
                    ) : (
                      `${formatName(tunnelQuery)} doesn’t point to a wallet.`
                    ))}
                </small>
              )}
              <small className={styles.profileModal__badgeHint}>
                Message on your profile opens a Tunnel chat with this account. Paste its address, its Readable number, or the link from My QR code in Tunnel. Leave it empty to use this wallet.
              </small>
            </div>
          </main>

          <footer className={styles.profileModal__footer}>
            {/* Beside the button, not at the end of the scrolling fields: from the top of the form
                a failed save looked like a button that did nothing. */}
            {error && (
              <p className={styles.profileModal__error} role="alert">
                {error}
              </p>
            )}
            <button type="submit" className={styles.profileModal__submitBtn} disabled={isPending}>
              {isSigning ? 'Sign in your wallet…' : isPending ? 'Saving…' : 'Save changes'}
            </button>
          </footer>
        </form>
      </div>
    </DialogSheet>
  )
}
