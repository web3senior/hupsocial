'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import IntentLink from '@/components/ui/IntentLink'
import { useChainId, useConnection, useSignMessage } from 'wagmi'
import { ArrowDownIcon, ArrowLeftIcon, BookmarkSimpleIcon, ChatCircleIcon, LockKeyIcon, PushPinIcon } from '@phosphor-icons/react'
import Avatar from '@/components/ui/Avatar'
import EmptyState from '@/components/ui/EmptyState'
import { Spinner } from '@/components/Loading'
import ChatSkeleton from './ChatSkeleton'
import { toast } from '@/components/NextToast'
import { showMessageToast } from '@/components/NotificationToast'
import { useProfile } from '@/hooks/useProfile'
import { isEvmAddress, sameAddress, shortAddress } from '@/lib/address'
import { BODY_MAX_CHARS } from '@/lib/chatRows'
import { toRelativeTime } from '@/lib/dateHelper'
import { searchRecipients } from '@/lib/recipientSearch'
import { EMAIL_CONNECTOR_ID, openEmailLogin, restoreEmbeddedAccount } from '@/lib/embeddedWallet/connector'
import { describeWalletError, isUnauthorizedAccount } from '@/lib/walletErrors'
import {
  announceDmRequest,
  deleteDmMessage,
  editDmMessage,
  fetchDmHeads,
  fetchDmPage,
  fetchDmRequests,
  sendDmMessage,
  syncDm,
  uploadDmMedia,
} from '@/lib/dm/dmApi'
import { EMPTY_BOOK, MAX_PINNED, loadBook, roomsFor, updateBook, withContact, withPinned, withoutContact } from '@/lib/dm/dmBook'
import { dropReplays, openRequest, sealBytes, sealPayload, sealRequest } from '@/lib/dm/dmEnvelope'
import { confirmPublished, getOpenDmKey, lookupDmKey, lookupDmKeys, restoreDmKey, unlockDmKey } from '@/lib/dm/dmIdentity'
import { buildPayload, buildReactionPayload, foldReactions, lineSummary, openDmMedia, openRow, openRows, rememberDmMedia, saveDmFile, toLine, toReactionLine } from '@/lib/dm/dmLines'
import { DM_ATTACHMENT_MAX_BYTES } from '@/lib/dm/dmSignature'
import { incomingDmSenders } from '@/lib/dm/dmNotifications'
import { useChatDockStore } from '@/stores/useChatDockStore'
import { useDmStore } from '@/stores/useDmStore'
import { playCue } from '@/lib/uiSounds'
import ImageViewer from './ImageViewer'
import dock from './ChatDock.module.scss'
import styles from './DmPanel.module.scss'

// Only visible tabs check the inbox. The open thread has its own faster poll.
const HEADS_EVERY_MS = 15_000
const THREAD_POLL_MS = 5_000
// One read of the requests filed for this wallet, which comes back empty when nothing is new
const REQUESTS_EVERY_MS = 20_000
const EDGE_PX = 120
const SEARCH_DEBOUNCE_MS = 300
const NO_READS = Object.freeze({})
const megabytes = (bytes) => Math.floor(bytes / (1024 * 1024))

const subscribeVisibility = (onChange) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}
const usePageVisible = () =>
  useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === 'visible',
    () => true
  )

const isCancelled = (error) => error?.code === 4001 || error?.name === 'UserRejectedRequestError' || /rejected|denied|cancel/i.test(error?.shortMessage || '')

/**
 * Private messages, as the other side of the chat card. Tunnel's model on Hup: every message is
 * sealed in the browser, and the server keeps only the sealed bytes, under a conversation id and a
 * per-conversation key that name no wallet. Attachments are sealed the same way and kept in Hup's
 * own object storage.
 *
 * `parts` are the public room's own run, composer and helpers (ChatDock.jsx), so a private line
 * is drawn by the same code as a public one.
 */
