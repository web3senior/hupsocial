'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mutate as mutateGlobal } from 'swr'
import clsx from 'clsx'
import Link from 'next/link'
import { ArrowClockwiseIcon, BellIcon, ChecksIcon, GearSixIcon, WalletIcon, WarningCircleIcon } from '@phosphor-icons/react'
import Tooltip from '@/components/ui/Tooltip'
import { useConnection, useSignMessage } from 'wagmi'
import { Spinner } from '@/components/Loading'
import PullToRefresh from '@/components/ui/PullToRefresh'
import { usePullToRefresh } from '@/hooks/usePullToRefresh'
import { useClientMounted } from '@/hooks/useClientMount'
import { openConnect } from '@/lib/connectDialog'
import NotificationRow from './NotificationRow'
import { FILTERS, applyReadState, buildGroups, buildSections } from './notificationModel'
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

async function saveReadState(body) {
  const response = await fetch('/api/v1/notifications', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  })
  if (!response.ok || !(await response.json()).success) throw new Error('Could not save read status')
}

export default function ActivityFeed() {
  const mounted = useClientMounted()
  const { address, isConnected, isConnecting, isReconnecting, chain } = useConnection()

  if (!mounted || isConnecting || isReconnecting) return <SkeletonFeed />
  if (!isConnected || !address) {
    return (
      <EmptyState icon={BellIcon} title="Your notifications" detail="Connect your wallet to see who followed you, liked your posts or replied.">
        <button type="button" className={styles.feed__primary} onClick={() => openConnect()}>
          <WalletIcon size={18} aria-hidden="true" />
          Connect wallet
        </button>
      </EmptyState>
    )
  }

  // Never reuse rows, read batches or outstanding requests across accounts.
  return <WalletFeed key={address} address={address} chain={chain} />
}

