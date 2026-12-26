'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import { BookmarkSimpleIcon, ChatsCircleIcon, HandWavingIcon, LockKeyIcon, WarningCircleIcon } from '@phosphor-icons/react'
import ChatSkeleton from './ChatSkeleton'
import { toast } from '@/components/NextToast'
import { showMessageToast } from '@/components/NotificationToast'
import { profileDisplayName, useProfile } from '@/hooks/useProfile'
import { sameAddress, shortAddress } from '@/lib/address'
import { BODY_MAX_CHARS } from '@/lib/chatRows'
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
import {
  EMPTY_BOOK,
  MAX_PINNED,
  forgetRooms,
  loadBook,
  roomsFor,
  updateBook,
  withContact,
  withPinned,
  withRecoverySeen,
  withoutContact,
} from '@/lib/dm/dmBook'
import { dropReplays, openRequest, sealBytes, sealPayload, sealRequest } from '@/lib/dm/dmEnvelope'
import { confirmPublished, lookupDmKey, lookupNewKeys } from '@/lib/dm/dmIdentity'
import { buildPayload, buildReactionPayload, foldReactions, forgetDmMedia, openDmMedia, openRows, rememberDmMedia, saveDmFile, toLine, toReactionLine } from '@/lib/dm/dmLines'
import { DM_ATTACHMENT_MAX_BYTES } from '@/lib/dm/dmSignature'
import { incomingDmSenders } from '@/lib/dm/dmNotifications'
import { useChatDockStore } from '@/stores/useChatDockStore'
import { useDmStore } from '@/stores/useDmStore'
import { playCue } from '@/lib/uiSounds'
import ChatGate from './ChatGate'
import DmList, { DmListSkeleton, forgetPreviews } from './DmList'
import { DmRecoveryCode, DmRecoveryNotice } from './DmRecovery'
import DmUnlock from './DmUnlock'
import ImageViewer from './ImageViewer'
import dock from './ChatDock.module.scss'
import styles from './DmPanel.module.scss'

// Only visible tabs check the inbox. The open thread has its own faster poll.
const HEADS_EVERY_MS = 15_000
const THREAD_POLL_MS = 5_000
// One read of the requests filed for this wallet, which comes back empty when nothing is new
const REQUESTS_EVERY_MS = 20_000
const EDGE_PX = 120
// The box is one line tall while it is empty, and a longer name would wrap its placeholder
const PLACEHOLDER_NAME_CHARS = 22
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

/**
 * Private messages, as the other side of the chat card. Tunnel's model on Hup: every message is
 * sealed in the browser, and the server keeps only the sealed bytes, under a conversation id and a
 * per-conversation key that name no wallet. Attachments are sealed the same way and kept in Hup's
 * own object storage.
 *
 * `dmKey` is null while messages are locked, `isOpening` while this browser's own copy of the key
 * is being opened (hooks/useDmKey.js). `isSplit` puts the list and the conversation side by side.
 * `parts` are the public room's own run, composer and helpers (ChatDock.jsx), so a private line
 * is drawn by the same code as a public one. `onInbox` hears what the dock's bar cannot know on its
 * own: whether the open conversation is pinned, and how to show the recovery code.
 */
export default function DmPanel({ active, me, dmKey, isOpening, isSplit, parts, onConnect, onInbox }) {
  if (!me) {
    return (
      <div className={styles.panel}>
        <ChatGate sealed icon={LockKeyIcon} title="Private messages" action={{ label: 'Connect wallet', onClick: onConnect }}>
          Write to anyone on Hup. Only the two of you can read it.
        </ChatGate>
      </div>
    )
  }
  if (isOpening) {
    return (
      <div className={styles.panel}>
        <DmListSkeleton withSearch />
      </div>
    )
  }
  if (!dmKey) return <DmUnlock me={me} />
  return <DmInbox key={dmKey} active={active} me={me} dmKey={dmKey} isSplit={isSplit} parts={parts} onInbox={onInbox} />
}

