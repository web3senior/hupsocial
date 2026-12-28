'use client'

/**
 * @file components/chat/DmList.jsx
 * @description The conversations of an unlocked wallet, and the one box above them that finds a
 * conversation, or somebody to start one with.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { useSWRConfig } from 'swr'
import { BookmarkSimpleIcon, ChatsCircleIcon, PushPinIcon, PushPinSlashIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import Avatar from '@/components/ui/Avatar'
import { profileDisplayName, readCachedProfile, useProfile } from '@/hooks/useProfile'
import useRecipientSuggestions from '@/hooks/useRecipientSuggestions'
import { isEvmAddress, sameAddress, shortAddress } from '@/lib/address'
import { chatClock, chatDay, isSameChatDay, parseChatTime } from '@/lib/chatTime'
import { lineSummary, openRow } from '@/lib/dm/dmLines'
import { isImeKey } from '@/lib/imeKey'
import ChatGate from './ChatGate'
import ChatSearchField from './ChatSearchField'
import useChatClock from './useChatClock'
import dock from './ChatDock.module.scss'
import styles from './DmList.module.scss'

// A single letter fits too many people to be worth asking the server about
const PEOPLE_MIN_CHARS = 2
const FACE_PX = 44
const SAVED_NAME = 'Saved Messages'

/**
 * @param {object} props
 * @param {React.Ref<HTMLDivElement>} props.ref The scrolling list; a row is found in it by `data-peer`.
 * @param {string} props.me
 * @param {object[]|null} props.rows Conversations in order, null while they load.
 * @param {Map<string, {text: string}>} props.drafts What was left unsent, by wallet.
 * @param {string|null} props.peer The conversation open beside the list.
 * @param {boolean} props.shown Whether the list is on screen, not behind an open conversation.
 * @param {React.ReactNode} [props.notice] One thing worth saying above the conversations.
 * @param {(address: string) => void} props.onOpen
 * @param {(address: string, on: boolean) => void} props.onTogglePin
 */
