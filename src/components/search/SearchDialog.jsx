'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { ArrowElbowDownLeftIcon, ClockCounterClockwiseIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { ContentSpinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import { MAX_SEARCH_LENGTH, MIN_SEARCH_LENGTH } from '@/components/SearchBox'
import HupiFace from '@/components/hupi/HupiFace'
import Avatar from '@/components/ui/Avatar'
import IntentLink from '@/components/ui/IntentLink'
import NativeDialog from '@/components/ui/NativeDialog'
import { ASSISTANT_NAME, ASSISTANT_PATH } from '@/config/hupi'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import useRecentSearches, { clearRecentSearches, pushRecentSearch } from '@/hooks/useRecentSearches'
import useVisualViewport from '@/hooks/useVisualViewport'
import { shortAddress } from '@/lib/address'
import { excerptFrom } from '@/lib/article'
import { rememberCommunity } from '@/lib/communityDirectory'
import { getEmbedBodyText } from '@/lib/postEmbed'
import { setSearchHandler } from '@/lib/searchDialog'
import { matchPages } from '@/lib/searchPages'
import { firstMatch, textFromMatch } from '@/lib/searchText'
import { useHupiStore } from '@/stores/useHupiStore'
import { openPost } from '@/stores/usePostOverlayStore'
import CommunityLogo, { describeCommunity } from './CommunityLogo'
import { personFallback, profileHref } from './person'
import useSearchPages from './useSearchPages'
import useSearchResults from './useSearchResults'
import styles from './SearchDialog.module.scss'

const MAX_RECENT = 5
const MAX_SUGGESTED_PAGES = 5
const PICTURE_SIZE = 32
// How much of a post is looked through for the words to show, and how much of it a row can hold
const POST_TEXT_LENGTH = 4000
const SNIPPET_LENGTH = 160

const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

const postedOn = (value) => {
  const date = new Date(value)
  return (date.getFullYear() === new Date().getFullYear() ? dayFormat : dateFormat).format(date)
}

/** What a post says, opening with the title of the article or drop it carries, if that adds one. */
const postText = (post) => {
  const body = excerptFrom(getEmbedBodyText(post), POST_TEXT_LENGTH)
  const title = post.content?.article?.title || post.content?.nftDrop?.name
  return title && !body.includes(title) ? [title, body].filter(Boolean).join(' · ') : body
}

/** A post's words from just before the first match, which is marked. */
function Snippet({ text, query }) {
  const shown = textFromMatch(text, query).slice(0, SNIPPET_LENGTH)
  const match = firstMatch(shown, query)
  // The database also matches across accents, so a hit can have no exact words to mark
  if (!match) return shown

  return (
    <>
      {shown.slice(0, match.index)}
      <mark className={styles.option__mark}>{match[0]}</mark>
      {shown.slice(match.index + match[0].length)}
    </>
  )
}

