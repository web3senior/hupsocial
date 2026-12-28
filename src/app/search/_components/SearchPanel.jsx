'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import clsx from 'clsx'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import Profile from '@/components/Profile'
import SearchBox, { MIN_SEARCH_LENGTH } from '@/components/SearchBox'
import HupiFace from '@/components/hupi/HupiFace'
import CommunityLogo, { describeCommunity } from '@/components/search/CommunityLogo'
import { personFallback } from '@/components/search/person'
import useSearchPages from '@/components/search/useSearchPages'
import { isSameWord, SETTLE_MS, useSearchLookup } from '@/components/search/useSearchResults'
import EmptyState from '@/components/ui/EmptyState'
import FeedError from '@/components/ui/FeedError'
import IntentLink from '@/components/ui/IntentLink'
import { PostSkeleton } from '@/components/ui/PostSkeleton'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Shimmer from '@/components/ui/Shimmer'
import { ASSISTANT_NAME, ASSISTANT_PATH } from '@/config/hupi'
import { readFeedCache, saveFeedCache } from '@/db/feedCache'
import { useDebounced } from '@/hooks/launchpad/useDebounced'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useFeedScrollRestore } from '@/hooks/useFeedScrollRestore'
import { pushRecentSearch } from '@/hooks/useRecentSearches'
import { rememberCommunity } from '@/lib/communityDirectory'
import { matchPages } from '@/lib/searchPages'
import { firstMatch, textFromMatch } from '@/lib/searchText'
import { useHupiStore } from '@/stores/useHupiStore'
import PostResults from './PostResults'
import SearchStart from './SearchStart'
import useMarkedWords from './useMarkedWords'
import usePostSearch from './usePostSearch'
import styles from '../page.module.scss'

const PATH = '/search'
const CACHE_KEY = 'search'

const ALL = 'all'
const POSTS = 'posts'
const PEOPLE = 'people'
const COMMUNITIES = 'communities'
const TABS = [ALL, POSTS, PEOPLE, COMMUNITIES]

// The most each route answers with in one go
const LIMITS = { people: 20, communities: 50 }
// How many the All tab shows before handing off to their own tab
const PREVIEW_COUNT = 3
// Hup's own pages by the words' name. Two and the Hupi chip fill a phone's width.
const MAX_PAGES = 2
const SKELETON_COUNT = 4

// Posts answer first, and people can take half a second longer. Painting each as it lands would
// push the posts down just as they are being read, so a new search waits for both, up to this long.
const HOLD_MS = 700

const countFormat = new Intl.NumberFormat(undefined, { notation: 'compact' })
const numberFormat = new Intl.NumberFormat()
const listFormat = new Intl.ListFormat('en')

const counted = (count, one, many) => `${numberFormat.format(count)} ${count === 1 ? one : many}`

/** What an address asks this page for. */
const readAddress = (params) => ({
  query: (params.get('q') ?? '').trim(),
  tab: TABS.includes(params.get('tab')) ? params.get('tab') : ALL,
  sort: params.get('sort') === 'top' ? 'top' : 'latest',
})

const isSameView = (a, b) => a.query === b.query && a.tab === b.tab && a.sort === b.sort

// Typing is not navigation, so the address is replaced rather than added to: Back leaves the page
const writeAddress = ({ query, tab, sort }) => {
  const url = new URL(window.location.href)
  const wanted = { q: query, tab: query && tab !== ALL && tab, sort: query && sort === 'top' && sort }
  for (const [name, value] of Object.entries(wanted)) {
    if (value) url.searchParams.set(name, value)
    else url.searchParams.delete(name)
  }
  if (url.href !== window.location.href) window.history.replaceState(null, '', url)
}

// What an earlier visit left, when the address asks for the same thing, or for nothing at all
const restoreFor = (asked, viewer) => {
  const saved = readFeedCache(CACHE_KEY, viewer)
  return saved && (!asked.query || isSameView(asked, saved)) ? saved : null
}