/** The unlocked side. It lives exactly as long as the key it was opened with. */
function DmInbox({ active, me, dmKey, isSplit, parts, onInbox }) {
  const peer = useChatDockStore((state) => state.dmPeer)
  const setPeer = useChatDockStore((state) => state.setDmPeer)
  const setDmUnread = useChatDockStore((state) => state.setDmUnread)
  const reads = useDmStore((state) => state.read[me]) ?? NO_READS
  const pageVisible = usePageVisible()

  // A key kept from an earlier unlock is used only while the directory still holds it; otherwise
  // the lock comes back, and opening messages publishes it again with one signature
  useEffect(() => {
    confirmPublished(me, dmKey)
  }, [me, dmKey])

  // Locked, nothing that was opened with the key stays in memory
  useEffect(
    () => () => {
      forgetPreviews()
      forgetRooms()
      forgetDmMedia()
    },
    []
  )

  // --- The contacts list ---

  const [stored, setStored] = useState(null)
  const [bookError, setBookError] = useState(null)
  const [bookTries, setBookTries] = useState(0)
  const storedRef = useRef(null)
  const savingRef = useRef(Promise.resolve())
  useEffect(() => {
    let cancelled = false
    loadBook(dmKey)
      .then((loaded) => {
        if (cancelled) return
        storedRef.current = loaded
        setStored(loaded)
      })
      .catch((error) => {
        if (!cancelled) setBookError(error)
      })
    return () => {
      cancelled = true
    }
  }, [dmKey, bookTries])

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
    if (!stored || !pageVisible) return undefined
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
        // Somebody already in the list announces themselves again after starting over: what they write
        // now is under a key that is not on record yet
        const { contacts, ignored } = storedRef.current.book
        const people = [...claimed]
          .filter((address) => !ignored.includes(address))
          .map((address) => contacts.find((contact) => contact.address === address) ?? { address, keys: [] })
        const keys = people.length ? await lookupNewKeys(people) : new Map()
        if (cancelled) return
        requestCursor.current = requests.at(-1)?.id ?? after ?? 0
        const strangers = [...keys].filter(([address]) => !contacts.some((contact) => contact.address === address))
        for (const [address, key] of keys) {
          if (contacts.some((contact) => contact.address === address)) changeBook(withContact(address, key)).catch(() => {})
        }
        if (strangers.length) {
          setCandidates((current) => {
            const byAddress = new Map(current.map((entry) => [entry.address, entry]))
            for (const [address, key] of strangers) {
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
  }, [dmKey, stored, pageVisible, me, changeBook])

  // --- Each conversation's newest line and unread count ---

  const [heads, setHeads] = useState(() => new Map())
  const conversations = useMemo(() => {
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
        // Whoever wrote the newest line has read what came before it, on this device or another
        if (head.last?.senderKey === room.sender.address) continue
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
  const [lookupTries, setLookupTries] = useState(0)
  useEffect(() => {
    if (!peer || isSelf) return undefined
    let cancelled = false
    lookupDmKey(peer)
      .then((key) => !cancelled && setLookup({ address: peer, status: key ? 'ready' : 'none', key }))
      .catch(() => !cancelled && setLookup({ address: peer, status: 'failed', key: null }))
    return () => {
      cancelled = true
    }
  }, [peer, isSelf, lookupTries])
  const lookedUp = lookup.address === peer ? lookup : { status: 'loading', key: null }

  const peerKeysKey = [...(saved?.keys ?? candidate?.keys ?? []), lookedUp.key].filter(Boolean).join(',')
  const peerKeys = useMemo(() => [...new Set(peerKeysKey ? peerKeysKey.split(',') : [])], [peerKeysKey])

  // A key the peer published since they were added opens a new room; it is put on record
  useEffect(() => {
    if (saved && lookedUp.key && !saved.keys.includes(lookedUp.key)) changeBook(withContact(peer, lookedUp.key)).catch(() => {})
  }, [saved, lookedUp.key, peer, changeBook])

  const keepContact = useCallback(() => changeBook(withContact(peer, lookedUp.key ?? peerKeys[peerKeys.length - 1] ?? null)), [changeBook, peer, lookedUp.key, peerKeys])

  // --- What was left unsent: here, so it goes with the key, and never into storage ---

  const [drafts, setDrafts] = useState(() => new Map())
  const keepDraft = useCallback((address, draft) => {
    setDrafts((current) => {
      const isWritten = draft.text.trim().length > 0
      if (!isWritten && !current.has(address)) return current
      const next = new Map(current)
      if (isWritten) next.set(address, draft)
      else next.delete(address)
      return next
    })
  }, [])

  // --- The recovery code: shown from the bar's padlock, and offered once in the list ---

  const recoveryRef = useRef(null)
  const [isNoticeClosed, setIsNoticeClosed] = useState(false)
  const showRecovery = useCallback(() => recoveryRef.current?.open(), [])
  const noteRecoverySeen = useCallback(() => {
    setIsNoticeClosed(true)
    if (!storedRef.current?.book.recoverySeen) changeBook(withRecoverySeen()).catch(() => {})
  }, [changeBook])
  // Not before there is something to lose
  const offersRecovery = Boolean(stored) && book.contacts.length > 0 && !book.recoverySeen && !isNoticeClosed

  // --- What the dock's bar cannot know on its own ---

  const isPinned = Boolean(peer) && book.pinned.includes(peer)
  const canPin = Boolean(saved)
  useLayoutEffect(() => {
    onInbox({ pin: peer ? { isPinned, onTogglePin: canPin ? () => togglePin(peer, !isPinned) : null } : null, onShowRecovery: showRecovery })
  }, [peer, isPinned, canPin, togglePin, showRecovery, onInbox])
  useLayoutEffect(() => () => onInbox(null), [onInbox])

  // Back in the list, the keyboard carries on from the row it left. Only when the way back took the
  // focus with it: a reader who has moved on to something else keeps their place
  const listRef = useRef(null)
  const leftRef = useRef(null)
  useEffect(() => {
    const left = leftRef.current
    leftRef.current = peer
    if (peer || !left || (document.activeElement && document.activeElement !== document.body)) return
    listRef.current?.querySelector(`[data-peer="${left}"]`)?.focus({ preventScroll: true })
  }, [peer])

  // --- Render ---

  if (bookError) {
    const isUnreadable = bookError.code === 'BOOK_UNREADABLE'
    return (
      <div className={styles.panel}>
        <ChatGate
          icon={WarningCircleIcon}
          title={isUnreadable ? 'These messages could not be opened' : 'Your conversations could not be loaded'}
          action={
            isUnreadable
              ? null
              : {
                  label: 'Try again',
                  onClick: () => {
                    setBookError(null)
                    setBookTries((count) => count + 1)
                  },
                }
          }
        >
          {isUnreadable ? `${bookError.message}.` : 'Check your connection, then try again.'}
        </ChatGate>
      </div>
    )
  }

  return (
    <div className={clsx(styles.inbox, isSplit && styles['inbox--split'])}>
      {/* Kept behind an open conversation, so going back finds the list where it was */}
      <div className={styles.inbox__list} hidden={Boolean(peer) && !isSplit}>
        <DmList
          ref={listRef}
          me={me}
          rows={stored ? listed : null}
          drafts={drafts}
          peer={peer}
          shown={active && (isSplit || !peer)}
          notice={offersRecovery && <DmRecoveryNotice onShow={showRecovery} onDismiss={noteRecoverySeen} />}
          onOpen={setPeer}
          onTogglePin={togglePin}
        />
      </div>
      {(peer || isSplit) && (
        <div className={styles.inbox__thread} data-chat-pane="">
          {!peer ? (
            <ChatGate icon={ChatsCircleIcon} title="Pick a conversation">
              Or search for someone to write to.
            </ChatGate>
          ) : !stored ? (
            <div className={dock.room}>
              <div className={dock.room__content}>
                <ChatSkeleton />
              </div>
            </div>
          ) : (
            <DmThread
              key={peer}
              active={active}
              me={me}
              dmKey={dmKey}
              peer={peer}
              isSelf={isSelf}
              peerKeys={peerKeys}
              lookupStatus={isSelf ? 'ready' : lookedUp.status}
              onRetryLookup={() => {
                setLookup({ address: null, status: 'idle', key: null })
                setLookupTries((count) => count + 1)
              }}
              isRequest={Boolean(candidate) && !saved}
              isContact={Boolean(saved)}
              draft={drafts.get(peer) ?? null}
              onDraft={keepDraft}
              onKeep={keepContact}
              onIgnore={() => {
                setPeer(null)
                setCandidates((current) => current.filter((entry) => entry.address !== peer))
                changeBook(withoutContact(peer)).then(
                  () => toast('Ignored. You can still find them in the search and write first.'),
                  () => toast('Could not update your contacts', 'error')
                )
              }}
              parts={parts}
            />
          )}
        </div>
      )}

      <DmRecoveryCode ref={recoveryRef} me={me} dmKey={dmKey} onShown={noteRecoverySeen} />
    </div>
  )
}

// --- One conversation ---

const numericId = (line) => (typeof line.id === 'number' ? line.id : 0)

const shortened = (name) => {
  const letters = Array.from(name)
  return letters.length > PLACEHOLDER_NAME_CHARS ? `${letters.slice(0, PLACEHOLDER_NAME_CHARS - 1).join('')}…` : name
}

function DmThread({
  active,
  me,
  dmKey,
  peer,
  isSelf,
  peerKeys,
  lookupStatus,
  onRetryLookup,
  isRequest,
  isContact,
  draft,
  onDraft,
  onKeep,
  onIgnore,
  parts,
}) {
  const { ChatRun, Composer, EarlierButton, JumpButton, LineStatusReader, groupRuns, mergeSorted } = parts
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
  const composerRef = useRef(null)
  // Where the reader was, to tell a scroll of theirs from content landing under them
  const scrolledRef = useRef(0)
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
    // Only the reader moving up lets go of the bottom: a line landing under them leaves the view
    // short of it without moving it up, and the content observer pins it again before the next paint
    const movedUp = list.scrollTop < scrolledRef.current
    scrolledRef.current = list.scrollTop
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 40) stickRef.current = true
    else if (movedUp) stickRef.current = false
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
    // Only an answer in this room counts. Whoever starts over has a new key and with it a new room,
    // and has lost the one they answered in: they would never know that somebody wrote
    if ((lines ?? []).some((line) => line.topic === current.topic && !sameAddress(line.sender, me))) return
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

  const stopEditing = () => {
    setEditingId(null)
    composerRef.current?.focus()
  }

  // The last thing this reader said here, for the up arrow in an empty box
  const editLast = () => {
    const own = (lines ?? []).findLast((line) => typeof line.id === 'number' && line.kind !== 'reaction' && line.kind !== 'voice' && sameAddress(line.sender, me))
    if (!own) return false
    setEditingId(own.id)
    return true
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
      stopEditing()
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
  const name = isSelf ? 'Saved Messages' : profile ? profileDisplayName(profile, peer) : shortAddress(peer)
  const waitingForKey = !current && (lookupStatus === 'loading' || lookupStatus === 'idle')
  const cannotWrite = !current && !waitingForKey

  // What came in under a reader who has scrolled up
  const readTo = useDmStore((state) => Math.max(0, ...topics.map((topic) => state.read[me]?.[topic] ?? 0)))
  const missed = atBottom ? 0 : shown.filter((line) => numericId(line) > readTo && !sameAddress(line.sender, me)).length

  const keepDraft = useCallback((left) => onDraft(peer, left), [onDraft, peer])

  // Nothing to draw yet says why, and what to do about it
  const emptiness = cannotWrite ? (
    lookupStatus === 'failed' ? (
      <ChatGate icon={WarningCircleIcon} title="This conversation could not be opened" action={{ label: 'Try again', onClick: onRetryLookup }}>
        {name}’s messages key could not be checked. Check your connection, then try again.
      </ChatGate>
    ) : (
      <ChatGate icon={LockKeyIcon} title={`${name} can’t get private messages yet`}>
        They have to turn them on first. Once they open Messages on Hup, you can write to them here.
      </ChatGate>
    )
  ) : loadFailed ? (
    <ChatGate icon={WarningCircleIcon} title="This conversation could not be loaded">
      Trying again…
    </ChatGate>
  ) : isSelf ? (
    <ChatGate icon={BookmarkSimpleIcon} title="Keep something for yourself">
      Notes, links and files you send here are sealed for you alone.
    </ChatGate>
  ) : (
    <ChatGate icon={HandWavingIcon} title={`Say hello to ${name}`}>
      Only the two of you can read what you send here.
    </ChatGate>
  )

  return (
    <>
      <div className={dock.room} ref={listRef} onScroll={onScroll} role="log" aria-live="off" aria-label={isSelf ? name : `Conversation with ${name}`} tabIndex={-1}>
        <div className={dock.room__content} ref={contentRef}>
          {waitingForKey || (current && !isLoaded) ? (
            <ChatSkeleton />
          ) : shown.length === 0 ? (
            emptiness
          ) : (
            <>
              {hasOlder ? (
                <EarlierButton isLoading={isPaging} onClick={loadOlder} />
              ) : (
                <p className={dock.room__notice}>
                  <span>
                    <LockKeyIcon size={12} weight="fill" aria-hidden="true" />
                    {isSelf ? 'Sealed for you alone' : 'End-to-end encrypted: only the two of you can read this'}
                  </span>
                </p>
              )}
              {groupRuns(shown, openedAtId).map((run) => (
                <ChatRun
                  key={run.key}
                  run={run}
                  personal
                  me={me}
                  chatMe={null}
                  dividerRef={run.divider ? dividerRef : null}
                  foundId={foundId}
                  onModerate={null}
                  onRemoved={null}
                  editingId={editingId}
                  onEdit={setEditingId}
                  onSaveEdit={saveEdit}
                  onCancelEdit={stopEditing}
                  onDeleteOwn={deleteOwn}
                  // Not before the conversation can be written to, nor on a request not yet accepted
                  onReply={current && !isRequest ? setReplyTarget : null}
                  onReact={current && !isRequest ? react : null}
                  onJump={jumpToLine}
                  onOpenImage={setViewed}
                />
              ))}
            </>
          )}
        </div>
      </div>

      <LineStatusReader lines={shown} me={me} active={active && pageVisible && isLoaded} />

      {!atBottom && shown.length > 0 && <JumpButton count={missed} onClick={jumpToLatest} />}

      {isRequest ? (
        <div className={dock.gate}>
          <div className={clsx(dock.gate__box, dock['gate__box--stacked'])}>
            <p className={dock.gate__text}>
              <strong className={dock.gate__name}>{name}</strong> wrote to you first. Accept to answer them.
            </p>
            <div className={dock.gate__answers}>
              <button type="button" className={clsx(dock.gate__button, dock['gate__button--quiet'])} onClick={onIgnore}>
                Ignore
              </button>
              <button type="button" className={dock.gate__button} onClick={() => onKeep().catch(() => toast('Could not save the conversation', 'error'))}>
                Accept
              </button>
            </div>
          </div>
        </div>
      ) : current ? (
        <Composer
          ref={composerRef}
          onSend={send}
          viewer={me}
          onTyping={null}
          replyTo={replyTarget}
          onCancelReply={() => setReplyTarget(null)}
          upload={upload}
          placeholder={isSelf ? 'Write a note to yourself' : `Message ${shortened(name)}`}
          draft={draft}
          onDraft={keepDraft}
          onEditLast={editLast}
          autoFocus
        />
      ) : null}

      <ImageViewer image={viewed} onClose={() => setViewed(null)} />
    </>
  )
}
