'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mutate as mutateGlobal } from 'swr'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { BellIcon, ChecksIcon, UserIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { useConnection, useSignMessage } from 'wagmi'
import { Spinner } from '@/components/Loading'
import PullToRefresh from '@/components/ui/PullToRefresh'
import { usePullToRefresh } from '@/hooks/usePullToRefresh'
import { openConnect } from '@/lib/connectDialog'
import NotificationRow from './NotificationRow'
import { FILTERS, buildGroups, buildSections } from './notificationModel'
import styles from './ActivityFeed.module.scss'

// Rows collapse into groups, so a page of raw notifications yields far fewer visible rows — 40 keeps
// a first screen full without pushing past the endpoint's 50-row ceiling.
const PAGE_SIZE = 40
const EMPTY_COUNTS = { inbox: 0, mentions: 0, money: 0, you: 0, likes: 0 }
const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

// Rows past the first screen skip layout and paint while offscreen (content-visibility)
const DEFERRED_RENDER_FROM_INDEX = 8

// Post previews whose media may load at high priority: the top of the list, where the LCP image is
const PRIORITY_MEDIA_ROWS = 2

// Session-lifetime cache of loaded rows per wallet+filter: a revisit (or tab
// return) paints the previous data instantly and revalidates silently in the
// background — the skeleton only ever shows on the first visit. Same pattern
// as the home feed's session feed cache (db/feedCache); module scope survives route unmounts,
// a full reload starts fresh.
const CACHE_TTL_MS = 10 * 60 * 1000
const sessionCache = new Map()

const readSessionCache = (key) => {
  const entry = sessionCache.get(key)
  if (!entry) return null
  if (Date.now() - entry.savedAt > CACHE_TTL_MS) return null
  return entry
}