/**
 * The /search page: everything a search finds, as it is typed. The popup shows the first few of
 * each kind; here people, communities and posts each have a tab, and the posts go on for as long
 * as there are any.
 *
 * The address always holds the search, its tab and its order, so a reload or a shared link opens
 * the same thing. Like the home feed, the page survives navigation: its posts and the reader's
 * place go into the in-memory feed cache on exit, and a return within the cache window repaints
 * them in place instead of searching again.
 */
export default function SearchPanel() {
  const searchParams = useSearchParams()
  const tabsId = useId()
  const { address } = useActiveWallet()
  const viewer = address ?? null
  const sitePages = useSearchPages(address)

  const [restored] = useState(() => restoreFor(readAddress(searchParams), viewer))
  const [initial] = useState(() => restored ?? readAddress(searchParams))
  const [text, setText] = useState(initial.query)
  // What is searched: the text, once typing pauses
  const [query, setQuery] = useState(initial.query)
  const [tab, setTab] = useState(initial.tab)
  const [sort, setSort] = useState(initial.sort)

  const typed = text.trim()
  const isSearching = typed.length >= MIN_SEARCH_LENGTH

  const lookup = { text: typed, settled: query, viewer }
  const people = useSearchLookup('people', { ...lookup, limit: LIMITS.people })
  const communities = useSearchLookup('communities', { ...lookup, limit: LIMITS.communities })
  const posts = usePostSearch({ ...lookup, sort, restored })
  const pages = matchPages(sitePages, typed, MAX_PAGES)

  const isPending = isSearching && (query !== typed || people.isLoading || communities.isLoading || posts.isLoading)
  const isIn = (result) => result.isKnown || result.hasFailed
  // The search whose posts have waited long enough. Kept by name: a plain yes would still stand when
  // the next search's posts come in, and wave them through ahead of its people.
  const heldFor = useDebounced(isSearching && isIn(posts) ? query : null, HOLD_MS)
  const hasHeld = Boolean(heldFor) && isSameWord(typed, heldFor)
  const isArriving = {
    [ALL]: !isIn(posts) || !(hasHeld || (isIn(people) && isIn(communities))),
    [POSTS]: !isIn(posts),
    [PEOPLE]: !isIn(people),
    [COMMUNITIES]: !isIn(communities),
  }[tab]

  const shown = { [ALL]: posts, [POSTS]: posts, [PEOPLE]: people, [COMMUNITIES]: communities }[tab]
  const containerRef = useRef(null)
  const { snapshot, containerStyle, cardStyle, clearReservations } = useFeedScrollRestore({
    containerRef,
    restore: restored,
    ready: shown.rows.length > 0,
  })

  useMarkedWords(containerRef, isSearching ? query : '')

  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [typed])

  // --- The address ---

  const viewRef = useRef(initial)

  useEffect(() => {
    const previous = viewRef.current
    viewRef.current = { query, tab, sort }
    // A post opened in place has the address bar for as long as it is open
    if (window.location.pathname !== PATH) return
    writeAddress(viewRef.current)

    if (previous.query === query && previous.tab === tab) return
    // Another list starts at its top; the field and the tabs stick, so they are in reach far down
    clearReservations()
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [query, tab, sort, clearReservations])

  // A search from the popup while already here arrives as a new address on this same mount. It is
  // read off the address bar, because this page's own changes reach searchParams a moment late.
  useEffect(() => {
    if (window.location.pathname !== PATH) return
    const asked = readAddress(new URLSearchParams(window.location.search))
    if (isSameView(asked, viewRef.current)) return

    setText(asked.query)
    setQuery(asked.query)
    setTab(asked.tab)
    setSort(asked.sort)
    if (asked.query.length >= MIN_SEARCH_LENGTH) pushRecentSearch(asked.query)
  }, [searchParams])

  // --- Recent searches ---

  // Every pause in typing runs a search; only one that is meant is remembered: sent, opened from a
  // link, or with something in its results pressed
  const remember = () => {
    if (isSearching) pushRecentSearch(typed)
  }

  useEffect(() => {
    if (initial.query.length >= MIN_SEARCH_LENGTH) pushRecentSearch(initial.query)
  }, [initial])

  // --- Coming back ---

  const leavingRef = useRef(null)
  useEffect(() => {
    leavingRef.current = posts.isAnswered
      ? { query, tab, sort, list: posts.rows, page: posts.page, hasMore: posts.hasMore, total: posts.total, address: viewer }
      : null
  })
  useEffect(() => {
    return () => {
      if (leavingRef.current) saveFeedCache(CACHE_KEY, { ...leavingRef.current, ...snapshot() })
    }
  }, [snapshot])

  // --- What shows ---

  const tabLabel = (name, count, isCapped = false) => (count ? `${name} ${countFormat.format(count)}${isCapped ? '+' : ''}` : name)
  const tabOptions = [
    { value: ALL, label: 'All' },
    { value: POSTS, label: tabLabel('Posts', posts.total) },
    { value: PEOPLE, label: tabLabel('People', people.rows.length, people.rows.length >= LIMITS.people) },
    { value: COMMUNITIES, label: tabLabel('Communities', communities.rows.length, communities.rows.length >= LIMITS.communities) },
  ].map((option) => ({ ...option, id: `${tabsId}-${option.value}` }))

  const found = [
    posts.total > 0 && counted(posts.total, 'post', 'posts'),
    people.rows.length > 0 && counted(people.rows.length, 'person', 'people'),
    communities.rows.length > 0 && counted(communities.rows.length, 'community', 'communities'),
  ].filter(Boolean)
  const summary = isSearching && !isPending && found.length > 0 ? `${listFormat.format(found)}, ${sort === 'top' ? 'top' : 'latest'} posts first` : ''

  const has = (kind) => tab === kind || (tab === ALL && { [POSTS]: posts, [PEOPLE]: people, [COMMUNITIES]: communities }[kind].rows.length > 0)
  const isEmpty = shown.rows.length === 0 && (tab !== ALL || found.length === 0)
  // With nothing found, asking Hupi is what is left to do, so it moves under the message
  const hasChips = isArriving || !isEmpty
  const nothing = { [ALL]: 'Nothing matches', [POSTS]: 'No posts match', [PEOPLE]: 'No people match', [COMMUNITIES]: 'No communities match' }[tab]

  const results = () => {
    if (isArriving) return <Arriving tab={tab} />
    if (shown.hasFailed && isEmpty) return <FeedError message="Search didn’t go through." onRetry={shown.retry} />
    if (isEmpty) {
      return (
        <EmptyState align="center" size="lg" icon={MagnifyingGlassIcon} className={styles.empty} action={<AskHupi question={typed} />}>
          {nothing} “{typed}”. Try fewer or different words.
        </EmptyState>
      )
    }
    return (
      <>
        {has(PEOPLE) && (
          <Section title="People" rows={people.rows} isPreview={tab === ALL} onAll={() => setTab(PEOPLE)}>
            {(person) => <PersonRow key={person.address} person={person} />}
          </Section>
        )}
        {has(COMMUNITIES) && (
          <Section title="Communities" rows={communities.rows} isPreview={tab === ALL} onAll={() => setTab(COMMUNITIES)}>
            {(community) => <CommunityRow key={describeCommunity(community).key} community={community} query={communities.query} />}
          </Section>
        )}
        {has(POSTS) && (
          <PostResults
            posts={posts}
            title={tab === ALL ? 'Posts' : counted(posts.total ?? posts.rows.length, 'post', 'posts')}
            sort={sort}
            onSort={setSort}
            cardStyle={cardStyle}
            isRestored={Boolean(restored)}
          />
        )}
        {tab === ALL && posts.hasFailed && <FeedError message="Posts didn’t load." onRetry={posts.retry} />}
      </>
    )
  }

  return (
    <div ref={containerRef} className={clsx('__container', styles.page__container)} data-width="small" style={containerStyle}>
      <div className={styles.toolbar}>
        <SearchBox
          value={text}
          onChange={setText}
          onSubmit={() => {
            setQuery(typed)
            remember()
          }}
          isPending={isPending}
          className={styles.search}
          placeholder="Search posts, people and communities"
          autoFocus={!initial.query}
        />
        {isSearching && <SegmentedControl as="tabs" label="Kinds of results" size="sm" options={tabOptions} value={tab} onChange={setTab} />}
      </div>

      {isSearching ? (
        <div role="tabpanel" aria-labelledby={`${tabsId}-${tab}`} className={styles.results} onClickCapture={remember}>
          {tab === ALL && (hasChips || pages.length > 0) && (
            <nav className={styles.shortcuts} aria-label="Shortcuts">
              {pages.map(({ id, label, path, icon: Icon }) => (
                <IntentLink key={id} href={path} className={styles.chip}>
                  <Icon size={18} aria-hidden="true" />
                  <span className={styles.chip__label}>{label}</span>
                </IntentLink>
              ))}
              {hasChips && <AskHupi question={typed} />}
            </nav>
          )}
          {results()}
        </div>
      ) : (
        <SearchStart
          onPick={(picked) => {
            setText(picked)
            setQuery(picked)
            pushRecentSearch(picked)
          }}
        />
      )}

      <p role="status" className={styles.status}>
        {summary}
      </p>
    </div>
  )
}