function WalletFeed({ address, chain }) {
  const { mutateAsync: signMessageAsync } = useSignMessage()
  const [filter, setFilter] = useState('inbox')
  const [feed, setFeed] = useState(() => readSessionCache(`${address}|inbox`))
  const [counts, setCounts] = useState(feed?.counts ?? null)
  const [request, setRequest] = useState(null)
  const [error, setError] = useState(null)
  const [readError, setReadError] = useState(null)
  const [isMarkingAll, setIsMarkingAll] = useState(false)
  const pendingReadIds = useRef(new Set())
  const readBatchTimer = useRef(null)
  const sentinelRef = useRef(null)
  const activeRequest = useRef(null)
  const countVersion = useRef(0)
  const nextBeforeId = feed?.nextBeforeId
  const isLoading = !feed && !error
  const isPaging = request === 'append'

  const loadNotifications = useCallback(async (beforeId = null) => {
    activeRequest.current?.controller.abort()
    const controller = new AbortController()
    const { signal } = controller
    // A read can finish after this GET starts. Keep its confirmation even if the response
    // still contains the old flag and unread counts.
    const pending = { controller, readIds: new Set() }
    activeRequest.current = pending
    const version = ++countVersion.current
    setRequest(beforeId ? 'append' : 'refresh')
    setError(null)

    try {
      const params = new URLSearchParams({
        wallet_address: address,
        filter: filter === 'unread' ? 'inbox' : filter,
        ...(filter === 'unread' && { unread: '1' }),
        ...(beforeId && { before_id: beforeId }),
        limit: String(PAGE_SIZE),
      })
      const response = await fetch(`/api/v1/notifications?${params}`, { signal })
      const payload = await response.json()
      if (signal.aborted) return
      if (!response.ok || !payload.success) throw new Error(payload.error || 'Failed to fetch notifications')

      const rows = payload.data.filter((row) => row.recipient_wallet_address?.toLowerCase() === address.toLowerCase())
      const notifications = applyReadState(rows, pending.readIds)
      setFeed((previous) => ({
        notifications: beforeId ? [...previous.notifications, ...notifications] : notifications,
        nextBeforeId: payload.nextBeforeId,
        paged: Boolean(beforeId),
      }))
      if (version === countVersion.current) setCounts(payload.meta?.unread_by_filter ?? EMPTY_COUNTS)
    } catch (err) {
      if (signal.aborted) return
      console.error('Notifications fetch error:', err)
      setError({ beforeId, message: beforeId ? 'Could not load older notifications.' : 'Could not load notifications.' })
    } finally {
      if (!signal.aborted) {
        activeRequest.current = null
        setRequest(null)
      }
    }
  }, [address, filter])

  useEffect(() => {
    const timer = setTimeout(() => loadNotifications(), 0)
    return () => {
      clearTimeout(timer)
      activeRequest.current?.controller.abort()
    }
  }, [loadNotifications])

  useEffect(() => {
    // Unread is a snapshot for this visit. Keep rows in place as the viewer reads them,
    // but always request the remaining unread set on the next visit.
    if (!feed || filter === 'unread') return
    sessionCache.set(`${address}|${filter}`, { ...feed, counts, savedAt: Date.now() })
  }, [address, filter, feed, counts])

  const selectFilter = (next) => {
    if (next === filter) return
    activeRequest.current?.controller.abort()
    setFilter(next)
    setFeed(readSessionCache(`${address}|${next}`))
    setError(null)
    setRequest('refresh')
  }

  const refreshCounts = useCallback(async () => {
    const version = ++countVersion.current
    try {
      const response = await fetch(`/api/v1/notifications?wallet_address=${address}&counts_only=1`)
      const payload = await response.json()
      if (payload.success && version === countVersion.current) setCounts(payload.meta.unread_by_filter)
    } catch (err) {
      console.error('Failed to refresh notification counts:', err)
    }
  }, [address])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden || activeRequest.current) return
      // Preserve the reader's place in a deep feed or a partially read Unread snapshot.
      if (feed?.paged || (filter === 'unread' && feed?.notifications.length)) refreshCounts()
      else loadNotifications()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [feed, filter, loadNotifications, refreshCounts])

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!nextBeforeId || request || error || !sentinel) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        loadNotifications(nextBeforeId)
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [nextBeforeId, request, error, loadNotifications])

  const pullState = usePullToRefresh({ onRefresh: loadNotifications, enabled: !request && !isMarkingAll })

  // A reply belongs to several filters. Drop inactive snapshots and refresh the sidebar after
  // a successful write so changing filters cannot bring a cleared badge back.
  const confirmRead = useCallback((ids) => {
    for (const entry of FILTERS) sessionCache.delete(`${address}|${entry.id}`)
    if (activeRequest.current) {
      if (!ids) activeRequest.current.readIds = null
      else ids.forEach((id) => activeRequest.current.readIds?.add(id))
    }
    setFeed((current) => current && {
      ...current,
      notifications: applyReadState(current.notifications, ids),
    })
    if (!ids) setCounts(EMPTY_COUNTS)
    refreshCounts()
    mutateGlobal((key) => typeof key === 'string' && key.startsWith(`/api/v1/notifications?wallet_address=${address}&`))
  }, [address, refreshCounts])

  const markAsRead = useCallback((ids) => {
    ids.forEach((id) => pendingReadIds.current.add(id))
    if (readBatchTimer.current) return
    // Let this wallet's final batch finish even if the viewer navigates away.
    readBatchTimer.current = setTimeout(async () => {
      readBatchTimer.current = null
      const batch = pendingReadIds.current
      pendingReadIds.current = new Set()
      if (!batch.size) return
      try {
        await saveReadState({ ids: [...batch], wallet_address: address })
        confirmRead(batch)
      } catch {
        setReadError('Could not save read status. Refresh to try again.')
      }
    }, 500)
  }, [address, confirmRead])

  const markAllAsRead = async () => {
    if (!counts?.inbox || isMarkingAll) return
    const message = `Mark all notifications as read\nTimestamp: ${Date.now()}`
    setIsMarkingAll(true)
    setReadError(null)
    try {
      const signature = await signMessageAsync({ message })
      await saveReadState({ mark_all: true, message, signature, ...(chain?.id === 42 && { up_address: address }) })
      pendingReadIds.current.clear()
      confirmRead(null)
    } catch (err) {
      if (err.code !== 4001 && err.cause?.code !== 4001) setReadError('Could not mark all notifications as read. Try again.')
    } finally {
      setIsMarkingAll(false)
    }
  }

  const groups = useMemo(() => buildGroups(feed?.notifications ?? []), [feed])
  const sections = useMemo(() => buildSections(groups), [groups])
  const rowIndexByKey = useMemo(() => new Map(groups.map((group, index) => [group.key, index])), [groups])
  const activeFilter = FILTERS.find((entry) => entry.id === filter)
  const hasGroups = groups.length > 0

  return (
    <div className={styles.feed}>
      <PullToRefresh {...pullState} label="Refreshing notifications" />
      <FeedHeader
        filter={filter}
        counts={counts}
        failed={Boolean(error)}
        onSelect={selectFilter}
        onRefresh={() => {
          setReadError(null)
          loadNotifications()
        }}
        refreshing={request === 'refresh'}
        onMarkAll={markAllAsRead}
        markingAll={isMarkingAll}
      />

      {readError && <p className={styles.feed__error} role="alert">{readError}</p>}
      <div aria-busy={Boolean(request) || isLoading}>
        {isLoading && <SkeletonRows />}
        {!hasGroups && error && (
          <EmptyState icon={WarningCircleIcon} title={error.message} alert>
            <button type="button" className={styles.feed__more} onClick={() => loadNotifications()}>
              Try again
            </button>
          </EmptyState>
        )}
        {feed && !hasGroups && !error && (
          <EmptyState icon={activeFilter.icon} title={activeFilter.empty} detail={activeFilter.detail}>
            {filter !== 'inbox' && (
              <button type="button" className={styles.feed__more} onClick={() => selectFilter('inbox')}>
                View all notifications
              </button>
            )}
          </EmptyState>
        )}
        {sections.map((section) => (
          <section key={section.id}>
            <h2 className={styles.feed__sectionTitle}>{section.label}</h2>
            <ol className={styles.feed__rows} role="list">
              {section.groups.map((group) => {
                const index = rowIndexByKey.get(group.key)
                return (
                  <li key={group.key}>
                    <NotificationRow
                      group={group}
                      viewerAddress={address}
                      onRead={markAsRead}
                      deferRender={index >= DEFERRED_RENDER_FROM_INDEX}
                      mediaPriority={index < PRIORITY_MEDIA_ROWS}
                    />
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>

      {hasGroups && (
        <footer className={styles.feed__footer}>
          {error ? (
            <div className={styles.feed__error} role="alert">
              {error.message}
              <button type="button" className={styles.feed__retry} onClick={() => loadNotifications(error.beforeId)}>
                Retry
              </button>
            </div>
          ) : nextBeforeId ? (
            <>
              <span ref={sentinelRef} className={styles.feed__sentinel} aria-hidden="true" />
              <button type="button" className={styles.feed__more} disabled={Boolean(request)} onClick={() => loadNotifications(nextBeforeId)}>
                {isPaging ? <Spinner size={16} label="Loading older notifications" /> : 'Show more'}
              </button>
            </>
          ) : (
            <span className={styles.feed__status}>End of notifications</span>
          )}
        </footer>
      )}
    </div>
  )
}

function FeedHeader({ filter = 'inbox', counts, failed, onSelect, onRefresh, refreshing, onMarkAll, markingAll }) {
  const total = counts?.inbox
  return (
    <header className={styles.feed__header} inert={!onSelect}>
      <div className={styles.feed__toolbar}>
        <div className={styles.feed__summary}>
          {counts ? (
            total > 0 ? (
              <>
                <span className={styles.feed__dot} aria-hidden="true" />
                {compactNumber.format(total)} unread
              </>
            ) : (
              <>
                <ChecksIcon size={18} weight="bold" aria-hidden="true" />
                All caught up
              </>
            )
          ) : !failed && <span className={styles.feed__placeholder} aria-hidden="true" />}
        </div>
        {(total > 0 || markingAll) && (
          <button type="button" className={styles.feed__bulkAction} disabled={markingAll} onClick={onMarkAll}>
            {markingAll ? <Spinner size={16} label="Marking all as read" /> : <ChecksIcon size={17} weight="bold" aria-hidden="true" />}
            Mark all as read
          </button>
        )}
        <Tooltip content="Refresh notifications" size="compact" hoverOnly>
          <button type="button" className={styles.feed__tool} aria-label="Refresh notifications" disabled={refreshing} onClick={onRefresh}>
            {refreshing ? <Spinner size={18} label="Refreshing notifications" /> : <ArrowClockwiseIcon size={19} aria-hidden="true" />}
          </button>
        </Tooltip>
        <Tooltip content="Notification settings" size="compact" hoverOnly>
          <Link className={styles.feed__tool} href="/settings?tab=notification" aria-label="Notification settings">
            <GearSixIcon size={20} aria-hidden="true" />
          </Link>
        </Tooltip>
      </div>
      <div className={styles.feed__tabs} role="group" aria-label="Notification filters">
        {FILTERS.map(({ id, label }) => {
          const count = counts?.[id]
          return (
            <button
              key={id}
              type="button"
              className={clsx(styles.feed__tab, id === filter && styles['feed__tab--active'])}
              aria-pressed={id === filter}
              onClick={() => onSelect(id)}
            >
              {label}
              {id !== 'inbox' && count > 0 && (
                <span className={styles.feed__count}>
                  {compactNumber.format(count)}
                  <span className={styles.feed__hidden}> unread</span>
                </span>
              )}
            </button>
          )
        })}
      </div>
    </header>
  )
}

function EmptyState({ icon: Icon, title, detail, alert, children }) {
  return (
    <div className={styles.feed__empty}>
      <div className={styles.feed__illustration} aria-hidden="true">
        <Icon size={36} weight="duotone" />
      </div>
      <div role={alert ? 'alert' : 'status'}>
        <h2 className={styles.feed__emptyTitle}>{title}</h2>
        {detail && <p className={styles.feed__detail}>{detail}</p>}
      </div>
      {children}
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

export function SkeletonFeed() {
  return (
    <div className={styles.feed} aria-busy="true">
      <FeedHeader />
      <SkeletonRows />
    </div>
  )
}