export default function DmPanel({ active, me, parts, onConnect }) {
  const { signMessageAsync } = useSignMessage()
  const chainId = useChainId()
  const { connector } = useConnection()
  const isEmailWallet = connector?.id === EMAIL_CONNECTOR_ID
  const peer = useChatDockStore((state) => state.dmPeer)
  const setPeer = useChatDockStore((state) => state.setDmPeer)
  const setDmUnread = useChatDockStore((state) => state.setDmUnread)
  const reads = useDmStore((state) => (me ? state.read[me] : null)) ?? NO_READS
  const pageVisible = usePageVisible()

  // --- The messages key ---

  const [dmKey, setDmKey] = useState(() => getOpenDmKey(me))
  // A new tab reopens messages from this device's copy of an earlier unlock, without the passphrase
  useEffect(() => {
    if (!me || dmKey) return undefined
    let cancelled = false
    restoreDmKey(me).then((key) => {
      if (!cancelled && key) setDmKey(key)
    })
    return () => {
      cancelled = true
    }
  }, [me, dmKey])
  // A key kept from an earlier unlock is used only while the directory still holds it; otherwise
  // the gate comes back, and opening messages publishes it again with one signature
  useEffect(() => {
    if (!me || !dmKey) return undefined
    let cancelled = false
    confirmPublished(me, dmKey).then((published) => {
      if (!cancelled && !published) setDmKey(null)
    })
    return () => {
      cancelled = true
    }
  }, [me, dmKey])
  // The tab bar's lock reads this, so the card says messages are locked from either side
  const setDmKeyState = useChatDockStore((state) => state.setDmKeyState)
  useEffect(() => {
    if (me) setDmKeyState({ wallet: me, open: Boolean(dmKey) })
  }, [me, dmKey, setDmKeyState])
  const [isUnlocking, setIsUnlocking] = useState(false)
  const unlock = async () => {
    if (!me || isUnlocking) return
    setIsUnlocking(true)
    try {
      // The email wallet holds its key only while its session lasts: an expired one refuses to
      // sign (4100) until it is restored, silently when this browser still has its share
      if (isEmailWallet) await restoreEmbeddedAccount().catch(() => {})
      setDmKey(await unlockDmKey({ address: me, signMessageAsync, chainId }))
    } catch (error) {
      if (isEmailWallet && isUnauthorizedAccount(error)) {
        toast('Your email wallet signed out on this browser. Sign in again, then open messages.', 'error')
        try {
          openEmailLogin()
        } catch {
          // No sign-in surface mounted: the toast says what to do
        }
      } else if (!isCancelled(error)) toast(describeWalletError(error, { fallback: 'Could not open your messages. Try again.' }), 'error')
    } finally {
      setIsUnlocking(false)
    }
  }

  // --- The contacts list ---

  const [stored, setStored] = useState(null)
  const [bookFailed, setBookFailed] = useState(null)
  const storedRef = useRef(null)
  const savingRef = useRef(Promise.resolve())
  useEffect(() => {
    if (!dmKey) return undefined
    let cancelled = false
    loadBook(dmKey)
      .then((loaded) => {
        if (cancelled) return
        storedRef.current = loaded
        setStored(loaded)
      })
      .catch((error) => {
        if (!cancelled) setBookFailed(error?.message || 'Your contacts could not be loaded')
      })
    return () => {
      cancelled = true
    }
  }, [dmKey])

  // One save at a time, each on top of the last, so two quick changes never overwrite each other
  const changeBook = useCallback(
    (change) => {
      const run = savingRef.current.then(async () => {
        const next = await updateBook(dmKey, change, storedRef.current ?? { book: EMPTY_BOOK, version: 0 })
        storedRef.current = next
        setStored(next)
        return next
      })
      savingRef.current = run.catch(() => {})
      return run
    },
    [dmKey]
  )

  const book = stored?.book ?? EMPTY_BOOK

  // --- Requests: people who wrote first ---

  const [candidates, setCandidates] = useState([])
  const requestCursor = useRef(null)
  useEffect(() => {
    if (!dmKey || !stored || !pageVisible) return undefined
    let cancelled = false
    let scanning = false
    const scan = async () => {
      if (scanning) return
      scanning = true
      try {
        const after = requestCursor.current
        const { requests } = await fetchDmRequests(me, after ?? 0)
        if (cancelled) return
        const claimed = new Set()
        for (const request of requests) {
          const sender = await openRequest(dmKey, request.payload)
          if (sender && !sameAddress(sender, me)) claimed.add(sender)
        }
        const known = new Set([...storedRef.current.book.contacts.map((contact) => contact.address), ...storedRef.current.book.ignored])
        const fresh = [...claimed].filter((address) => !known.has(address))
        const keys = fresh.length ? await lookupDmKeys(fresh) : new Map()
        if (cancelled) return
        requestCursor.current = requests.at(-1)?.id ?? after ?? 0
        if (keys.size) {
          setCandidates((current) => {
            const byAddress = new Map(current.map((entry) => [entry.address, entry]))
            for (const [address, key] of keys) {
              byAddress.set(address, { address, keys: [key], newRequest: after !== null && !byAddress.has(address) })
            }
            return [...byAddress.values()]
          })
        }
      } catch {
        /* The next scan tries again */
      } finally {
        scanning = false
      }
    }
    scan()
    const timer = setInterval(scan, REQUESTS_EVERY_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [dmKey, stored, pageVisible, me])

  // --- Each conversation's newest line and unread count ---

  const [heads, setHeads] = useState(() => new Map())
  const conversations = useMemo(() => {
    if (!dmKey) return []
    const known = new Set(book.contacts.map((contact) => contact.address))
    return [
      ...book.contacts.map((contact) => ({ ...contact, isRequest: false })),
      ...candidates.filter((candidate) => !known.has(candidate.address)).map((candidate) => ({ ...candidate, isRequest: true })),
    ].map((entry) => ({ ...entry, rooms: roomsFor(dmKey, me, entry) }))
  }, [dmKey, me, book, candidates])

  const readsRef = useRef(reads)
  useEffect(() => {
    readsRef.current = reads
  }, [reads])
  const headsRef = useRef(new Map())
  const activePeer = active ? peer : null
  useEffect(() => {
    if (!conversations.length || !pageVisible) return undefined
    let cancelled = false
    let checking = false
    let card
    const tick = async () => {
      if (checking) return
      checking = true
      try {
        const asked = conversations.flatMap((entry) =>
          entry.rooms.map((room) => ({ topic: room.topic, after: readsRef.current[room.topic] ?? 0, not: room.sender.address }))
        )
        if (!asked.length) return
        const answered = await fetchDmHeads(asked)
        if (cancelled) return
        const next = new Map(answered.map((head) => [head.topic, head]))
        const senders = await incomingDmSenders({ conversations, before: headsRef.current, heads: next, reads: readsRef.current, me, activePeer })
        if (cancelled) return
        headsRef.current = next
        setHeads(next)
        if (!senders.length) return
        playCue('receive')
        card = showMessageToast({
          address: senders[0],
          others: senders.length - 1,
          onAction: () => useChatDockStore.getState().openDm(senders.length === 1 ? senders[0] : null),
        })
      } catch {
        /* The next tick tries again */
      } finally {
        checking = false
      }
    }
    tick()
    const timer = setInterval(tick, HEADS_EVERY_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
      card?.dismiss()
    }
  }, [conversations, pageVisible, activePeer, me])

  const listed = useMemo(() => {
    const rows = conversations.map((entry) => {
      let last = null
      let unread = 0
      for (const room of entry.rooms) {
        const head = heads.get(room.topic)
        if (!head) continue
        if (head.last && (!last || head.last.id > last.id)) last = head.last
        // A cursor moved on this device since the count was taken means the lines were read here
        if ((reads[room.topic] ?? 0) < (head.last?.id ?? 0)) unread += head.unread
      }
      return { ...entry, last, unread }
    })
    // Pinned conversations lead, newest pin first; the rest follow their newest line
    const pinRank = (row) => {
      const index = row.isRequest ? -1 : book.pinned.indexOf(row.address)
      return index === -1 ? Infinity : index
    }
    // A request is only real once its room holds something: the sender is proven by the room, not the claim
    return rows
      .filter((row) => !row.isRequest || row.last)
      .map((row) => ({ ...row, pinned: pinRank(row) !== Infinity }))
      .sort((a, b) => pinRank(a) - pinRank(b) || (b.last?.id ?? 0) - (a.last?.id ?? 0) || (b.addedAt ?? 0) - (a.addedAt ?? 0))
  }, [conversations, heads, reads, book.pinned])

  const togglePin = useCallback(
    (address, on) => {
      if (on && book.pinned.length >= MAX_PINNED) {
        toast(`You can pin up to ${MAX_PINNED} conversations. Unpin one first.`)
        return
      }
      changeBook(withPinned(address, on)).catch(() => toast(on ? 'Could not pin the conversation' : 'Could not unpin the conversation', 'error'))
    },
    [book.pinned.length, changeBook]
  )

  const unreadTotal = listed.reduce((sum, row) => sum + (row.isRequest ? 1 : row.unread), 0)
  useEffect(() => {
    setDmUnread(unreadTotal)
  }, [unreadTotal, setDmUnread])
  useEffect(() => () => setDmUnread(0), [setDmUnread])

  // --- The open conversation ---

  const isSelf = Boolean(peer) && sameAddress(peer, me)
  const saved = peer ? book.contacts.find((contact) => contact.address === peer) : null
  const candidate = peer ? candidates.find((entry) => entry.address === peer) : null
  // The peer's key as the directory holds it now, checked against the wallet's own signature
  const [lookup, setLookup] = useState({ address: null, status: 'idle', key: null })
  useEffect(() => {
    if (!dmKey || !peer || isSelf) return undefined
    let cancelled = false
    lookupDmKey(peer)
      .then((key) => !cancelled && setLookup({ address: peer, status: key ? 'ready' : 'none', key }))
      .catch(() => !cancelled && setLookup({ address: peer, status: 'failed', key: null }))
    return () => {
      cancelled = true
    }
  }, [dmKey, peer, isSelf])
  const lookedUp = lookup.address === peer ? lookup : { status: 'loading', key: null }

  const peerKeysKey = [...(saved?.keys ?? candidate?.keys ?? []), lookedUp.key].filter(Boolean).join(',')
  const peerKeys = useMemo(() => [...new Set(peerKeysKey ? peerKeysKey.split(',') : [])], [peerKeysKey])

  // A key the peer published since they were added opens a new room; it is put on record
  useEffect(() => {
    if (saved && lookedUp.key && !saved.keys.includes(lookedUp.key)) changeBook(withContact(peer, lookedUp.key)).catch(() => {})
  }, [saved, lookedUp.key, peer, changeBook])

  const keepContact = useCallback(() => changeBook(withContact(peer, lookedUp.key ?? peerKeys[peerKeys.length - 1] ?? null)), [changeBook, peer, lookedUp.key, peerKeys])

  // --- Render ---

  if (!me) {
    return (
      <div className={styles.panel}>
        <EmptyState icon={LockKeyIcon} align="center" size="sm" className={styles.panel__empty}>
          Private messages are end-to-end encrypted
        </EmptyState>
        <div className={dock.gate}>
          <span className={dock.gate__text}>Connect a wallet to message</span>
          <button type="button" className={dock.gate__button} onClick={onConnect}>
            Connect
          </button>
        </div>
      </div>
    )
  }

  if (!dmKey) {
    return (
      <div className={styles.panel}>
        <EmptyState icon={LockKeyIcon} align="center" size="sm" className={styles.panel__empty}>
          Messages are sealed on this device with your Key Vault. Only you and the person you write to can read them.
        </EmptyState>
        <div className={dock.gate}>
          <span className={dock.gate__text}>
            Locked. Signing in to Chat doesn&apos;t open messages, so you won&apos;t be notified of new ones until you unlock them in this tab.
          </span>
          <button type="button" className={dock.gate__button} onClick={unlock} disabled={isUnlocking}>
            {isUnlocking ? 'Waiting for your wallet…' : 'Unlock'}
          </button>
        </div>
      </div>
    )
  }

  if (bookFailed) {
    return (
      <div className={styles.panel}>
        <EmptyState icon={LockKeyIcon} align="center" size="sm" className={styles.panel__empty}>
          {bookFailed}
        </EmptyState>
      </div>
    )
  }

  if (!stored) {
    return (
      <div className={styles.panel}>
        <div className={clsx(dock.room__notice, styles.panel__empty)}>
          <Spinner size={16} color="currentColor" /> Opening your messages…
        </div>
      </div>
    )
  }

  if (peer) {
    return (
      <div className={styles.panel}>
        <DmThread
          key={peer}
          active={active}
          me={me}
          dmKey={dmKey}
          peer={peer}
          isSelf={isSelf}
          peerKeys={peerKeys}
          lookupStatus={isSelf ? 'ready' : lookedUp.status}
          isRequest={Boolean(candidate) && !saved}
          isContact={Boolean(saved)}
          onKeep={keepContact}
          onIgnore={() => {
            setPeer(null)
            setCandidates((current) => current.filter((entry) => entry.address !== peer))
            changeBook(withoutContact(peer)).catch(() => toast('Could not update your contacts', 'error'))
          }}
          onBack={() => setPeer(null)}
          parts={parts}
        />
      </div>
    )
  }

  return (
    <div className={styles.panel}>
      <DmList me={me} rows={listed} onOpen={setPeer} onTogglePin={togglePin} />
    </div>
  )
}

// --- The list ---

function DmList({ me, rows, onOpen, onTogglePin }) {
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const typed = query.trim()

  useEffect(() => {
    if (typed.length < 2 || isEvmAddress(typed)) return undefined
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const found = await searchRecipients(typed, { viewer: me, limit: 6, signal: controller.signal })
      if (!controller.signal.aborted) setSuggestions(found.filter((entry) => isEvmAddress(entry.address)))
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [typed, me])

  const start = (address) => {
    setQuery('')
    setSuggestions([])
    onOpen(address.toLowerCase())
  }
  const shown = typed.length >= 2 && !isEvmAddress(typed) ? suggestions : []
  const requests = rows.filter((row) => row.isRequest)
  const chats = rows.filter((row) => !row.isRequest)
  const hasSaved = chats.some((row) => sameAddress(row.address, me))

  return (
    <div className={styles.list}>
      <form
        className={styles.start}
        onSubmit={(event) => {
          event.preventDefault()
          if (isEvmAddress(typed)) start(typed)
          else if (shown[0]) start(shown[0].address)
        }}
      >
        <input
          className={styles.start__input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name or 0x address"
          aria-label="Start a conversation"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className={dock.gate__button} disabled={!isEvmAddress(typed) && !shown.length}>
          Message
        </button>
      </form>

      {shown.length > 0 && (
        <ul className={styles.list__rows}>
          {shown.map((entry) => (
            <li key={entry.address}>
              <button type="button" className={styles.item} onClick={() => start(entry.address)}>
                <Avatar src={entry.avatar} size={40} alt="" className={styles.item__face} />
                <span className={styles.item__text}>
                  <span className={styles.item__name}>{entry.name || entry.ensName || shortAddress(entry.address)}</span>
                  <span className={styles.item__preview}>{shortAddress(entry.address)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {requests.length > 0 && (
        <>
          <h3 className={styles.list__heading}>Requests</h3>
          <ul className={styles.list__rows}>
            {requests.map((row) => (
              <DmListItem key={row.address} row={row} me={me} onOpen={onOpen} onTogglePin={null} />
            ))}
          </ul>
        </>
      )}

      {(requests.length > 0 || shown.length > 0) && chats.length > 0 && <h3 className={styles.list__heading}>Conversations</h3>}
      <ul className={styles.list__rows}>
        {chats.map((row) => (
          <DmListItem key={row.address} row={row} me={me} onOpen={onOpen} onTogglePin={onTogglePin} />
        ))}
        {!hasSaved && !shown.length && (
          <li>
            <button type="button" className={styles.item} onClick={() => onOpen(me)}>
              <span className={clsx(styles.item__face, styles['item__face--saved'])}>
                <BookmarkSimpleIcon size={20} weight="fill" />
              </span>
              <span className={styles.item__text}>
                <span className={styles.item__name}>Saved Messages</span>
                <span className={styles.item__preview}>Notes and files only you can read</span>
              </span>
            </button>
          </li>
        )}
      </ul>

      {chats.length === 0 && requests.length === 0 && shown.length === 0 && (
        <EmptyState icon={ChatCircleIcon} align="center" size="sm" className={styles.list__empty}>
          No conversations yet. Find someone above to write to them.
        </EmptyState>
      )}
    </div>
  )
}

const previews = new Map()

/** The newest line of a conversation as a short string, opened once per envelope. */
function usePreview(row, me) {
  const last = row.last
  const [opened, setOpened] = useState(() => (last ? previews.get(last.digest) ?? null : null))
  useEffect(() => {
    if (!last || previews.has(last.digest)) return undefined
    let cancelled = false
    openRow(last, row.rooms, { me, peer: row.address }).then((line) => {
      const preview = line ? { text: lineSummary(line), mine: sameAddress(line.sender, me) && !sameAddress(row.address, me) } : { text: '', mine: false }
      if (previews.size > 500) previews.clear()
      previews.set(last.digest, preview)
      if (!cancelled) setOpened(preview)
    })
    return () => {
      cancelled = true
    }
  }, [last, row.rooms, row.address, me])
  return last ? previews.get(last.digest) ?? opened : null
}

function DmListItem({ row, me, onOpen, onTogglePin }) {
  const saved = sameAddress(row.address, me)
  const { profile } = useProfile(row.address)
  const preview = usePreview(row, me)
  const name = saved ? 'Saved Messages' : profile?.name || shortAddress(row.address)

  return (
    <li className={clsx(styles.row, row.pinned && styles['row--pinned'])}>
      <button type="button" className={styles.item} onClick={() => onOpen(row.address)}>
        {saved ? (
          <span className={clsx(styles.item__face, styles['item__face--saved'])}>
            <BookmarkSimpleIcon size={20} weight="fill" />
          </span>
        ) : (
          <Avatar src={profile?.profileImage} size={40} alt="" className={styles.item__face} />
        )}
        <span className={styles.item__text}>
          <span className={styles.item__name}>{name}</span>
          <span className={clsx(styles.item__preview, row.unread > 0 && styles['item__preview--unread'])}>
            {preview ? `${preview.mine ? 'You: ' : ''}${preview.text || 'Message'}` : row.last ? '…' : 'No messages yet'}
          </span>
        </span>
        <span className={styles.item__meta}>
          {row.last && <time className={styles.item__time}>{toRelativeTime(row.last.createdAt)}</time>}
          {row.unread > 0 && <span className={dock.badge}>{row.unread > 98 ? '99+' : row.unread}</span>}
        </span>
      </button>
      {/* Beside the row, not inside it: a button cannot hold another. A pinned row always shows its
          pin; the others offer it on hover and focus, and always on touch, where nothing hovers. */}
      {onTogglePin && (
        <button
          type="button"
          className={clsx(styles.row__pin, row.pinned && styles['row__pin--on'])}
          onClick={() => onTogglePin(row.address, !row.pinned)}
          aria-pressed={row.pinned}
          aria-label={row.pinned ? `Unpin ${name}` : `Pin ${name} to the top`}
          title={row.pinned ? 'Unpin' : 'Pin to top'}
        >
          <PushPinIcon size={14} weight={row.pinned ? 'fill' : 'regular'} aria-hidden="true" />
        </button>
      )}
    </li>
  )
}

// --- One conversation ---

const numericId = (line) => (typeof line.id === 'number' ? line.id : 0)

function DmThread({ active, me, dmKey, peer, isSelf, peerKeys, lookupStatus, isRequest, isContact, onKeep, onIgnore, onBack, parts }) {
  const { ChatRun, Composer, groupRuns, mergeSorted } = parts
  const { profile } = useProfile(peer)
  const pageVisible = usePageVisible()
  const markRead = useDmStore((state) => state.markRead)
  // Whether this conversation was announced since it was opened. Not remembered across visits: a
  // flag kept forever went stale whenever the request it stood for was lost, and the peer never heard
  const announcedRef = useRef(false)

  const rooms = useMemo(() => roomsFor(dmKey, me, { address: peer, keys: peerKeys }), [dmKey, me, peer, peerKeys])
  const topics = useMemo(() => rooms.map((room) => room.topic), [rooms])
  const topicsKey = topics.join(',')
  // The newest key's room is the one written in; older rooms are read only
  const current = rooms[rooms.length - 1] ?? null
  const parties = useMemo(() => ({ me, peer }), [me, peer])

  const [lines, setLines] = useState(null)
  const isLoaded = lines !== null
  const [hasOlder, setHasOlder] = useState(false)
  const [isPaging, setIsPaging] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  const listRef = useRef(null)
  const contentRef = useRef(null)
  const stickRef = useRef(true)
  const dividerRef = useRef(null)
  const pagingRef = useRef(false)
  const serverTimeRef = useRef(null)
  // The newest row the server has shown, opened or not: a row that will never open must not be asked for again
  const cursorRef = useRef(0)
  const oldestRef = useRef(0)
  // Where the reader had got to when the conversation opened: the divider sits after it
  const [openedAtId] = useState(() => {
    const read = useDmStore.getState().read[me] ?? {}
    return Math.max(0, ...topics.map((topic) => read[topic] ?? 0))
  })

  const noteRows = (rows) => {
    for (const row of rows) {
      cursorRef.current = Math.max(cursorRef.current, row.id)
      oldestRef.current = oldestRef.current ? Math.min(oldestRef.current, row.id) : row.id
    }
  }

  // The newest page, whenever the set of rooms changes (a key was looked up, or a new one published)
  useEffect(() => {
    if (!topicsKey) return undefined
    let cancelled = false
    const load = async () => {
      try {
        const page = await fetchDmPage({ topics })
        if (cancelled) return
        serverTimeRef.current = page.serverTime
        noteRows(page.messages)
        const opened = await openRows(page.messages, rooms, parties)
        if (cancelled) return
        setLoadFailed(false)
        setHasOlder(page.hasMore)
        setLines((existing) => mergeSorted((existing ?? []).filter((line) => typeof line.id !== 'number'), opened))
      } catch {
        if (!cancelled) {
          setLoadFailed(true)
          setLines((existing) => existing ?? [])
        }
      }
    }
    load()
    return () => {
      cancelled = true
    }
    // The rooms are a function of topicsKey; listing them would reload on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicsKey])

  // The live edge
  useEffect(() => {
    if (!topicsKey || !isLoaded || !active || !pageVisible) return undefined
    let cancelled = false
    const tick = async () => {
      try {
        const data = await syncDm({ topics, after: cursorRef.current, since: serverTimeRef.current })
        if (cancelled) return
        serverTimeRef.current = data.serverTime
        noteRows(data.messages)
        const [arrived, rewritten] = await Promise.all([openRows(data.messages, rooms, parties), openRows(data.edited, rooms, parties)])
        if (cancelled) return
        setLoadFailed(false)
        if (data.removed.length) {
          const gone = new Set(data.removed)
          setLines((existing) => (existing ?? []).filter((line) => !gone.has(line.id)))
        }
        if (rewritten.length) {
          const byId = new Map(rewritten.map((line) => [line.id, line]))
          // A line this device edited itself already shows the new text
          setLines((existing) => (existing ?? []).map((line) => (byId.has(line.id) && byId.get(line.id).digest !== line.digest ? byId.get(line.id) : line)))
        }
        if (arrived.length) setLines((existing) => mergeSorted(existing ?? [], arrived))
        if (arrived.some((line) => line.kind !== 'reaction' && !sameAddress(line.sender, me))) playCue('receive')
      } catch {
        /* The next tick tries again */
      }
    }
    const timer = setInterval(tick, THREAD_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicsKey, isLoaded, active, pageVisible])

  // Pictures and recordings are opened once their line is on screen; a file waits to be asked for
  const openingRef = useRef(new Set())
  useEffect(() => {
    for (const line of lines ?? []) {
      const file = line.file
      if (!file?.sealedKey || file.localUrl || file.failed || openingRef.current.has(file.sealedKey)) continue
      const room = rooms.find((entry) => entry.topic === line.topic)
      if (!room) continue
      const patch = (fields) =>
        setLines((existing) => (existing ?? []).map((entry) => (entry.file?.sealedKey === file.sealedKey ? { ...entry, file: { ...entry.file, ...fields } } : entry)))
      if (file.kind === 'file') {
        if (!file.download) {
          patch({
            download: () => saveDmFile(file, room.contentSeed).catch(() => toast(`${file.name} could not be opened`, 'error')),
            // A video plays in its bubble: it is fetched and opened whole when Play is pressed
            open: file.mime?.startsWith('video/') ? () => openDmMedia(file, room.contentSeed) : null,
          })
        }
        continue
      }
      openingRef.current.add(file.sealedKey)
      openDmMedia(file, room.contentSeed).then(
        (localUrl) => patch({ localUrl, image: file.kind === 'image', voice: file.kind === 'voice' }),
        () => patch({ failed: true })
      )
    }
  }, [lines, rooms])

  const maxId = lines?.length ? numericId(lines.findLast((line) => typeof line.id === 'number') ?? lines[0]) : 0

  // Following the newest line while the reader sits at the bottom
  useEffect(() => {
    const list = listRef.current
    if (list && active && stickRef.current) list.scrollTop = list.scrollHeight
  }, [maxId, active, isLoaded])
  useEffect(() => {
    const list = listRef.current
    const content = contentRef.current
    if (!list || !content || !active) return undefined
    const observer = new ResizeObserver(() => {
      if (stickRef.current) list.scrollTop = list.scrollHeight
    })
    observer.observe(content)
    observer.observe(list)
    return () => observer.disconnect()
  }, [active, isLoaded])

  // What the reader has scrolled to the bottom of has been read, on this device
  useEffect(() => {
    if (active && pageVisible && atBottom && cursorRef.current > 0 && isLoaded) markRead(me, topics, cursorRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, pageVisible, atBottom, maxId, isLoaded, topicsKey])

  const loadOlder = useCallback(async () => {
    if (pagingRef.current || !hasOlder || !oldestRef.current) return
    pagingRef.current = true
    setIsPaging(true)
    const list = listRef.current
    const heightBefore = list?.scrollHeight ?? 0
    try {
      const page = await fetchDmPage({ topics, before: oldestRef.current })
      noteRows(page.messages)
      const opened = await openRows(page.messages, rooms, parties)
      setLines((existing) => mergeSorted(existing ?? [], opened))
      setHasOlder(page.hasMore)
      requestAnimationFrame(() => {
        if (list) list.scrollTop += list.scrollHeight - heightBefore
      })
    } catch {
      /* Scrolling again retries */
    } finally {
      pagingRef.current = false
      setIsPaging(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasOlder, topicsKey])

  const onScroll = () => {
    const list = listRef.current
    if (!list || !active) return
    const fromBottom = list.scrollHeight - list.scrollTop - list.clientHeight
    stickRef.current = fromBottom < 40
    setAtBottom(stickRef.current)
    if (list.scrollTop < EDGE_PX) loadOlder()
  }

  const jumpToLatest = () => {
    const list = listRef.current
    stickRef.current = true
    if (list) list.scrollTop = list.scrollHeight
    setAtBottom(true)
  }

  // What the next message answers: a line picked here, or the status whose Reply opened the
  // conversation. Whichever was chosen last is the one, so setting either lets go of the other
  const statusQuote = useChatDockStore((state) => state.dmQuote)
  const setStatusQuote = useChatDockStore((state) => state.setDmQuote)
  const [pickedLine, setPickedLine] = useState(null)
  const replyTarget = statusQuote ?? pickedLine
  const setReplyTarget = (target) => {
    setStatusQuote(target?.status ? target : null)
    setPickedLine(target?.status ? null : target)
  }
  const [viewed, setViewed] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [foundId, setFoundId] = useState(0)
  useEffect(() => {
    if (!foundId) return undefined
    const timer = setTimeout(() => setFoundId(0), 1_800)
    return () => clearTimeout(timer)
  }, [foundId])

  const jumpToLine = (id) => {
    const list = listRef.current
    const target = list?.querySelector(`[data-line-id="${id}"]`)
    if (!target) {
      toast('That message is further up. Scroll to load it')
      return
    }
    stickRef.current = false
    list.scrollTop = Math.max(0, target.offsetTop - list.offsetTop - 48)
    setFoundId(id)
  }

  // Attachments are sealed with the room's key before a byte leaves the browser
  const upload = useCallback(
    async (file, { signal, onProgress } = {}) => {
      if (!current) throw new Error('This conversation cannot be written to yet')
      if (file.size > DM_ATTACHMENT_MAX_BYTES) throw new Error(`Attachments in messages are capped at ${megabytes(DM_ATTACHMENT_MAX_BYTES)} MB`)
      const sealed = await sealBytes(current.contentSeed, new Uint8Array(await file.arrayBuffer()))
      const key = await uploadDmMedia(current.sender.privKeyHex, sealed.data, { signal, onProgress })
      return { key, iv: sealed.iv }
    },
    [current]
  )

  /* Tells a peer who has not written back that a conversation exists: once each time the
     conversation is opened, until they reply. The recipient keeps one request per sender, so a
     repeat costs a row and shows nothing twice. Best effort: the message itself is already sent. */
  const announce = async () => {
    if (isSelf || !current?.publicKey || announcedRef.current) return
    if ((lines ?? []).some((line) => !sameAddress(line.sender, me))) return
    announcedRef.current = true
    try {
      await announceDmRequest(peer, await sealRequest(current.publicKey, me))
    } catch {
      // Tried again with the next message
      announcedRef.current = false
    }
  }

  const send = async ({ body = '', gif = null, attachment = null }) => {
    if ((!body && !gif && !attachment) || !current) return false
    const tempId = `pending-${Date.now()}-${attachment?.key ?? ''}`
    const previousTarget = replyTarget
    const isVoice = attachment?.kind === 'voice'
    const staged = attachment
      ? {
          cid: null,
          localUrl: attachment.previewUrl,
          kind: attachment.kind,
          name: attachment.name,
          mime: attachment.mime,
          size: attachment.size,
          width: attachment.width,
          height: attachment.height,
          image: attachment.kind === 'image',
          voice: isVoice,
          ...(isVoice ? { durationMs: attachment.durationMs, waveform: attachment.waveform } : {}),
        }
      : null
    const quoted = replyTarget
      ? {
          id: replyTarget.id,
          status: replyTarget.status,
          sender: replyTarget.sender,
          body: replyTarget.body,
          gif: replyTarget.gif ?? null,
          file: replyTarget.file ? { name: replyTarget.file.name, image: replyTarget.file.kind === 'image', voice: replyTarget.file.kind === 'voice' } : null,
          deleted: false,
        }
      : null
    stickRef.current = true
    setLines((existing) => [
      ...(existing ?? []),
      { id: tempId, sender: me, kind: attachment ? attachment.kind : gif ? 'gif' : 'text', body, gif, file: staged, replyTo: quoted, createdAt: new Date().toISOString(), pending: true },
    ])
    setReplyTarget(null)
    try {
      const uploaded = attachment ? await attachment.ready : null
      const file = uploaded
        ? {
            key: uploaded.cid.key,
            iv: uploaded.cid.iv,
            kind: attachment.kind,
            name: attachment.name,
            mime: attachment.mime,
            size: attachment.size,
            width: uploaded.width,
            height: uploaded.height,
            ...(isVoice ? { durationMs: attachment.durationMs, waveform: attachment.waveform } : {}),
          }
        : null
      // This device already holds the attachment in the clear; it is never fetched back to be opened
      if (file && attachment.previewUrl) rememberDmMedia(file.key, attachment.previewUrl)

      const payload = buildPayload({ senderKey: current.sender.address, body, gif, file, replyTo: previousTarget, me })
      const envelope = await sealPayload(current.contentSeed, current.topic, payload)
      const { message: row } = await sendDmMessage(current.sender.privKeyHex, { topic: current.topic, envelope })
      cursorRef.current = Math.max(cursorRef.current, row.id)

      const line = toLine(row, payload, { room: current, me, peer, iv: envelope.iv })
      // The copy on this device keeps showing; the sealed one is never fetched back
      if (line.file && staged?.localUrl) line.file = { ...line.file, localUrl: staged.localUrl, image: staged.image, voice: staged.voice }
      // The sent line keeps the pending line's key, so its clock turns into the check in place
      setLines((existing) => {
        const rest = (existing ?? []).filter((entry) => entry.id !== tempId)
        return rest.some((entry) => entry.id === row.id)
          ? rest.map((entry) => (entry.id === row.id ? { ...entry, clientKey: tempId } : entry))
          : mergeSorted(rest, [{ ...line, clientKey: tempId }])
      })
      if (!isContact) onKeep().catch(() => toast('Sent, but the conversation could not be saved to your contacts', 'error'))
      announce()
      return true
    } catch (error) {
      setLines((existing) => (existing ?? []).filter((entry) => entry.id !== tempId))
      // Not after moving on: the store's quote belongs to whichever conversation is open now
      if (useChatDockStore.getState().dmPeer === peer) setReplyTarget(previousTarget)
      toast(error?.message || 'Could not send the message', 'error')
      return false
    }
  }

  const saveEdit = async (id, text) => {
    const line = (lines ?? []).find((entry) => entry.id === id)
    const room = line && rooms.find((entry) => entry.topic === line.topic)
    const body = text.trim()
    if (!line || !room) return
    if (body.length > BODY_MAX_CHARS) {
      toast('Message is too long', 'error')
      return
    }
    if (!body && !line.file && !line.gif) {
      toast('A message needs some text', 'error')
      return
    }
    try {
      const payload = { ...line.payload, body }
      const envelope = await sealPayload(room.contentSeed, room.topic, payload)
      const { message: row } = await editDmMessage(room.sender.privKeyHex, { id, envelope })
      setLines((existing) =>
        (existing ?? []).map((entry) => (entry.id === id ? { ...entry, body, payload, digest: row.digest, iv: envelope.iv, editedAt: row.editedAt } : entry))
      )
      setEditingId(null)
    } catch (error) {
      toast(error?.message || 'Could not edit the message', 'error')
    }
  }

  // One emoji on one line, toggled. Adding seals a reaction row into the current room; taking it
  // back deletes this reader's own row(s) for it. Shown at once, put back if the server refuses.
  const react = async (id, emoji) => {
    const target = (lines ?? []).find((entry) => entry.id === id && entry.kind !== 'reaction')
    if (!target || !current) return
    const own = (lines ?? []).filter(
      (entry) => entry.kind === 'reaction' && entry.reaction.targetId === id && entry.reaction.emoji === emoji && sameAddress(entry.sender, me)
    )

    if (own.length) {
      const ownIds = new Set(own.map((entry) => entry.id))
      setLines((existing) => (existing ?? []).filter((entry) => !ownIds.has(entry.id)))
      try {
        for (const entry of own) {
          if (typeof entry.id !== 'number') continue
          const room = rooms.find((candidate) => candidate.topic === entry.topic)
          if (room) await deleteDmMessage(room.sender.privKeyHex, { id: entry.id, media: [] })
        }
      } catch (error) {
        setLines((existing) => mergeSorted(existing ?? [], own.filter((entry) => typeof entry.id === 'number')))
        toast(error?.message || 'Could not remove the reaction', 'error')
      }
      return
    }

    const tempId = `pending-reaction-${Date.now()}-${emoji}`
    setLines((existing) => [
      ...(existing ?? []),
      { id: tempId, sender: me, kind: 'reaction', reaction: { targetId: id, emoji, quote: '' }, createdAt: new Date().toISOString(), pending: true },
    ])
    try {
      const payload = buildReactionPayload({ senderKey: current.sender.address, target, emoji })
      const envelope = await sealPayload(current.contentSeed, current.topic, payload)
      const { message: row } = await sendDmMessage(current.sender.privKeyHex, { topic: current.topic, envelope })
      cursorRef.current = Math.max(cursorRef.current, row.id)
      const line = toReactionLine(row, payload, { room: current, me, peer, iv: envelope.iv })
      setLines((existing) => {
        const rest = (existing ?? []).filter((entry) => entry.id !== tempId)
        return line && !rest.some((entry) => entry.id === row.id) ? mergeSorted(rest, [line]) : rest
      })
    } catch (error) {
      setLines((existing) => (existing ?? []).filter((entry) => entry.id !== tempId))
      toast(error?.message || 'Could not react', 'error')
    }
  }

  const deleteOwn = async (id) => {
    const line = (lines ?? []).find((entry) => entry.id === id)
    const room = line && rooms.find((entry) => entry.topic === line.topic)
    if (!line || !room) return
    try {
      await deleteDmMessage(room.sender.privKeyHex, { id, media: line.payload?.file?.key ? [line.payload.file.key] : [] })
      setLines((existing) => (existing ?? []).filter((entry) => entry.id !== id))
    } catch (error) {
      toast(error?.message || 'Could not delete the message', 'error')
    }
  }

  // Reaction rows are folded onto the lines they answer; only messages are drawn
  const shown = useMemo(() => foldReactions(dropReplays(lines ?? []), me), [lines, me])
  const name = isSelf ? 'Saved Messages' : profile?.name || shortAddress(peer)
  const waitingForKey = !current && (lookupStatus === 'loading' || lookupStatus === 'idle')
  const cannotWrite = !current && !waitingForKey

  return (
    <>
      <header className={styles.thread__bar}>
        <button type="button" className={dock.dock__iconButton} onClick={onBack} aria-label="Back to conversations" title="Back">
          <ArrowLeftIcon size={18} weight="bold" />
        </button>
        {isSelf ? (
          <span className={styles.thread__who}>
            <span className={clsx(styles.item__face, styles['item__face--saved'], styles['item__face--small'])}>
              <BookmarkSimpleIcon size={14} weight="fill" />
            </span>
            <span className={styles.thread__name}>{name}</span>
          </span>
        ) : (
          <IntentLink href={`/${peer}`} className={styles.thread__who}>
            <Avatar src={profile?.profileImage} size={28} alt="" className={clsx(styles.item__face, styles['item__face--small'])} />
            <span className={styles.thread__name}>{name}</span>
          </IntentLink>
        )}
        <span className={styles.thread__sealed} title="End-to-end encrypted">
          <LockKeyIcon size={14} weight="fill" />
        </span>
      </header>

      <div className={clsx(dock.room, styles.thread__scroll)} ref={listRef} onScroll={onScroll}>
        <div className={dock.room__content} ref={contentRef}>
          {waitingForKey || (current && !isLoaded) ? (
            <ChatSkeleton />
          ) : (
            <>
              {hasOlder && (
                <div className={dock.room__notice}>
                  {isPaging ? (
                    <>
                      <Spinner size={16} color="currentColor" /> Loading earlier messages…
                    </>
                  ) : (
                    'Scroll up for earlier messages'
                  )}
                </div>
              )}
              {shown.length === 0 && (
                <EmptyState icon={cannotWrite ? LockKeyIcon : ChatCircleIcon} align="center" size="sm" className={dock.room__empty}>
                  {cannotWrite
                    ? lookupStatus === 'failed'
                      ? 'This account’s messages key could not be checked. Try again in a moment.'
                      : `${name} has not opened messages on Hup yet, so there is no key to seal a message to.`
                    : loadFailed
                      ? 'The conversation could not be loaded. Trying again…'
                      : isSelf
                        ? 'Notes, links and files you send here are sealed for you alone.'
                        : 'No messages yet. What you send here is end-to-end encrypted.'}
                </EmptyState>
              )}
              {groupRuns(shown, openedAtId).map((run) => (
                <ChatRun
                  key={run.key}
                  run={run}
                  me={me}
                  chatMe={null}
                  dividerRef={run.divider ? dividerRef : null}
                  foundId={foundId}
                  onModerate={null}
                  onRemoved={null}
                  editingId={editingId}
                  onEdit={setEditingId}
                  onSaveEdit={saveEdit}
                  onCancelEdit={() => setEditingId(null)}
                  onDeleteOwn={deleteOwn}
                  onReply={current ? setReplyTarget : null}
                  // Not before the conversation can be written to, nor on a request not yet accepted
                  onReact={current && !isRequest ? react : null}
                  onJump={jumpToLine}
                  onOpenImage={setViewed}
                />
              ))}
            </>
          )}
        </div>
      </div>

      {!atBottom && shown.length > 0 && (
        <button type="button" className={dock.jump} onClick={jumpToLatest}>
          <ArrowDownIcon size={14} weight="bold" />
          Latest
        </button>
      )}

      {isRequest ? (
        <div className={dock.gate}>
          <span className={dock.gate__text}>{name} wrote to you. Accept to reply.</span>
          <button type="button" className={clsx(dock.gate__button, styles.thread__decline)} onClick={onIgnore}>
            Ignore
          </button>
          <button type="button" className={dock.gate__button} onClick={() => onKeep().catch(() => toast('Could not save the conversation', 'error'))}>
            Accept
          </button>
        </div>
      ) : current ? (
        <Composer onSend={send} viewer={me} onTyping={null} replyTo={replyTarget} onCancelReply={() => setReplyTarget(null)} upload={upload} />
      ) : null}

      <ImageViewer image={viewed} onClose={() => setViewed(null)} />
    </>
  )
}