/** Hands the search to Hupi as a question; the conversation page sends it. */
function AskHupi({ question }) {
  const ask = useHupiStore((state) => state.ask)
  return (
    <IntentLink href={ASSISTANT_PATH} className={styles.chip} onClick={() => ask(question)}>
      <HupiFace size={20} />
      <span className={styles.chip__label}>
        Ask {ASSISTANT_NAME} “{question}”
      </span>
    </IntentLink>
  )
}

/** A list of people or communities: all of them in their own tab, the first few under All. */
function Section({ title, rows, isPreview, onAll, children }) {
  return (
    <section className={styles.section} aria-label={title}>
      {isPreview && (
        <header className={styles.section__header}>
          <h2 className={styles.section__title}>{title}</h2>
          {rows.length > PREVIEW_COUNT && (
            <button type="button" className={styles.section__action} onClick={onAll} aria-label={`See all ${title.toLowerCase()}`}>
              See all
            </button>
          )}
        </header>
      )}
      <ul className={styles.rows} data-marks="on">
        {(isPreview ? rows.slice(0, PREVIEW_COUNT) : rows).map(children)}
      </ul>
    </section>
  )
}

function PersonRow({ person }) {
  return (
    <li className={styles.row}>
      <Profile creator={person.address} fallback={personFallback(person)} variant="fullWithoutTime" linkBox className={styles.row__main} />
      {/* It may be what matched, and the byline does not show it */}
      {person.ensName && <span className={styles.row__meta}>{person.ensName}</span>}
    </li>
  )
}

