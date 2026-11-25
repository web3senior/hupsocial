'use client'

import { Spinner } from '@/components/Loading'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { ArrowClockwiseIcon, ArrowUpIcon, CubeIcon, ListDashesIcon, PulseIcon, UsersIcon } from '@phosphor-icons/react'
import useStoredChoice from '@/hooks/useStoredChoice'
import SegmentedControl from '@/components/ui/SegmentedControl'
import ActivityBlock, { BlockGap } from './ActivityBlock'
import ActivityFeed from './ActivityFeed'
import ActivityTape from './ActivityTape'
import ActivityLoader from './ActivityLoader'
import ActivitySkeleton from './ActivitySkeleton'
import { TABS, groupIntoBlocks, groupIntoDays, skippedBlocksBetween } from './activityModel'
import styles from './ActivityStream.module.scss'

const PAGE_SIZE = 50
// Long enough that an idle tab is not polling the union query every few seconds, short enough
// that the page feels live while somebody watches it.
const REFRESH_MS = 45_000
// Below this scroll depth new blocks are simply prepended; past it they would yank the reading
// position, so the pill offers the jump instead.
const PILL_SCROLL_THRESHOLD = 220
// Blocks from here on skip rendering while offscreen; a long session merges in hundreds
const DEFERRED_RENDER_FROM_INDEX = 6

// Feed leads because it is what a newcomer can read without knowing what a block is; Blocks and
// Tape are the chain-literate readings of the same rows, one click away.
const VIEWS = [
  { value: 'feed', label: 'Feed', icon: UsersIcon },
  { value: 'blocks', label: 'Blocks', icon: CubeIcon },
  { value: 'tape', label: 'Tape', icon: ListDashesIcon },
]

// The filters carry an empty-state message and a kind list the segmented control has no use for,
// so it gets the two fields it reads and nothing else
const TAB_OPTIONS = TABS.map((tab) => ({ value: tab.id, label: tab.label }))
const TAB_IDS = TABS.map((tab) => tab.id)
const VIEW_IDS = VIEWS.map((view) => view.value)

const tabById = (id) => TABS.find((tab) => tab.id === id) || TABS[0]

// Rows are keyed by uid, which is unique per source row, so a cursor landing on a shared
// timestamp can repeat a row without it ever rendering twice. `kept` wins any uid collision;
// the merged list is re-sorted because a page always spans several sources.
const mergeRows = (kept, added) => {
  const seen = new Set(kept.map((row) => row.uid))
  return [...kept, ...added.filter((row) => !seen.has(row.uid))].sort((a, b) => b.ts - a.ts)
}

// The rows each filter last showed, kept for the SPA session so coming back to Activity paints
// them at once and merges anything newer in above, instead of starting over on the loader.
// Module scope outlives the route; a reload starts fresh. Older than this, a visit loads anew.
const SESSION_TTL_MS = 10 * 60_000
const sessionRows = new Map()
const readSessionRows = (tabId) => {
  const entry = sessionRows.get(tabId)
  return entry && Date.now() - entry.at < SESSION_TTL_MS ? entry : null
}