export default function ActivityFeed() {
  const { address, isConnected, chain } = useConnection()
  const { mutateAsync: signMessageAsync } = useSignMessage()

  // Snapshot from an earlier visit this session, if any. Safe to read in an
  // initializer: wagmi resolves the address synchronously on client-side
  // navigations, and after a hard reload the module cache is empty anyway.
  const [initialEntry] = useState(() => (address ? readSessionCache(`${address}|${FILTERS[0].id}`) : null))

  const [filter, setFilter] = useState(FILTERS[0].id)
  const [notifications, setNotifications] = useState(() => initialEntry?.notifications ?? [])
  const [nextPage, setNextPage] = useState(() => initialEntry?.nextPage ?? null)
  const [unreadByFilter, setUnreadByFilter] = useState(() => initialEntry?.unreadByFilter ?? EMPTY_COUNTS)
  const [isLoading, setIsLoading] = useState(false)
  const [isPaging, setIsPaging] = useState(false)
  const [error, setError] = useState(null)

  const pendingReadIds = useRef(new Set())
  const readBatchTimer = useRef(null)
  const sentinelRef = useRef(null)
  // Pages appended past the first. A background refresh only ever fetches page one, so once the
  // reader has scrolled deeper it would collapse the feed under them — only the counts refresh then.
  const pagesLoadedRef = useRef(1)
  // Cache key the on-screen rows belong to. During a tab switch the previous
  // tab's rows stay visible until the new data lands, so cache writes must
  // target the key that was applied, not the freshly selected one.
  const appliedKeyRef = useRef(initialEntry ? `${address}|${FILTERS[0].id}` : null)

  // Only what others did. Rows for your own actions ("You liked a post") have no tab here, so they
  // never scroll into view to be marked read — counting them promised unread rows nobody could
  // find. Inbox is exactly what the Priority tab lists, and what the sidebar badge counts.
  const totalUnread = unreadByFilter.inbox

  const loadNotifications = useCallback(
    async ({ page = 1, append = false, silent = false, signal } = {}) => {
      if (!address) return

      // Silent revalidation: cached rows are already on screen, so no skeleton
      // and no busy-dim — fresh data just replaces them when it lands.
      if (append) setIsPaging(true)
      else if (!silent) setIsLoading(true)
      setError(null)

      try {
        const params = new URLSearchParams({
          wallet_address: address,
          filter: filter === 'priority' ? 'inbox' : filter,
          ...(filter === 'priority' && { unread: '1' }),
          page: String(page),
          limit: String(PAGE_SIZE),
        })

        const response = await fetch(`/api/v1/notifications?${params}`, { signal })
        const payload = await response.json()

        if (!response.ok || !payload.success) {
          throw new Error(payload.error || 'Failed to fetch notifications')
        }

        setNotifications((current) => (append ? [...current, ...payload.data] : payload.data))
        setNextPage(payload.nextPage)
        pagesLoadedRef.current = append ? pagesLoadedRef.current + 1 : 1
        setUnreadByFilter(payload.meta?.unread_by_filter || EMPTY_COUNTS)
        appliedKeyRef.current = `${address}|${filter}`
      } catch (err) {
        if (err.name === 'AbortError') return
        console.error('Notifications fetch error:', err)
        setError('Could not load notifications.')
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false)
          setIsPaging(false)
        }
      }
    },
    [address, filter],
  )

  useEffect(() => {
    if (!isConnected || !address) return

    // Rows for this wallet+filter already on screen (mount hydration or a tab
    // switch that hit the cache) — revalidate without the skeleton or dim.
    const silent = appliedKeyRef.current === `${address}|${filter}`

    const controller = new AbortController()
    // Deferred by a tick so the fetch's own setState lands outside the effect body.
    const timer = setTimeout(() => loadNotifications({ signal: controller.signal, silent }), 0)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [address, isConnected, filter, loadNotifications])

  // Keep the cache in step with whatever the rows currently show — including
  // local read-state flips — so a revisit never resurrects unread badges the
  // user already cleared.
  useEffect(() => {
    if (!appliedKeyRef.current) return
    sessionCache.set(appliedKeyRef.current, { notifications, nextPage, unreadByFilter, savedAt: Date.now() })
  }, [notifications, nextPage, unreadByFilter])

  // A row can belong to several tabs at once (a reply counts under All and Mentions), so the tab
  // counters are re-read from the server after a write instead of guessed locally.
  const refreshCounts = useCallback(async () => {
    if (!address) return

    try {
      const response = await fetch(`/api/v1/notifications?wallet_address=${address}&counts_only=1`)
      const payload = await response.json()
      if (payload.success) setUnreadByFilter(payload.meta?.unread_by_filter || EMPTY_COUNTS)

      // The sidebar badge caches its count under its own SWR key; without this it keeps the stale
      // number until the next poll tick after rows are marked read here.
      mutateGlobal((key) => typeof key === 'string' && key.startsWith('/api/v1/notifications?'))
    } catch (err) {
      console.error('Failed to refresh notification counts:', err)
    }
  }, [address])

  // Coming back to the tab pulls in whatever arrived meanwhile, silently — the rows already on
  // screen stay put until the fresh ones replace them.
  useEffect(() => {
    if (!isConnected || !address) return

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return
      if (pagesLoadedRef.current > 1) refreshCounts()
      else loadNotifications({ silent: true })
    }

    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [address, isConnected, loadNotifications, refreshCounts])

  // The next page starts loading well before the footer arrives, so scrolling rarely meets the end
  // of the list. A failed page stops the chain; the footer button stays as the manual retry.
  const canAutoPage = Boolean(nextPage) && !isPaging && !isLoading && !error
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!canAutoPage || !sentinel) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        loadNotifications({ page: nextPage, append: true })
      },
      { rootMargin: '600px 0px' },
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [canAutoPage, nextPage, loadNotifications])

  // Pulling the top of the list down reloads page one in place: the rows stay put under the loader
  // and swap when the fresh ones land. Any deeper pages collapse back to the first, which is fine —
  // the reader is at the top, asking for what is new.
  const refreshFromPull = useCallback(() => loadNotifications({ silent: true }), [loadNotifications])
  const pullState = usePullToRefresh({ onRefresh: refreshFromPull, enabled: isConnected && Boolean(address) })

  // The previous tab's rows stay on screen, dimmed, until the new ones land — clearing first made
  // the feed collapse to skeletons and snap back on every tab press. A cached tab swaps in its
  // rows immediately instead (event handler, so direct setState is fine) and revalidates silently.
  const selectFilter = (next) => {
    if (next === filter) return

    setFilter(next)
    setNextPage(null)
    setError(null)

    const cached = address ? readSessionCache(`${address}|${next}`) : null
    if (cached) {
      setNotifications(cached.notifications)
      setNextPage(cached.nextPage)
      setUnreadByFilter(cached.unreadByFilter)
      appliedKeyRef.current = `${address}|${next}`
    }
  }

  const markAsRead = useCallback(
    (ids) => {
      if (!address || !ids?.length) return

      const idSet = new Set(ids.map(String))
      setNotifications((current) =>
        current.map((notification) =>
          idSet.has(String(notification.id)) && !notification.is_read
            ? { ...notification, is_read: true, read_at: new Date().toISOString() }
            : notification,
        ),
      )
      ids.forEach((id) => pendingReadIds.current.add(id))
      clearTimeout(readBatchTimer.current)
      readBatchTimer.current = setTimeout(async () => {
        const batch = [...pendingReadIds.current]
        pendingReadIds.current.clear()

        try {
          await fetch('/api/v1/notifications', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: batch, wallet_address: address }),
          })
          refreshCounts()
        } catch (err) {
          console.error('Failed to mark notifications as read:', err)
        }
      }, 500)
    },
    [address, refreshCounts],
  )

  // True while the wallet's signature prompt is open, so a second press can't stack a second prompt
  const [isMarkingAll, setIsMarkingAll] = useState(false)

  const markAllAsRead = useCallback(async () => {
    if (!address || totalUnread === 0) return

    const message = `Mark all notifications as read\nTimestamp: ${Date.now()}`

    let signature
    setIsMarkingAll(true)
    try {
      signature = await signMessageAsync({ message })
    } catch {
      return
    } finally {
      setIsMarkingAll(false)
    }

    setNotifications((current) =>
      current.map((notification) =>
        notification.is_read ? notification : { ...notification, is_read: true, read_at: new Date().toISOString() },
      ),
    )
    setUnreadByFilter(EMPTY_COUNTS)

    // Universal Profiles sign through the account contract, so the route needs the UP address to
    // run the ERC-1271 check instead of a plain EOA recovery.
    const isLukso = chain?.id === 42
    const body = { mark_all: true, message, signature, ...(isLukso && { up_address: address }) }

    try {
      await fetch('/api/v1/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      refreshCounts()
    } catch (err) {
      console.error('Failed to mark all notifications as read:', err)
    }
  }, [address, chain, totalUnread, refreshCounts, signMessageAsync])

  const groups = useMemo(() => {
    if (!isConnected || !address) return []

    const owned = notifications.filter(
      (notification) => notification.recipient_wallet_address?.toLowerCase() === address.toLowerCase(),
    )
    return buildGroups(owned)
  }, [address, isConnected, notifications])

  // Today / Yesterday / This week / Earlier, in the order the groups already arrive
  const sections = useMemo(() => buildSections(groups), [groups])
  // Position in the whole list, not within a section — the first-screen thresholds count rows
  const rowIndexByKey = useMemo(() => new Map(groups.map((group, index) => [group.key, index])), [groups])

  const activeFilter = FILTERS.find((entry) => entry.id === filter) || FILTERS[0]
  const hasGroups = groups.length > 0
  const showBulk = isConnected && totalUnread > 0
  // The pill keeps its last count while it drops away, instead of flashing "0 unread" on exit
  const [bulkCount, setBulkCount] = useState(totalUnread)
  if (totalUnread > 0 && totalUnread !== bulkCount) setBulkCount(totalUnread)
  const retry = () => (nextPage && hasGroups ? loadNotifications({ page: nextPage, append: true }) : loadNotifications())

  return (
    <div className={styles.feed}>
      <PullToRefresh {...pullState} label="Refreshing notifications" />

      <header className={styles.feed__header}>
        {/* Filters over one list, not page navigation: a group of pressed-state toggles, so a
            screen reader announces which filter is on (aria-current="page" claimed a page change) */}
        <div className={styles.feed__tabs} role="group" aria-label="Notification filters">
          {FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={clsx(styles.feed__tab, entry.id === filter && styles['feed__tab--active'])}
              aria-pressed={entry.id === filter}
              onClick={() => selectFilter(entry.id)}
            >
              {entry.label}
              {/* Tabs are fixed equal widths, so a counter coming or going re-centres its own
                  label without moving anything else — no reserved slot needed. */}
              {unreadByFilter[entry.id] > 0 && (
                <span className={styles.feed__count}>
                  {compactNumber.format(unreadByFilter[entry.id])}
                  <span className={styles.feed__hidden}> unread</span>
                </span>
              )}
            </button>
          ))}
        </div>

      </header>

      {/* Floats over the page, out of flow: when it comes or goes nothing in the feed moves. It
          rises from the bottom while there is something to clear and drops away once cleared. */}
      <Rise show={showBulk} className={styles.feed__bulk}>
        <span className={styles.feed__bulkCount}>{compactNumber.format(bulkCount)} unread</span>
        <button type="button" className={styles.feed__bulkAction} onClick={markAllAsRead} disabled={isMarkingAll || !showBulk}>
          {isMarkingAll ? <Spinner size={16} color="currentColor" /> : <ChecksIcon size={16} weight="bold" aria-hidden="true" />}
          Mark all as read
        </button>
      </Rise>

      <div
        className={clsx(styles.feed__list, isLoading && hasGroups && styles['feed__list--busy'])}
        aria-busy={isLoading || isPaging}
      >
        {isLoading && !hasGroups && <SkeletonRows />}

        {!isLoading && !hasGroups && error && (
          <div className={styles.feed__empty} role="alert">
            <WarningCircleIcon size={28} />
            <p>{error}</p>
            <button type="button" className={styles.feed__more} onClick={retry}>
              Try again
            </button>
          </div>
        )}

        {isConnected && !isLoading && !hasGroups && !error && (
          <div className={styles.feed__empty}>
            <BellIcon size={28} />
            <p>{activeFilter.empty}</p>
          </div>
        )}

        {!isConnected && (
          <div className={styles.feed__empty}>
            <UserIcon size={28} />
            <p>Connect your wallet to see your notifications.</p>
            <button type="button" className={styles.feed__more} onClick={() => openConnect()}>Connect wallet</button>
          </div>
        )}
        {sections.map((section) => (
          <section key={section.id} className={styles.feed__section} aria-labelledby={`notifications-${section.id}`}>
            <h2 id={`notifications-${section.id}`} className={styles.feed__sectionTitle}>
              {section.label}
            </h2>
            {section.groups.map((group) => {
              const index = rowIndexByKey.get(group.key) ?? 0
              return (
                <NotificationRow
                  key={group.key}
                  group={group}
                  viewerAddress={address}
                  onRead={markAsRead}
                  deferRender={index >= DEFERRED_RENDER_FROM_INDEX}
                  mediaPriority={index < PRIORITY_MEDIA_ROWS}
                />
              )
            })}
          </section>
        ))}
      </div>

      {hasGroups && error && (
        <div className={styles.feed__error} role="alert">
          <span>{error}</span>
          <button type="button" className={styles.feed__retry} onClick={retry}>
            Retry
          </button>
        </div>
      )}

      {hasGroups && (
        <footer className={styles.feed__footer}>
          {nextPage ? (
            <>
              <span ref={sentinelRef} className={styles.feed__sentinel} aria-hidden="true" />
              <button
                type="button"
                className={styles.feed__more}
                disabled={isPaging}
                onClick={() => loadNotifications({ page: nextPage, append: true })}
              >
                {isPaging ? <Spinner size={16} color="currentColor" /> : 'Show more'}
              </button>
            </>
          ) : (
            <span className={styles.feed__status}>You are all caught up</span>
          )}
        </footer>
      )}
    </div>
  )
}