/** The directory's line about a community, or the part of its longer description that was found. */
const aboutCommunity = ({ name, summary, description }, query) => {
  const isIn = (text) => Boolean(text && firstMatch(text, query))
  return !isIn(name) && !isIn(summary) && isIn(description) ? textFromMatch(description, query) : summary || description
}

function CommunityRow({ community, query }) {
  const { href, name, detail } = describeCommunity(community)
  const about = aboutCommunity(community, query)
  return (
    <li className={styles.row}>
      {/* The community page paints from this row while the server renders it */}
      <IntentLink href={href} className={styles.row__main} onClick={() => rememberCommunity(community)}>
        <CommunityLogo community={community} />
        <span className={styles.row__body}>
          <span className={styles.row__name}>{name}</span>
          <span className={styles.row__detail} data-marks="off">
            {detail}
          </span>
          {about && <span className={styles.row__about}>{about}</span>}
        </span>
      </IntentLink>
    </li>
  )
}

/** The shape of what is on its way, while a new search has nothing to show yet. */
function Arriving({ tab }) {
  if (tab === ALL || tab === POSTS) {
    return (
      <div aria-hidden="true">
        {Array.from({ length: SKELETON_COUNT }, (_, index) => (
          <PostSkeleton key={index} variant={index} divided={index < SKELETON_COUNT - 1} />
        ))}
      </div>
    )
  }
  return (
    <div className={styles.section} aria-hidden="true">
      {Array.from({ length: SKELETON_COUNT }, (_, index) => (
        <div key={index} className={clsx(styles.row, styles['row--skeleton'])}>
          <Shimmer className={styles.row__picture} />
          <Shimmer className={styles.row__bar} />
        </div>
      ))}
    </div>
  )
}