export default function ActivityStream() {
  // Which slice you watch and how you read it are both habits, so a reload lands back where you
  // left off rather than on 'All' in Feed every time
  const [tab, setTab] = useStoredChoice('activity-filter', TAB_IDS, TABS[0].id)
  const [view, setView] = useStoredChoice('activity-view', VIEW_IDS, VIEWS[0].value)
  const [initialEntry] = useState(() => readSessionRows(tab))
  const [rows, setRows] = useState(() => initialEntry?.rows ?? [])
  const [nextCursor, setNextCursor] = useState(() => initialEntry?.nextCursor ?? null)
  const [isLoading, setIsLoading] = useState(!initialEntry)
  const [isPaging, setIsPaging] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState(null)
  // uids that arrived on a poll rather than the first page — only these animate in.
  const [newUids, setNewUids] = useState(() => new Set())
  const [pendingCount, setPendingCount] = useState(0)

  // The tab the on-screen rows belong to — a poll that lands after a tab switch must not merge
  // its rows into the new tab's list.
  const appliedTab = useRef(tab)
  const requestedTab = useRef(tab)
  // Mirror of `rows` for the merge path, which has to diff against what is on screen without
  // reading state inside a setState updater. Synced after paint — a merge only ever runs from a
  // timer or a click, long after the rows it compares against were rendered.
  const rowsRef = useRef([])
  const paginationRef = useRef(null)
  const pagingRef = useRef(false)

  const load = useCallback(
    async ({ tabId, cursor = null, mode = 'replace', signal } = {}) => {
      const active = tabById(tabId)

      if (mode === 'append') {
        if (pagingRef.current) return
        pagingRef.current = true
        setIsPaging(true)
      }
      else if (mode === 'merge') setIsRefreshing(true)
      else setIsLoading(true)
      setError(null)

      try {
        const params = new URLSearchParams({ limit: String(PAGE_SIZE) })
        if (active.kinds) params.set('kinds', active.kinds.join(','))
        if (cursor) params.set('before', String(cursor))

        const response = await fetch(`/api/v1/activity?${params}`, { signal })
        const payload = await response.json()

        if (!response.ok || !payload.success) throw new Error(payload.error || 'Failed to fetch activity')
        if (requestedTab.current !== tabId) return

        if (mode === 'append') {
          setRows((current) => mergeRows(current, payload.data))
          setNextCursor(payload.nextCursor)
        } else if (mode === 'merge') {
          // What counts as new is read from the ref, never from inside the state updater: React
          // may call an updater twice, and counting arrivals in there double-counts the pill.
          const known = new Set(rowsRef.current.map((row) => row.uid))
          const arrived = payload.data.filter((row) => !known.has(row.uid))

          if (arrived.length) {
            setNewUids(new Set(arrived.map((row) => row.uid)))
            if (window.scrollY > PILL_SCROLL_THRESHOLD) setPendingCount((count) => count + arrived.length)
          }

          // The cursor stays put: merging only adds rows above what is already loaded.
          setRows((current) => mergeRows(payload.data, current))
        } else {
          setRows(payload.data)
          setNextCursor(payload.nextCursor)
          setNewUids(new Set())
          setPendingCount(0)
        }

        appliedTab.current = tabId
      } catch (err) {
        if (err.name === 'AbortError') return
        if (requestedTab.current !== tabId) return
        console.error('Activity fetch error:', err)
        setError('Could not load activity.')
      } finally {
        if (mode === 'append') pagingRef.current = false
        if (!signal?.aborted) {
          setIsLoading(false)
          setIsPaging(false)
          setIsRefreshing(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    rowsRef.current = rows
    // Only rows that belong to the filter on screen; mid-switch they are still the old filter's
    if (appliedTab.current === tab && rows.length) sessionRows.set(tab, { rows, nextCursor, at: Date.now() })
  }, [rows, nextCursor, tab])

  useEffect(() => {
    const sentinel = paginationRef.current
    if (!sentinel || !nextCursor || isLoading || isPaging || isRefreshing || error || appliedTab.current !== tab) return

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      void load({ tabId: tab, cursor: nextCursor, mode: 'append' })
    }, { rootMargin: '300px 0px' })
    observer.observe(sentinel)

    return () => {
      observer.disconnect()
    }
  }, [tab, nextCursor, isLoading, isPaging, isRefreshing, error, load])

  useEffect(() => {
    requestedTab.current = tab
    const controller = new AbortController()
    // Deferred by a tick so the fetch's own setState lands outside the effect body.
    const timer = setTimeout(() => {
      const cached = readSessionRows(tab)
      if (!cached) {
        load({ tabId: tab, signal: controller.signal })
        return
      }
      // Paint what this filter showed last time, then fetch only what is newer than it. The ref is
      // set by hand because the merge diffs against it before the effect that syncs it has run.
      rowsRef.current = cached.rows
      appliedTab.current = tab
      setRows(cached.rows)
      setNextCursor(cached.nextCursor)
      setIsLoading(false)
      load({ tabId: tab, mode: 'merge', signal: controller.signal })
    }, 0)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [tab, load])

  // Poll the newest page while the tab is visible and merge anything new in above the fold.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (appliedTab.current !== tab) return
      load({ tabId: tab, mode: 'merge' })
    }, REFRESH_MS)

    return () => clearInterval(timer)
  }, [tab, load])

  // The arrival animation plays once. Clearing the flags after it finishes keeps a later re-render
  // (a profile resolving, a preview landing) from replaying it.
  useEffect(() => {
    if (newUids.size === 0) return

    const timer = setTimeout(() => setNewUids(new Set()), 2600)
    return () => clearTimeout(timer)
  }, [newUids])

  const blocks = useMemo(() => (view === 'blocks' ? groupIntoBlocks(rows) : []), [rows, view])
  const days = useMemo(() => (view === 'feed' ? groupIntoDays(rows) : []), [rows, view])
  const active = tabById(tab)

  const jumpToNewest = () => {
    setPendingCount(0)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <section className={styles.stream}>
      <header className={styles.stream__header}>
        <div className={styles.stream__bar}>
          {/* Tabs, because each filter swaps the feed below for a different set of rows */}
          <SegmentedControl options={TAB_OPTIONS} value={tab} onChange={setTab} label="Activity filters" as="tabs" size="sm" className={styles.stream__filters} />

          {/* How to read the rows and when to re-read them: one cluster, so it moves as a unit */}
          <div className={styles.stream__tools}>
            {/* A group rather than tabs: every view is the same rows, read differently */}
            <SegmentedControl options={VIEWS} value={view} onChange={setView} label="Layout" size="sm" iconOnly />

            <button
              type="button"
              className={styles.stream__refresh}
              onClick={() => load({ tabId: tab, mode: 'merge' })}
              disabled={isRefreshing || isLoading}
              aria-label="Refresh activity"
              title="Refresh"
            >
              {isRefreshing ? <Spinner size={14} color="currentColor" label="Refreshing" /> : <ArrowClockwiseIcon size={14} weight="bold" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      {pendingCount > 0 && (
        <button type="button" className={styles.stream__pill} onClick={jumpToNewest}>
          <ArrowUpIcon size={13} weight="bold" aria-hidden="true" />
          {pendingCount} new {pendingCount === 1 ? 'action' : 'actions'}
        </button>
      )}

      {isLoading ? (
        <ActivitySkeleton />
      ) : error ? (
        <div className={styles.stream__state}>
          <p>{error}</p>
          <button type="button" onClick={() => load({ tabId: tab })}>
            Try again
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className={styles.stream__state}>
          <PulseIcon size={28} />
          <p>{active.empty}</p>
        </div>
      ) : (
        <>
          <div className={styles.stream__body}>
            {view === 'feed' ? (
              <ActivityFeed days={days} />
            ) : view === 'blocks' ? (
              <div className={styles.stream__chain}>
                {blocks.map((block, index) => {
                  const skipped = skippedBlocksBetween(blocks[index - 1], block)

                  return (
                    <Fragment key={block.key}>
                      {skipped > 0 && <BlockGap skipped={skipped} networkId={block.networkId} />}
                      <ActivityBlock block={block} isNew={block.rows.some((row) => newUids.has(row.uid))} deferred={index >= DEFERRED_RENDER_FROM_INDEX} />
                    </Fragment>
                  )
                })}
              </div>
            ) : (
              <ActivityTape rows={rows} newUids={newUids} />
            )}
          </div>

          {nextCursor && (
            <div ref={paginationRef} className={styles.stream__pagination} aria-hidden="true" />
          )}
          {isPaging && <ActivityLoader />}
        </>
      )}
    </section>
  )
}