// Each variant mirrors a real row: the lead avatar, the sentence, then an optional bold subject,
// stacked faces, or a quoted bubble with its Reply and Like pills. Mixing them keeps the list from
// reading as one shape stamped down the page.
const SKELETON_VARIANTS = [
  { sentence: '58%', subject: '40%', bubble: ['86%', '52%'], actions: true },
  { sentence: '64%', subject: '34%', stack: 3 },
  { sentence: '52%', subject: '46%' },
  { sentence: '60%', subject: '30%', bubble: ['74%'], actions: true },
  { sentence: '44%' },
  { sentence: '56%', subject: '38%', stack: 2 },
]

// Enough rows to overfill a tall screen: a short stack left the bottom of the page bare while the
// first page loaded
const SKELETON_ROW_COUNT = 10

/** Placeholder rows shown while the first page of notifications is in flight. */
export function SkeletonRows({ count = SKELETON_ROW_COUNT }) {
  return (
    // The list around it already carries aria-busy; the placeholder itself is decoration
    <div className={styles.feed__skeletonList} aria-hidden="true">
      <span className={styles.feed__skeletonSection} />
      {Array.from({ length: count }).map((_, index) => {
        const { sentence, subject, stack = 0, bubble, actions } = SKELETON_VARIANTS[index % SKELETON_VARIANTS.length]
        return (
          <div key={index} className={styles.feed__skeleton}>
            <span className={styles.feed__skeletonAvatar} />
            <div className={styles.feed__skeletonBody}>
              <div className={styles.feed__skeletonHead}>
                <span className={styles.feed__skeletonLine} style={{ width: sentence }} />
                <span className={clsx(styles.feed__skeletonLine, styles['feed__skeletonLine--time'])} />
              </div>
              {subject && <span className={clsx(styles.feed__skeletonLine, styles['feed__skeletonLine--subject'])} style={{ width: subject }} />}
              {stack > 0 && (
                <div className={styles.feed__skeletonStack}>
                  {Array.from({ length: stack }).map((_, face) => (
                    <span key={face} className={styles.feed__skeletonFace} />
                  ))}
                </div>
              )}
              {bubble && (
                <div className={styles.feed__skeletonBubble}>
                  {bubble.map((width, line) => (
                    <span key={line} className={styles.feed__skeletonBubbleLine} style={{ width }} />
                  ))}
                </div>
              )}
              {actions && (
                <div className={styles.feed__skeletonActions}>
                  <span className={styles.feed__skeletonPill} />
                  <span className={clsx(styles.feed__skeletonPill, styles['feed__skeletonPill--short'])} />
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The route-level loading shell: the filter strip as it will render, then the rows. Without the
 * strip the rows painted at the very top and jumped down by its height once the page arrived.
 */
export function SkeletonFeed() {
  return (
    <div className={styles.feed} aria-busy="true">
      <header className={styles.feed__header}>
        <div className={styles.feed__tabs} inert>
          {FILTERS.map((entry, index) => (
            <span key={entry.id} className={clsx(styles.feed__tab, index === 0 && styles['feed__tab--active'])}>
              {entry.label}
            </span>
          ))}
        </div>
      </header>
      <SkeletonRows />
    </div>
  )
}