/** One row of the list. A real link wherever it leads to a page, so it opens in a new tab too. */
function Option({ row, id, isActive, onActivate, onChoose }) {
  const props = {
    id,
    role: 'option',
    'aria-selected': isActive,
    className: clsx(styles.option, isActive && styles['option--active']),
    // Keeps the cursor, and a phone's keyboard, in the field
    onMouseDown: (event) => event.preventDefault(),
    // Only a mouse that really moved: rows arriving under a resting pointer, or a finger
    // scrolling the list, must not change what Enter does
    onPointerMove: (event) => {
      if (!isActive && event.pointerType === 'mouse' && (event.movementX || event.movementY)) onActivate(row.key)
    },
    // On the way down, so the link inside a person's row cannot act first
    onClickCapture: (event) => {
      if (row.href && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
      event.preventDefault()
      event.stopPropagation()
      onChoose(row)
    },
  }

  const end = (
    <>
      {row.meta && <span className={styles.option__meta}>{row.meta}</span>}
      <ArrowElbowDownLeftIcon size={16} className={styles.option__enter} aria-hidden="true" />
    </>
  )

  // The shared byline is already one link, so its row only wraps it
  if (row.person) {
    return (
      <div {...props}>
        <Profile creator={row.person.address} fallback={row.fallback} variant="fullWithoutTime" linkBox />
        {end}
      </div>
    )
  }

  const content = (
    <>
      <span className={styles.option__lead}>{row.lead}</span>
      <span className={styles.option__body}>
        <span className={clsx(styles.option__title, row.isResult && styles['option__title--name'])}>{row.title}</span>
        {row.detail && <span className={styles.option__detail}>{row.detail}</span>}
      </span>
      {end}
    </>
  )

  return row.href ? (
    <IntentLink href={row.href} tabIndex={-1} {...props}>
      {content}
    </IntentLink>
  ) : (
    <button type="button" tabIndex={-1} {...props}>
      {content}
    </button>
  )
}

/** The field and its list. Mounted anew for every visit, so nothing carries over from the last one. */
function SearchBody({ inputRef, isOpen, onClose, onLeave }) {
  const router = useRouter()
  const listId = useId()
  const { address } = useActiveWallet()
  const recent = useRecentSearches()
  const pages = useSearchPages(address)
  const askHupi = useHupiStore((state) => state.ask)

  const [query, setQuery] = useState('')
  // Kept by key, so results arriving above the chosen row do not move the choice
  const [activeKey, setActiveKey] = useState(null)

  const text = query.trim()
  const isSearching = text.length >= MIN_SEARCH_LENGTH
  const { people, communities, posts, isPending } = useSearchResults(text, address)
  const resultCount = people.rows.length + communities.rows.length + posts.rows.length

  const pageRow = ({ id, label, path, icon: Icon }) => ({
    key: `page:${id}`,
    href: path,
    lead: <Icon size={20} aria-hidden="true" />,
    title: label,
  })

  const personRow = (person) => ({
    key: `person:${person.address}`,
    href: profileHref(person),
    person,
    fallback: personFallback(person),
    // It may be what matched, and the byline does not show it
    meta: person.ensName,
    isResult: true,
  })

  const communityRow = (community) => {
    const { key, href, name, detail } = describeCommunity(community)
    return {
      key: `community:${key}`,
      href,
      lead: <CommunityLogo community={community} />,
      title: name,
      detail,
      isResult: true,
      go: () => {
        // The community page paints from this row while the server renders it
        rememberCommunity(community)
        router.push(href)
      },
    }
  }

  const postRow = (post) => {
    const body = postText(post)
    return {
      key: `post:${post.network_id}:${post.id}`,
      href: `/networks/${post.network_id}/${post.id}`,
      lead: <Avatar className={styles.option__picture} src={post.profile_image} address={post.wallet_address} size={PICTURE_SIZE} />,
      title: post.display_name || shortAddress(post.wallet_address),
      detail: body ? <Snippet text={body} query={posts.query} /> : 'View post',
      meta: postedOn(post.created_at),
      isResult: true,
      go: () => openPost(post, router),
    }
  }

  const idleGroups = () => [
    {
      id: 'recent',
      label: 'Recent',
      rows: recent.slice(0, MAX_RECENT).map((item) => ({
        key: `recent:${item}`,
        query: item,
        lead: <ClockCounterClockwiseIcon size={20} aria-hidden="true" />,
        title: item,
      })),
    },
    {
      id: 'pages',
      label: 'Go to',
      rows: pages
        .filter(({ id }) => id !== 'foryou')
        .slice(0, MAX_SUGGESTED_PAGES)
        .map(pageRow),
    },
  ]

  const resultGroups = () => {
    const matches = matchPages(pages, text)
    const pageGroup = { id: 'pages', label: 'Go to', rows: matches.map(pageRow) }
    const searchGroup = {
      id: 'search',
      rows: [
        {
          key: 'search',
          href: `/search?q=${encodeURIComponent(text)}`,
          lead: <MagnifyingGlassIcon size={20} aria-hidden="true" />,
          title: <>Search for “{text}”</>,
          meta: resultCount > 0 && 'See all results',
        },
      ],
    }
    const hupiGroup = {
      id: 'hupi',
      rows: [
        {
          key: 'hupi',
          href: ASSISTANT_PATH,
          lead: <HupiFace size={26} />,
          title: (
            <>
              Ask {ASSISTANT_NAME} “{text}”
            </>
          ),
          go: () => {
            askHupi(text)
            router.push(ASSISTANT_PATH)
          },
        },
      ],
    }

    return [
      // The top row is what Enter does: a page called by its name, otherwise the full search
      ...(matches[0]?.isExact ? [pageGroup, searchGroup] : [searchGroup, pageGroup]),
      { id: 'people', label: 'People', rows: people.rows.map(personRow) },
      { id: 'communities', label: 'Communities', rows: communities.rows.map(communityRow) },
      { id: 'posts', label: 'Posts', rows: posts.rows.map(postRow) },
      hupiGroup,
    ]
  }

  const groups = (isSearching ? resultGroups() : idleGroups()).filter(({ rows }) => rows.length > 0)
  const rows = groups.flatMap((group) => group.rows)
  // Suggestions wait to be chosen, so Enter does nothing before there is something to search for
  const active = rows.find((row) => row.key === activeKey) ?? (isSearching ? rows[0] : undefined)
  const optionId = (row) => `${listId}-${rows.indexOf(row)}`

  const showsRecent = groups[0]?.id === 'recent'

  const changeQuery = (next) => {
    setQuery(next)
    setActiveKey(null)
  }

  const choose = (row) => {
    // A recent search fills the field, and its results load right here
    if (row.query) {
      changeQuery(row.query)
      return
    }
    if (row.isResult) pushRecentSearch(text)
    onLeave(row.go ?? (() => router.push(row.href)))
  }

  const handleKeyDown = (event) => {
    // While an IME is composing, the arrows walk its own suggestions
    if (event.nativeEvent.isComposing || rows.length === 0) return
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()

    // Both ends wrap; with nothing chosen yet, down starts at the top and up at the bottom
    const at = rows.indexOf(active)
    const next = event.key === 'ArrowDown' ? rows[(at + 1) % rows.length] : rows.at(at < 0 ? -1 : at - 1)
    setActiveKey(next.key)
    if (next.href) router.prefetch(next.href)
    document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <>
      {/* Enter arrives as a submit rather than a keydown: browsers hold that back while an IME is composing */}
      <form
        role="search"
        className={styles.search__bar}
        onSubmit={(event) => {
          event.preventDefault()
          if (active) choose(active)
        }}
      >
        <span className={styles.search__glyph}>
          {isPending ? <ContentSpinner size={20} /> : <MagnifyingGlassIcon size={20} aria-hidden="true" />}
        </span>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className={styles.search__input}
          value={query}
          maxLength={MAX_SEARCH_LENGTH}
          placeholder="Search Hup"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Search people, posts, communities and pages"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-activedescendant={isOpen && active ? optionId(active) : undefined}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button type="button" className={styles.search__close} onClick={onClose} aria-label="Close search">
          <kbd className={styles.search__esc}>Esc</kbd>
          <XIcon size={20} className={styles.search__x} aria-hidden="true" />
        </button>
      </form>

      {isOpen && (
        <div className={styles.search__results}>
          {/* Beside the Recent heading, but outside the list, which may only hold options */}
          {showsRecent && (
            <button
              type="button"
              className={styles.search__clear}
              onClick={() => {
                clearRecentSearches()
                inputRef.current?.focus()
              }}
            >
              Clear
            </button>
          )}

          <div role="listbox" id={listId} aria-label={isSearching ? 'Results' : 'Suggestions'}>
            {groups.map((group) => (
              <div key={group.id} role={group.label ? 'group' : 'presentation'} aria-label={group.label}>
                {group.label && (
                  <p className={styles.search__heading} aria-hidden="true">
                    {group.label}
                  </p>
                )}
                {group.rows.map((row) => (
                  <Option key={row.key} row={row} id={optionId(row)} isActive={row === active} onActivate={setActiveKey} onChoose={choose} />
                ))}
              </div>
            ))}
          </div>

          {isSearching && !isPending && posts.hasFailed && (
            <p className={styles.search__note}>Posts didn’t load. Open the full search to try again.</p>
          )}
          {isSearching && !isPending && !posts.hasFailed && resultCount === 0 && (
            <p className={styles.search__note}>No people, posts or communities match “{text}”.</p>
          )}
        </div>
      )}

      <p role="status" className={styles.search__status}>
        {isOpen && isSearching && !isPending ? `${resultCount} ${resultCount === 1 ? 'result' : 'results'}` : ''}
      </p>
    </>
  )
}

/**
 * The search popup: a panel near the top on a wide screen, the whole screen on a phone. It finds
 * people, communities, posts and Hup's own pages as you type, over whatever page is open; the full
 * list stays on /search. Mounted once in the shell and opened through lib/searchDialog.js.
 */
export default function SearchDialog() {
  const dialogRef = useRef(null)
  const inputRef = useRef(null)
  const [isOpen, setIsOpen] = useState(false)
  const [visit, setVisit] = useState(0)

  // Keeps the phone's full-screen popup inside what the keyboard leaves visible
  useVisualViewport(isOpen)

  const close = () => dialogRef.current?.close()

  useEffect(
    () =>
      setSearchHandler(() => {
        if (dialogRef.current?.isOpen()) {
          dialogRef.current.close()
          return
        }
        dialogRef.current?.open()
        setIsOpen(true)
        inputRef.current?.focus()
      }),
    [],
  )

  // The open popup holds a history step (NativeDialog's onHistoryBack), which comes off a moment
  // after it closes. Navigating before that would leave the step behind, and Back from the result
  // would have to be pressed twice.
  const leave = (navigate) => {
    if (window.history.state?.hupDialog) window.addEventListener('popstate', () => navigate(), { once: true })
    else navigate()
    close()
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.search}
      aria-label="Search"
      data-search-dialog=""
      lightDismiss
      onHistoryBack={close}
      onExited={() => {
        setIsOpen(false)
        setVisit((count) => count + 1)
      }}
    >
      <SearchBody key={visit} inputRef={inputRef} isOpen={isOpen} onClose={close} onLeave={leave} />
    </NativeDialog>
  )
}