export default function DmList({ ref, me, rows, drafts, peer, shown, notice = null, onOpen, onTogglePin }) {
  const { cache } = useSWRConfig()
  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const [query, setQuery] = useState('')
  const typed = query.trim()
  const isSearching = typed.length > 0
  const isAddress = isEvmAddress(typed)
  const isEmpty = rows !== null && rows.length === 0

  // With nobody in the list yet, the people this wallet follows are offered without a search
  const { suggestions, isLoading: isFinding } = useRecipientSuggestions({
    query: typed,
    viewer: me,
    exclude: [me],
    enabled: shown && (isEmpty || typed.length >= PEOPLE_MIN_CHARS),
  })

  // --- What is on screen ---

  const needle = typed.toLocaleLowerCase()
  const namesOf = (row) => {
    if (sameAddress(row.address, me)) return [SAVED_NAME]
    const profile = readCachedProfile(cache, row.address)
    return [profile?.username, profile?.fullName, profile?.name, row.address]
  }
  const found = isSearching ? (rows ?? []).filter((row) => namesOf(row).some((name) => name?.toLocaleLowerCase().includes(needle))) : (rows ?? [])
  const requests = found.filter((row) => row.isRequest)
  const chats = found.filter((row) => !row.isRequest)

  const hasSaved = Boolean(rows?.some((row) => sameAddress(row.address, me)))
  const offersSaved = rows !== null && !hasSaved && (!isSearching || SAVED_NAME.toLocaleLowerCase().includes(needle) || sameAddress(typed, me))

  const asksPeople = isEmpty || typed.length >= PEOPLE_MIN_CHARS
  const people = asksPeople ? suggestions.filter((entry) => isEvmAddress(entry.address) && !rows?.some((row) => sameAddress(row.address, entry.address))) : []
  // An address is somebody to write to before the server has said who it is
  const direct = isAddress && !sameAddress(typed, me) && !found.length && !people.length ? { address: typed.toLowerCase() } : null
  const strangers = direct ? [direct] : people
  const isNothing = isSearching && !found.length && !strangers.length && !offersSaved

  const start = (address) => {
    setQuery('')
    onOpen(address.toLowerCase())
  }

  // --- Keys: the arrows walk the box and the rows under it ---

  const onKeyDown = (event) => {
    if (isImeKey(event)) return
    const onInput = event.target === inputRef.current
    if (event.key === 'Escape' && onInput && query) {
      event.preventDefault()
      setQuery('')
      return
    }
    const items = [...rootRef.current.querySelectorAll('[data-row]')]
    if (event.key === 'Enter' && onInput && isSearching) {
      event.preventDefault()
      items[0]?.click()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const at = items.indexOf(event.target)
    if (at < 0 && !onInput) return
    const next = event.key === 'ArrowDown' ? items[at + 1] : at === 0 ? inputRef.current : items[at - 1]
    if (!next) return
    event.preventDefault()
    next.focus()
  }

  // A list behind an open conversation is not laid out, and some browsers then forget where it was
  const scrolledRef = useRef(0)
  useLayoutEffect(() => {
    if (shown && rootRef.current) rootRef.current.scrollTop = scrolledRef.current
  }, [shown])
  const setRoot = (node) => {
    rootRef.current = node
    if (typeof ref === 'function') ref(node)
    else if (ref) ref.current = node
  }

  return (
    <div className={styles.list} onKeyDown={onKeyDown}>
      <ChatSearchField ref={inputRef} value={query} onChange={setQuery} label="Search or message someone" className={styles.list__search} />

      <div
        ref={setRoot}
        className={styles.list__scroll}
        onScroll={(event) => {
          if (shown) scrolledRef.current = event.currentTarget.scrollTop
        }}
      >
        {rows === null ? (
          <DmListSkeleton />
        ) : (
          <>
            {!isSearching && notice}

            {requests.length > 0 && (
              <Group title="Requests">
                {requests.map((row) => (
                  <DmRow key={row.address} row={row} me={me} isCurrent={sameAddress(row.address, peer)} onOpen={start} />
                ))}
              </Group>
            )}

            {(chats.length > 0 || offersSaved) && (
              <Group title={requests.length > 0 || strangers.length > 0 ? 'Conversations' : null}>
                {chats.map((row) => (
                  <DmRow
                    key={row.address}
                    row={row}
                    me={me}
                    draft={drafts.get(row.address)}
                    isCurrent={sameAddress(row.address, peer)}
                    onOpen={start}
                    onTogglePin={onTogglePin}
                  />
                ))}
                {offersSaved && (
                  <li className={styles.row}>
                    <button
                      type="button"
                      className={styles.item}
                      data-row=""
                      data-peer={me}
                      aria-current={sameAddress(peer, me) ? 'true' : undefined}
                      onClick={() => start(me)}
                    >
                      <SavedFace />
                      <span className={styles.item__name}>{SAVED_NAME}</span>
                      <span className={styles.item__preview}>Notes and files only you can read</span>
                    </button>
                  </li>
                )}
              </Group>
            )}

            {isEmpty && !isSearching && (
              <ChatGate icon={ChatsCircleIcon} title="No conversations yet">
                Search for someone above, or press Message on their profile.
              </ChatGate>
            )}

            {strangers.length > 0 && (
              <Group title={isSearching ? 'People' : 'Suggestions'}>
                {strangers.map((entry) => (
                  <PersonRow key={entry.address} entry={entry} onOpen={start} />
                ))}
              </Group>
            )}

            {isNothing &&
              (isFinding && asksPeople ? (
                <p className={styles.list__notice}>
                  <Spinner size={16} color="currentColor" /> Searching…
                </p>
              ) : (
                <p className={styles.list__notice} role="status">
                  Nobody found for “{typed}”. Try their full name, or paste an address.
                </p>
              ))}
          </>
        )}
      </div>
    </div>
  )
}

function Group({ title, children }) {
  return (
    <section className={styles.group} aria-label={title ?? undefined}>
      {title && <h3 className={styles.group__title}>{title}</h3>}
      <ul className={styles.group__rows}>{children}</ul>
    </section>
  )
}

/**
 * Rows of the list's own shape, while the conversations are fetched and opened. `withSearch` keeps
 * the box's place above them as well, while the list itself is still to come.
 */
export function DmListSkeleton({ withSearch = false }) {
  return (
    <div className={styles.skeleton} role="status" aria-label="Loading conversations">
      {withSearch && <div className={styles.skeleton__search} />}
      <div className={clsx(withSearch && styles.skeleton__rows)}>
        {['58%', '74%', '46%', '66%'].map((width) => (
          <div key={width} className={styles.skeleton__row}>
            <span className={styles.skeleton__face} />
            <span className={styles.skeleton__name} />
            <span className={styles.skeleton__preview} style={{ width }} />
          </div>
        ))}
      </div>
    </div>
  )
}

// Saved Messages has no face of its own
export function SavedFace() {
  return (
    <span className={clsx(styles.item__face, styles['item__face--saved'])} aria-hidden="true">
      <BookmarkSimpleIcon size={20} weight="fill" />
    </span>
  )
}

// --- One conversation ---

const previews = new Map()

/** Lets go of every newest line opened for the list, when messages are locked. */
export const forgetPreviews = () => previews.clear()

/** The newest line of a conversation as a short string, opened once per envelope. */
function usePreview(row, me) {
  const last = row.last
  const [opened, setOpened] = useState(() => (last ? previews.get(last.digest) ?? null : null))
  useEffect(() => {
    if (!last || previews.has(last.digest)) return undefined
    let cancelled = false
    openRow(last, row.rooms, { me, peer: row.address }).then((line) => {
      const preview = line ? { text: lineSummary(line), mine: sameAddress(line.sender, me) && !sameAddress(row.address, me) } : { text: '', mine: false }
      if (cancelled) return
      if (previews.size > 500) previews.clear()
      previews.set(last.digest, preview)
      setOpened(preview)
    })
    return () => {
      cancelled = true
    }
  }, [last, row.rooms, row.address, me])
  return last ? previews.get(last.digest) ?? opened : null
}

function RowTime({ at }) {
  const now = useChatClock()
  const time = parseChatTime(at)
  if (!Number.isFinite(time)) return null
  return (
    <time className={styles.item__time} dir="auto" dateTime={new Date(time).toISOString()}>
      {isSameChatDay(time, now) ? chatClock(time) : chatDay(time, now)}
    </time>
  )
}

function DmRow({ row, me, draft = null, isCurrent, onOpen, onTogglePin = null }) {
  const isSaved = sameAddress(row.address, me)
  const { profile } = useProfile(isSaved ? null : row.address)
  const preview = usePreview(row, me)
  const name = isSaved ? SAVED_NAME : profile ? profileDisplayName(profile, row.address) : shortAddress(row.address)
  // The one open beside the list holds its draft in its own box
  const unsent = isCurrent ? null : draft?.text.trim()

  return (
    <li className={clsx(styles.row, onTogglePin && styles['row--pinnable'])}>
      <button
        type="button"
        className={styles.item}
        data-row=""
        data-peer={row.address}
        aria-current={isCurrent ? 'true' : undefined}
        onClick={() => onOpen(row.address)}
      >
        {isSaved ? <SavedFace /> : <Avatar src={profile?.profileImage} size={FACE_PX} alt="" className={styles.item__face} />}
        <span className={styles.item__name} dir="auto">
          {name}
        </span>
        <span className={styles.item__when}>
          {row.pinned && (
            <>
              <PushPinIcon size={12} weight="fill" aria-hidden="true" />
              <span className={styles.item__spoken}>Pinned, </span>
            </>
          )}
          {row.last && <RowTime at={row.last.createdAt} />}
        </span>
        {/* It reads the way the message does. What stands in front of it has no say in that, hence <bdi> */}
        <span className={clsx(styles.item__preview, row.unread > 0 && styles['item__preview--unread'])} dir="auto">
          {unsent ? (
            <>
              <bdi className={styles.item__draft}>Draft:</bdi> {unsent}
            </>
          ) : preview ? (
            <>
              {preview.mine && <bdi>You:</bdi>} {preview.text || 'Message'}
            </>
          ) : row.last ? (
            // Being opened, which takes a moment: the line keeps its height
            ' '
          ) : (
            'No messages yet'
          )}
        </span>
        {row.unread > 0 && (
          <span className={clsx(dock.badge, styles.item__badge)}>
            {row.unread > 98 ? '99+' : row.unread}
            <span className={styles.item__spoken}> unread</span>
          </span>
        )}
      </button>
      {/* Beside the row, not inside it: a button cannot hold another. It takes the time's place under a
          pointer and on keyboard focus; on touch, pinning is in the conversation's own menu */}
      {onTogglePin && (
        <button
          type="button"
          className={styles.row__pin}
          onClick={() => onTogglePin(row.address, !row.pinned)}
          aria-label={row.pinned ? `Unpin ${name}` : `Pin ${name} to the top`}
          title={row.pinned ? 'Unpin' : 'Pin to top'}
        >
          {row.pinned ? <PushPinSlashIcon size={16} aria-hidden="true" /> : <PushPinIcon size={16} aria-hidden="true" />}
        </button>
      )}
    </li>
  )
}

// --- Somebody to write to ---

function PersonRow({ entry, onOpen }) {
  const name = entry.username || entry.name || entry.ensName || shortAddress(entry.address)
  // The address stays in sight: two accounts can carry one name
  const facts = [entry.source === 'following' && 'You follow', entry.username && entry.name !== entry.username && entry.name, shortAddress(entry.address)].filter(Boolean)
  return (
    <li className={styles.row}>
      <button type="button" className={styles.item} data-row="" onClick={() => onOpen(entry.address)}>
        <Avatar src={entry.avatar} address={entry.address} size={FACE_PX} alt="" className={styles.item__face} />
        <span className={styles.item__name}>{name}</span>
        <span className={styles.item__preview}>{facts.join(' · ')}</span>
      </button>
    </li>
  )
}
