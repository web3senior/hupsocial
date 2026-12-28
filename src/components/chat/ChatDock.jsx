'use client'

import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import clsx from 'clsx'
import { Morph, Rise } from 'cube-motion/react'
import { useChainId, useConnection, useSignMessage } from 'wagmi'
import {
  ArrowBendUpLeftIcon,
  ArrowDownIcon,
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  ArrowUpIcon,
  CaretDownIcon,
  ChatCircleIcon,
  ChatsCircleIcon,
  DownloadSimpleIcon,
  FileIcon,
  GifIcon,
  LockKeyIcon,
  MagnifyingGlassIcon,
  MicrophoneIcon,
  PaperclipIcon,
  PlayIcon,
  ShieldCheckIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react'
import Link from 'next/link'
import Profile from '@/components/Profile'
import Avatar from '@/components/ui/Avatar'
import MentionPicker from '@/components/MentionPicker'
import { profileDisplayName, readCachedProfile, useProfile } from '@/hooks/useProfile'
import EmojiPicker from '@/components/EmojiPicker'
import StickerPicker from './StickerPicker'
import AnimatedSticker from './AnimatedSticker'
import { stickerBody, stickerFromBody, stickerCaption } from '@/lib/chatStickers'
import GifPicker from '@/components/GifPicker'
import EmptyState from '@/components/ui/EmptyState'
import { Spinner, ContentSpinner, MessageLoader } from '@/components/Loading'
import ChatSkeleton from './ChatSkeleton'
import NativePopover from '@/components/ui/NativePopover'
import NativeDialog from '@/components/ui/NativeDialog'
import { toast } from '@/components/NextToast'
import { showMessageToast } from '@/components/NotificationToast'
import { openConnect } from '@/lib/connectDialog'
import { toRelativeTime } from '@/lib/dateHelper'
import { sameAddress } from '@/lib/address'
import { chatParagraphs, toEditable } from '@/lib/chatText'
import { chatClock, chatDay, isSameChatDay, parseChatTime } from '@/lib/chatTime'
import { isImeKey } from '@/lib/imeKey'
import { getViewerId } from '@/lib/viewer'
import { mentionLabel, mentionMarkdown } from '@/lib/mentions'
import {
  clearChatToken,
  deleteRoomMessage,
  editRoomMessage,
  ensureChatSession,
  fetchChatMe,
  fetchReadCursor,
  fetchRoomMessages,
  fetchRoomUnread,
  isChatUnauthorized,
  leaveRoom,
  moderateChat,
  readChatToken,
  recordLineViews,
  saveReadCursor,
  searchRoomMessages,
  sendRoomMessage,
  setTyping as reportTyping,
  subscribeChatToken,
  toggleReaction,
} from '@/lib/chatApi'
import { REACTIONS } from '@/lib/chatRows'
import { CHAT_FILE_ACCEPT, chatFileUrl } from '@/lib/chatFiles'
import { formatBytes } from '@/lib/nftInspect'
import { resolveIPFSImageUrl, resolveIPFSStreamUrls } from '@/lib/storageHelper'
import { playCue } from '@/lib/uiSounds'
import { formatVoiceDuration } from '@/lib/voiceMessage'
import { canRecordVoice } from '@/hooks/useVoiceRecorder'
import useMediaQuery from '@/hooks/useMediaQuery'
import useVisualViewport from '@/hooks/useVisualViewport'
import { isIosAppWebView } from '@/lib/inAppBrowser'
import { useChatDockStore } from '@/stores/useChatDockStore'
import VoiceMessage from '@/components/voice/VoiceMessage'
import VoiceRecorder from '@/components/voice/VoiceRecorder'
import ImageViewer from './ImageViewer'
import ChatGate from './ChatGate'
import ChatSearchField from './ChatSearchField'
import LineMenu from './LineMenu'
import { useChatAttachments } from './useChatAttachments'
import DmPanel from './DmPanel'
import { DmLockButton, DmThreadMenu, DmThreadTitle } from './DmThreadBar'
import { dmSetUpKey } from './DmUnlock'
import { lockMessages } from '@/lib/dm/dmIdentity'
import { readDmKey } from '@/lib/dm/dmKeyStore'
import useDmKey from '@/hooks/useDmKey'
import { useChatBack } from './useChatBack'
import useChatClock from './useChatClock'
import { useEmbedBridge } from './useEmbedBridge'
import styles from './ChatDock.module.scss'

// Every poll is a billed function call; a background tab never polls
const POLL_LIVE_MS = 8_000
const POLL_MINIMIZED_MS = 180_000
const POLL_SIGNED_IN_MS = 20_000
// Lines that came on screen are sent together once this long has passed since the first of them
const VIEW_FLUSH_MS = 2_000
const BODY_MAX_CHARS = 1000
// How many characters are left when the composer starts to say so
const BODY_WARN_CHARS = 100
// Two lines from one wallet within this gap share a run
const GROUP_GAP_MS = 5 * 60_000
// The time stands between two lines of one day this far apart; every line also carries its own
const STAMP_GAP_MS = 60 * 60_000
// How close to an edge of the loaded window the reader has to be before the next page loads
const EDGE_PX = 120
const MOBILE_QUERY = '(max-width: 767px)'
// Wide enough for the list of conversations and an open one side by side
const WIDE_QUERY = '(min-width: 1024px)'
// The card can be dragged to the edge but never past it
const DRAG_MARGIN = 8
// How long the room waits for a remembered wallet to come back before rendering without it
const WALLET_GRACE_MS = 4_000
// An `@` and what follows it, up to the caret, when nothing but a space or the start sits before
const MENTION_QUERY_PATTERN = /(^|\s)@([^\s@]{0,48})$/
// The box a picture is laid out in, and the width it is encoded at for it
const IMAGE_BOX = { width: 240, height: 280 }
const IMAGE_THUMB_WIDTH = 480
// A query waits this long after the last keystroke, and needs this many characters
const SEARCH_DEBOUNCE_MS = 300
const SEARCH_MIN_CHARS = 2
// How much of a hit's text shows on each side of the match
const SNIPPET_LEAD = 24
const SNIPPET_LENGTH = 120
// How long a line picked from search or a quote stays lit
const FOUND_FLASH_MS = 1_800
const IDLE_REVEAL = { id: 0, state: 'idle' }

/** A picture's laid-out size, known before it loads so the lines under it never move. */
const imageBoxStyle = (file) => {
  if (!file?.width || !file?.height) return undefined
  const scale = Math.min(1, IMAGE_BOX.width / file.width, IMAGE_BOX.height / file.height)
  return { width: Math.max(1, Math.round(file.width * scale)), aspectRatio: `${file.width} / ${file.height}` }
}

// A video's size is only known once it starts loading; until then it holds a widescreen box
const VIDEO_BOX_PENDING = { width: IMAGE_BOX.width, aspectRatio: '16 / 9' }

// A line still sending shows the copy on this device; a sent one comes through the proxy
const imageThumbUrl = (file) => file.localUrl ?? resolveIPFSImageUrl(file.cid, { width: IMAGE_THUMB_WIDTH })
const imageFullUrl = (file) => (file.cid ? resolveIPFSImageUrl(file.cid) : file.localUrl)

// Where a voice line plays from: the copy on this device while it has one, else the gateways in order
const voiceSources = (file) => (file.localUrl ? [file.localUrl] : resolveIPFSStreamUrls(`ipfs://${file.cid}`))

const compactCount = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 0 })
const viewCount = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
const stampDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const uploadPercent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 })

const JUST_NOW_MS = 60_000

const noopSubscribe = () => () => {}

const subscribeVisibility = (onChange) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

const usePageVisible = () =>
  useSyncExternalStore(
    subscribeVisibility,
    () => !document.hidden,
    () => false
  )

const numericId = (message) => (typeof message.id === 'number' ? message.id : 0)

/**
 * Consecutive lines from one wallet within GROUP_GAP_MS form a run that shares one face and
 * one name. A run also breaks where a time stands between two lines, and at the "new messages"
 * divider. `stamp` says which time stands above it: 'day' where a new day starts, 'time' after a
 * long pause within one.
 * @returns {Array<{key: string, sender: string, stamp: 'day'|'time'|null, divider: boolean, messages: object[]}>}
 */
const groupRuns = (messages, openedAtId) => {
  const runs = []
  messages.forEach((message, index) => {
    const previous = messages[index - 1]
    const at = parseChatTime(message.createdAt)
    const before = previous ? parseChatTime(previous.createdAt) : NaN
    const gap = previous ? at - before : Infinity
    const stamp = !previous || !isSameChatDay(before, at) ? 'day' : gap > STAMP_GAP_MS ? 'time' : null
    const divider = openedAtId > 0 && numericId(message) > openedAtId && (!previous || numericId(previous) <= openedAtId)
    const current = runs[runs.length - 1]
    if (current && !stamp && !divider && sameAddress(current.sender, message.sender) && gap < GROUP_GAP_MS) {
      current.messages.push(message)
      return
    }
    // The sent line keeps its pending key, so the run it opened is not remounted when its id lands
    runs.push({ key: String(message.clientKey ?? message.id), sender: message.sender, stamp, divider, messages: [message] })
  })
  return runs
}

/**
 * Every @label in the text that names a picked person becomes the same link a post carries.
 * @param {string} text
 * @param {Map<string, string>} mentions label → address
 */
const mentionsToWire = (text, mentions) => {
  let out = text
  for (const [label, address] of mentions) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`(^|[^\\w])@${escaped}(?![\\w])`, 'g'), (_, lead) => `${lead}${mentionMarkdown(label, address)}`)
  }
  return out
}

// A line still sending has no id yet; it stays at the end, after everything the server has
const sortId = (message) => (typeof message.id === 'number' ? message.id : Number.MAX_SAFE_INTEGER)

const mergeSorted = (current, incoming) => {
  const seen = new Set(current.map((message) => message.id))
  const next = [...current, ...incoming.filter((message) => !seen.has(message.id))]
  next.sort((a, b) => sortId(a) - sortId(b))
  return next
}

/**
 * The public chat room as a messenger card in the bottom-right corner: a pill when minimized,
 * a card when open, a taller card when expanded. Anyone can read; posting takes one wallet
 * signature. The loaded window is a slice of the room paged from a cursor in both directions, so
 * a reader who left days ago reopens on the line they left and reads forward from there.
 * `embedded` is the same room inside another site's frame (public/chat-widget.js): it fills the
 * frame and the host page places it.
 */
export default function ChatDock({ embedded = false }) {
  const { address, isConnected, status } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const chainId = useChainId()

  const mode = useChatDockStore((state) => state.mode)
  const lastSeenId = useChatDockStore((state) => state.lastSeenId)
  const open = useChatDockStore((state) => state.open)
  const minimize = useChatDockStore((state) => state.minimize)
  const toggleExpanded = useChatDockStore((state) => state.toggleExpanded)
  const markSeen = useChatDockStore((state) => state.markSeen)
  const offset = useChatDockStore((state) => state.offset)
  const setOffset = useChatDockStore((state) => state.setOffset)
  const isOpen = mode !== 'minimized'
  // The card has two sides: the public room and private messages. A framed room is the room only
  const storedTab = useChatDockStore((state) => state.tab)
  const setTab = useChatDockStore((state) => state.setTab)
  const dmUnread = useChatDockStore((state) => state.dmUnread)
  const dmPeer = useChatDockStore((state) => state.dmPeer)
  const setDmPeer = useChatDockStore((state) => state.setDmPeer)
  const tab = embedded ? 'room' : storedTab
  const roomActive = isOpen && tab === 'room'
  const dmActive = isOpen && tab === 'dm'

  const me = isConnected && address ? address.toLowerCase() : null

  // Connectors restore a wallet some time after the first paint, and wagmi reports
  // "disconnected" until they start. Rendering the room in that window paints the reader's own
  // lines as somebody else's, then flips them. So the last wallet seen is remembered, and while
  // it has not come back the room shows a skeleton, for a bounded grace period; a wallet the
  // reader disconnected on purpose is forgotten and the room renders at once.
  const lastAddress = useChatDockStore((state) => state.lastAddress)
  const setLastAddress = useChatDockStore((state) => state.setLastAddress)
  const [graceOver, setGraceOver] = useState(false)
  const wasConnectedRef = useRef(false)
  useEffect(() => {
    if (me) {
      wasConnectedRef.current = true
      if (me !== lastAddress) setLastAddress(me)
      return
    }
    if (wasConnectedRef.current && status === 'disconnected') {
      wasConnectedRef.current = false
      setLastAddress(null)
    }
  }, [me, status, lastAddress, setLastAddress])
  useEffect(() => {
    if (me || !lastAddress) return undefined
    const timer = setTimeout(() => setGraceOver(true), WALLET_GRACE_MS)
    return () => clearTimeout(timer)
  }, [me, lastAddress])
  const isSettling = !me && Boolean(lastAddress) && !graceOver

  // The mode is persisted, so the server never renders the dock: its first paint is the
  // client's, from localStorage, and there is nothing to mismatch
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  )
  const token = useSyncExternalStore(
    subscribeChatToken,
    () => readChatToken(me),
    () => null
  )
  const [isSigningIn, setIsSigningIn] = useState(false)

  const hidden = !isClient

  // The room's data loads the first time the reader opens it, not on every page behind a
  // minimized pill; once opened it stays loaded so reopening lands where they left
  const [hasOpened, setHasOpened] = useState(false)
  if (roomActive && !hidden && !hasOpened) setHasOpened(true)
  // The wallet's messages key while this browser holds it open. Locked, no private message can be counted
  const { dmKey, isOpening: isDmOpening } = useDmKey(embedded ? null : me)
  const isDmLocked = Boolean(me) && !hidden && !dmKey && !isDmOpening
  // An open conversation takes the tabs' place in the bar. Expanded on a wide screen there is room
  // for both, and the list stands beside it
  const isConversation = tab === 'dm' && Boolean(dmKey && dmPeer)
  const isWide = useMediaQuery(WIDE_QUERY)
  const isSplit = isWide && mode === 'expanded' && tab === 'dm' && Boolean(dmKey)
  // What the inbox last said about itself: {pin, onShowRecovery} (DmPanel)
  const [inbox, setInbox] = useState(null)
  // Private messages mount on first visit, or at once when their key is already open, so new ones
  // reach the badges without the reader having to look at the Messages tab first
  const [hasOpenedDm, setHasOpenedDm] = useState(false)
  if ((dmActive || dmKey) && !hidden && !hasOpenedDm) setHasOpenedDm(true)

  const { data: chatMe, mutate: mutateChatMe } = useSWR(token && hasOpened ? ['chat-me', token] : null, () => fetchChatMe(token), {
    revalidateOnFocus: false,
    onError: (error) => {
      if (isChatUnauthorized(error)) clearChatToken(me)
    },
  })

  const signIn = useCallback(async () => {
    if (!me || isSigningIn) return
    setIsSigningIn(true)
    try {
      await ensureChatSession(me, signMessageAsync, chainId)
      // Readers took one sign-in to cover both sides; private messages hold their own key
      if (!readDmKey(me)) toast('Signed in to Chat. Private messages unlock separately in the Messages tab.')
    } catch (error) {
      if (error?.name !== 'UserRejectedRequestError') toast(error?.message || 'Could not sign in to chat', 'error')
    } finally {
      setIsSigningIn(false)
    }
  }, [me, isSigningIn, signMessageAsync, chainId])

  // How far the wallet has read lives on the server, so every device shows the same unread
  // state: the server's position is taken in before the room first renders, and every step
  // forward here is sent up. markSeen only moves forward, so an older value changes nothing.
  const sentReadRef = useRef(0)
  const adoptReadCursor = useCallback(
    (id) => {
      if (!(id > 0)) return
      sentReadRef.current = Math.max(sentReadRef.current, id)
      markSeen(id)
    },
    [markSeen]
  )
  const [readSyncedFor, setReadSyncedFor] = useState(null)
  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    sentReadRef.current = 0
    fetchReadCursor(token)
      .then((data) => {
        if (!cancelled) adoptReadCursor(data.lastReadId)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReadSyncedFor(token)
      })
    return () => {
      cancelled = true
    }
  }, [token, adoptReadCursor])
  useEffect(() => {
    if (!token || readSyncedFor !== token || lastSeenId <= sentReadRef.current) return
    sentReadRef.current = lastSeenId
    saveReadCursor(token, lastSeenId)
      .then((data) => adoptReadCursor(data.lastReadId))
      .catch(() => {
        /* The next step forward sends a newer position */
      })
  }, [token, readSyncedFor, lastSeenId, adoptReadCursor])

  // The room first renders once the read position is known, so its divider and first scroll
  // match wherever the wallet read last. Once shown it stays, even through a later sign-in
  const [readReady, setReadReady] = useState(false)
  if (!readReady && !isSettling && (!token || readSyncedFor === token)) setReadReady(true)
  const roomPending = isSettling || !readReady

  // Unread while minimized: a cheap count newer than the last seen line, plus the faces of the
  // last few people who spoke
  const [unread, setUnread] = useState(0)
  // Mirrored to the store: on a phone the pill hides and the tab bar's Chat tab carries the dot
  const setDockUnread = useChatDockStore((state) => state.setUnread)
  useEffect(() => {
    setDockUnread(unread + dmUnread)
  }, [unread, dmUnread, setDockUnread])
  const [recentSenders, setRecentSenders] = useState([])
  // Unread lines that mention the reader: the badge turns into an @ and opening lands on the first
  const [mentionAlert, setMentionAlert] = useState({ count: 0, firstId: 0 })
  const pageVisible = usePageVisible()
  useEffect(() => {
    // Also while the card shows private messages, so the Chat tab can say what it is holding
    if (hidden || roomActive || !pageVisible) return undefined
    let cancelled = false
    // The latest ID keeps advancing even when the unread count is capped.
    let latestId = null
    let card
    let checking = false
    const check = async () => {
      if (checking) return
      checking = true
      try {
        // Read at call time: a position taken in from the reply must not restart the poll
        const data = await fetchRoomUnread(useChatDockStore.getState().lastSeenId, { viewer: me, token })
        if (cancelled) return
        adoptReadCursor(data.lastReadId)
        const sender = data.recentSenders?.[0]
        const arrived = latestId !== null && data.latestId > latestId && data.count > 0
        latestId = Math.max(latestId ?? 0, data.latestId)
        setUnread(data.count)
        setRecentSenders(data.recentSenders ?? [])
        setMentionAlert({ count: data.mentions ?? 0, firstId: data.firstMentionId ?? 0 })
        if (!arrived || !sender || sameAddress(sender, me)) return
        playCue('receive')
        if (token && !embedded) {
          card = showMessageToast({
            address: sender,
            room: true,
            onAction: () => {
              setTab('room')
              open()
            },
          })
        }
      } catch {
        /* The next tick tries again */
      } finally {
        checking = false
      }
    }
    check()
    const timer = setInterval(check, token && !embedded ? POLL_SIGNED_IN_MS : POLL_MINIMIZED_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
      card?.dismiss()
    }
  }, [hidden, roomActive, pageVisible, me, token, adoptReadCursor, embedded, setTab, open])

  // Who is around, refreshed by the room's own poll while it is open
  const [presence, setPresence] = useState({ wallets: [], count: 0 })

  // Only an open room counts as online: minimizing or closing the tab leaves at once
  const wasOpenRef = useRef(false)
  useEffect(() => {
    const wasOpen = wasOpenRef.current
    wasOpenRef.current = roomActive && !hidden
    if (!token) return undefined
    if (wasOpen && !wasOpenRef.current) leaveRoom(token).catch(() => {})
    if (!wasOpenRef.current) return undefined
    const onPageHide = () => leaveRoom(token).catch(() => {})
    window.addEventListener('pagehide', onPageHide)
    return () => window.removeEventListener('pagehide', onPageHide)
  }, [roomActive, hidden, token])

  // The search panel stands in for the room's lines while it is up
  const [searching, setSearching] = useState(false)
  const closeSearch = useCallback(() => setSearching(false), [])

  const onSeen = useCallback(() => {
    setUnread(0)
    setMentionAlert({ count: 0, firstId: 0 })
  }, [])

  const { dockRef, dragProps, isDragging, dragStyle, isMobile } = useDraggableCard({ enabled: isOpen && !embedded, offset, setOffset })
  const { widgetVersion, drag: embedDrag } = useEmbedBridge({ enabled: embedded && !hidden, dockRef, mode })
  // On a phone the open room fills the screen; it follows the visual viewport so the keyboard never covers the composer
  useVisualViewport(isOpen && isMobile && !embedded)
  // An iOS app's browser can float its toolbar over the page above the keyboard; the room keeps clear of it
  const [isAppWebView] = useState(isIosAppWebView)

  // On a phone the chat covers the page, so Back belongs to it: search, then the conversation, then the chat
  const stepBack = () => {
    if (roomActive && searching) {
      setSearching(false)
      return true
    }
    if (isConversation) {
      setDmPeer(null)
      return true
    }
    minimize()
    return false
  }
  const backProps = useChatBack({ enabled: isMobile && !embedded, isOpen, onBack: stepBack, onReturn: open, onLeave: minimize })

  const { mutate: mutateCache } = useSWRConfig()
  const lock = () => {
    setDmPeer(null)
    // What the lock screen would ask the server for is known already: there are messages to come back to
    mutateCache(dmSetUpKey(me), true, { revalidate: false })
    lockMessages(me)
    toast('Messages are locked. Your password or recovery code opens them again.')
    // The button that did it is gone; the one that undoes it is next
    requestAnimationFrame(() => dockRef.current?.querySelector('[data-gate-action]')?.focus({ preventScroll: true }))
  }

  if (hidden) return null

  // An @ badge when the reader was mentioned, the way Telegram flags a chat; the count otherwise
  const badge =
    mentionAlert.count > 0 ? (
      <span
        className={clsx(styles.badge, styles['badge--mention'])}
        title={`${mentionAlert.count} mention${mentionAlert.count > 1 ? 's' : ''}`}
      >
        @
      </span>
    ) : (
      unread > 0 && <span className={styles.badge}>{compactCount.format(unread)}</span>
    )

  return (
    <section
      ref={dockRef}
      className={clsx(
        styles.dock,
        styles[`dock--${mode}`],
        embedded && styles['dock--embed'],
        isSplit && styles['dock--split'],
        isAppWebView && !embedded && styles['dock--overlaid'],
        (isDragging || embedDrag.isDragging) && styles['dock--dragging']
      )}
      style={dragStyle}
      aria-label="Chat"
      {...backProps}
    >
      {isOpen ? (
        <>
          {/* Framed, the card fills a frame the host page moves, so the bar reports the drag to it */}
          <header className={styles.dock__bar} {...(embedded ? embedDrag.barProps : dragProps)}>
            {(!isConversation || isSplit) && (
              <div className={styles.dock__title}>
                {embedded ? (
                  <>
                    <span>Chat</span>
                    {badge}
                  </>
                ) : (
                  <DockTabs tab={tab} onTab={setTab} roomBadge={badge} dmUnread={dmUnread} isDmLocked={isDmLocked} />
                )}
                {widgetVersion && (
                  <span className={styles.dock__version} title="Chat widget version">
                    v{widgetVersion}
                  </span>
                )}
              </div>
            )}
            {isConversation && <DmThreadTitle me={me} peer={dmPeer} unread={dmUnread} onBack={isSplit ? null : () => setDmPeer(null)} />}
            <div className={styles.dock__actions}>
              {tab === 'room' && !embedded && presence.count > 0 && <OnlineChip presence={presence} />}
              {!roomPending && tab === 'room' && (
                <button
                  type="button"
                  className={clsx(styles.dock__iconButton, searching && styles['dock__iconButton--active'])}
                  onClick={() => setSearching((on) => !on)}
                  aria-label={searching ? 'Close search' : 'Search chat'}
                  aria-pressed={searching}
                  title="Search"
                >
                  <MagnifyingGlassIcon size={18} weight="bold" />
                </button>
              )}
              {tab === 'dm' &&
                dmKey &&
                (isConversation ? (
                  <DmThreadMenu me={me} peer={dmPeer} pin={inbox?.pin ?? null} onLock={lock} />
                ) : (
                  <DmLockButton me={me} onLock={lock} onShowRecovery={inbox?.onShowRecovery} />
                ))}
              <button
                type="button"
                className={clsx(styles.dock__iconButton, styles['dock__iconButton--expand'])}
                onClick={toggleExpanded}
                aria-label={mode === 'expanded' ? 'Shrink chat' : 'Expand chat'}
                title={mode === 'expanded' ? 'Shrink' : 'Expand'}
              >
                {mode === 'expanded' ? <ArrowsInSimpleIcon size={18} weight="bold" /> : <ArrowsOutSimpleIcon size={18} weight="bold" />}
              </button>
              <button type="button" className={styles.dock__iconButton} onClick={minimize} aria-label="Minimize chat" title="Minimize">
                <CaretDownIcon size={20} weight="bold" />
              </button>
            </div>
          </header>
          {roomPending && tab === 'room' && <RoomSkeleton />}
        </>
      ) : (
        <button
          type="button"
          className={clsx(styles.pill, embedded && styles['pill--framed'])}
          onClick={() => !embedDrag.consumeClick() && open()}
          aria-label="Maximize chat"
          title="Open chat"
          {...embedDrag.pillProps}
        >
          <span className={styles.pill__icon}>
            <ChatCircleIcon size={22} />
            {badge || (dmUnread > 0 && <span className={styles.badge}>{compactCount.format(dmUnread)}</span>)}
          </span>
          <span className={styles.pill__label}>Chat</span>
          {recentSenders.length > 0 && (
            <span className={styles.pill__faces}>
              {recentSenders.map((wallet) => (
                <PillFace key={wallet} wallet={wallet} />
              ))}
            </span>
          )}
        </button>
      )}

      {/* Mounted on first open and kept across close/open, so reopening lands exactly where the
          reader left instead of refetching and re-scrolling; hidden, it neither polls nor marks seen */}
      {!roomPending && hasOpened && (
        <div className={styles.dock__room} hidden={!roomActive} data-chat-pane="" {...(embedded ? null : { role: 'tabpanel', 'aria-label': 'Chat' })}>
          <Room
            active={roomActive}
            searching={searching}
            onCloseSearch={closeSearch}
            focusId={mentionAlert.firstId}
            me={me}
            token={token}
            chatMe={chatMe}
            lastSeenId={lastSeenId}
            markSeen={markSeen}
            onSeen={onSeen}
            onPresence={setPresence}
            onSignIn={signIn}
            isSigningIn={isSigningIn}
            onConnect={() => openConnect() || minimize()}
            onModerated={() => mutateChatMe()}
          />
        </div>
      )}

      {/* Private messages: the other side of the same card, drawn with the room's own lines and
          composer. Mounted on first visit and kept, keyed by wallet so a switch starts clean */}
      {!embedded && hasOpenedDm && !isSettling && (
        <div className={styles.dock__room} hidden={!dmActive} role={isConversation && !isSplit ? 'region' : 'tabpanel'} aria-label="Messages">
          <DmPanel
            key={me ?? 'guest'}
            active={dmActive}
            me={me}
            dmKey={dmKey}
            isOpening={isDmOpening}
            isSplit={isSplit}
            parts={DM_PARTS}
            onInbox={setInbox}
            onConnect={() => openConnect() || minimize()}
          />
        </div>
      )}
    </section>
  )
}

const TABS = ['room', 'dm']

/**
 * The card's two sides, named in its bar: the public room and private messages. One stop for the
 * Tab key; the arrows move between the two, and the one they land on opens at once.
 */
function DockTabs({ tab, onTab, roomBadge, dmUnread, isDmLocked }) {
  const onKeyDown = (event) => {
    const isRtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    const step = { ArrowRight: isRtl ? -1 : 1, ArrowLeft: isRtl ? 1 : -1 }[event.key]
    let next = null
    if (step) next = TABS.at((TABS.indexOf(tab) + step) % TABS.length)
    else if (event.key === 'Home') next = TABS[0]
    else if (event.key === 'End') next = TABS.at(-1)
    if (!next) return
    event.preventDefault()
    onTab(next)
    event.currentTarget.querySelector(`[data-tab="${next}"]`)?.focus()
  }
  const propsFor = (name) => ({
    type: 'button',
    role: 'tab',
    'data-tab': name,
    'aria-selected': tab === name,
    tabIndex: tab === name ? 0 : -1,
    className: styles.dock__tab,
    onClick: () => onTab(name),
  })

  return (
    <div className={styles.dock__tabs} role="tablist" aria-label="Chat" onKeyDown={onKeyDown}>
      <button {...propsFor('room')}>
        Chat
        {tab !== 'room' && roomBadge}
      </button>
      <button {...propsFor('dm')}>
        Messages
        {dmUnread > 0 ? (
          <span className={styles.badge}>{compactCount.format(dmUnread)}</span>
        ) : (
          isDmLocked && (
            <span className={styles.dock__lock} role="img" aria-label="locked" title="Locked: unlock messages to get notified of new ones">
              <LockKeyIcon size={14} weight="fill" aria-hidden="true" />
            </span>
          )
        )}
      </button>
    </div>
  )
}

/**
 * Drag the open card around by its bar. The shift from the card's corner seat is what is kept,
 * so a resized window re-clamps it rather than losing it; a press on a button or a link in the
 * bar, or in a panel one of them opened, is left to that. Phones show the room edge to edge and
 * have nothing to drag.
 */
function useDraggableCard({ enabled, offset, setOffset }) {
  const dockRef = useRef(null)
  const [isDragging, setIsDragging] = useState(false)
  const dragRef = useRef(null)
  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY)
    const sync = () => setIsMobile(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  const clamp = useCallback(
    (next) => {
      const dock = dockRef.current
      if (!dock) return next
      const rect = dock.getBoundingClientRect()
      const applied = dragRef.current?.applied ?? offset
      // The seat is where the card sits with no shift at all
      const seatLeft = rect.left - applied.x
      const seatTop = rect.top - applied.y
      const minX = DRAG_MARGIN - seatLeft
      const maxX = window.innerWidth - DRAG_MARGIN - rect.width - seatLeft
      const minY = DRAG_MARGIN - seatTop
      const maxY = window.innerHeight - DRAG_MARGIN - rect.height - seatTop
      return {
        x: Math.min(Math.max(next.x, Math.min(minX, maxX)), Math.max(minX, maxX)),
        y: Math.min(Math.max(next.y, Math.min(minY, maxY)), Math.max(minY, maxY)),
      }
    },
    [offset]
  )

  // A window that shrinks, or a card that grows (expand after a drag to the top), pulls a card
  // that would fall off the edge back in. The card's own size is observed rather than the mode,
  // since the height animates and only the settled size says where the edges are.
  useEffect(() => {
    if (!enabled || isMobile) return undefined
    const dock = dockRef.current
    const reclamp = () => {
      if (dragRef.current) return
      const next = clamp(offset)
      if (next.x !== offset.x || next.y !== offset.y) setOffset(next)
    }
    reclamp()
    window.addEventListener('resize', reclamp)
    const observer = dock ? new ResizeObserver(reclamp) : null
    observer?.observe(dock)
    return () => {
      window.removeEventListener('resize', reclamp)
      observer?.disconnect()
    }
  }, [enabled, isMobile, offset, clamp, setOffset])

  const onPointerDown = (event) => {
    if (isMobile || event.button !== 0 || event.target.closest('button, a, dialog, [popover]')) return
    dragRef.current = { startX: event.clientX, startY: event.clientY, origin: offset, applied: offset }
    event.currentTarget.setPointerCapture(event.pointerId)
    setIsDragging(true)
  }

  const onPointerMove = (event) => {
    const drag = dragRef.current
    if (!drag) return
    const next = clamp({ x: drag.origin.x + event.clientX - drag.startX, y: drag.origin.y + event.clientY - drag.startY })
    drag.applied = next
    const dock = dockRef.current
    if (dock) dock.style.transform = `translate(${next.x}px, ${next.y}px)`
  }

  const endDrag = (event) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    setIsDragging(false)
    setOffset(drag.applied)
  }

  // Always set while draggable, so a drag that lands back on the seat still overwrites the
  // transform the pointer handler wrote straight to the element
  const dragStyle = enabled && !isMobile ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined

  return {
    dockRef,
    isDragging,
    dragStyle,
    isMobile,
    dragProps: isMobile || !enabled ? {} : { onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag },
  }
}

// Stands in for the room while the remembered wallet comes back
function RoomSkeleton() {
  return (
    <div className={styles.room}>
      <ChatSkeleton />
    </div>
  )
}

// A face inside the pill button: a link would nest an interactive element in another, so this
// is the one identity that renders as a bare picture
function PillFace({ wallet }) {
  const { profile } = useProfile(wallet)
  return <Avatar src={profile?.profileImage} size={30} alt="" title={profile?.name} className={styles.pill__face} />
}

function Room({
  active,
  searching = false,
  onCloseSearch,
  focusId = 0,
  me,
  token,
  chatMe,
  lastSeenId,
  markSeen,
  onSeen,
  onPresence,
  onSignIn,
  isSigningIn,
  onConnect,
  onModerated,
}) {
  const [messages, setMessages] = useState(null)
  const pageVisible = usePageVisible()
  const [hasOlder, setHasOlder] = useState(false)
  const [hasNewer, setHasNewer] = useState(false)
  const [isPaging, setIsPaging] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  const listRef = useRef(null)
  const serverTimeRef = useRef(null)
  const pagingRef = useRef(false)
  // Where the reader was when the room opened: the divider sits after this line. Until the room
  // is first opened here, reading on another device moves it along
  const [openedAtId, setOpenedAtId] = useState(lastSeenId)
  const [wasActive, setWasActive] = useState(active)
  if (active && !wasActive) setWasActive(true)
  if (!active && !wasActive && lastSeenId > openedAtId) setOpenedAtId(lastSeenId)
  const dividerRef = useRef(null)
  const [initialScrollDone, setInitialScrollDone] = useState(false)
  // Whether the last load was refused: an outage must not read as an empty room
  const [loadFailed, setLoadFailed] = useState(false)
  // Everyone else with something half-written, from the room's own poll
  const [typists, setTypists] = useState([])
  // Reads carry the token for the reader-owned reaction flags without re-running on sign-in
  const tokenRef = useRef(token)
  useEffect(() => {
    tokenRef.current = token
  }, [token])
  const contentRef = useRef(null)
  const composerRef = useRef(null)
  // Where the reader was, tracked on every scroll: a hidden element reads 0, so it cannot be
  // asked at the moment the card closes
  const savedScrollRef = useRef(0)
  // Whether the view follows the newest line: true while the reader sits at the bottom
  const stickRef = useRef(true)

  const isLoaded = messages !== null
  const minId = messages?.length ? numericId(messages[0]) : 0
  // The newest settled line: a pending one must not reset the poll cursor or the seen mark to 0
  const maxId = messages?.length ? numericId(messages.findLast((message) => typeof message.id === 'number') ?? messages[0]) : 0

  const applyRemoved = useCallback((removed) => {
    if (!removed?.length) return
    const gone = new Set(removed)
    setMessages((current) => (current ?? []).filter((message) => !gone.has(message.id)))
  }, [])

  // Who is around rides on every paged read; the header upstairs shows it
  const applyPresence = useCallback(
    (data) => {
      if (data?.online) onPresence({ wallets: data.online, count: data.onlineCount ?? data.online.length })
      if (data?.typing) setTypists(data.typing)
    },
    [onPresence]
  )

  const applyEdited = useCallback((edited) => {
    if (!edited?.length) return
    const byId = new Map(edited.map((message) => [message.id, message]))
    setMessages((current) => (current ?? []).map((message) => byId.get(message.id) ?? message))
  }, [])

  const applyViews = useCallback((views) => {
    if (!views) return
    setMessages((current) => {
      if (!current?.some((message) => message.id in views && views[message.id] !== message.views)) return current
      return current.map((message) => (message.id in views && views[message.id] !== message.views ? { ...message, views: views[message.id] } : message))
    })
  }, [])

  // Initial window: always the newest page. Opening around the last seen line left a reader
  // with a long backlog parked mid-history behind the Latest button; the divider still marks
  // where they left off whenever that line falls inside this page
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const page = await fetchRoomMessages({ token: tokenRef.current })
        if (cancelled) return
        serverTimeRef.current = page.serverTime
        applyPresence(page)
        setMessages(page.messages)
        setHasOlder(page.hasMore)
        setHasNewer(false)
      } catch {
        // The live-edge poll keeps asking, so the room recovers on its own once the server does
        if (!cancelled) {
          setLoadFailed(true)
          setMessages([])
        }
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [applyPresence])

  // First paint of the window: rest on the newest line and follow it from there
  useEffect(() => {
    if (!isLoaded || !active || initialScrollDone) return
    const list = listRef.current
    if (!list) return
    stickRef.current = true
    list.scrollTop = list.scrollHeight
    setInitialScrollDone(true)
  }, [isLoaded, active, initialScrollDone])

  // Polling only at the live edge; a reader still catching up loads forward by scrolling
  useEffect(() => {
    if (!isLoaded || hasNewer || !active || !pageVisible) return undefined
    let cancelled = false
    const tick = async () => {
      try {
        const data = await fetchRoomMessages({ token: tokenRef.current, after: maxId, deletedSince: serverTimeRef.current })
        if (cancelled) return
        serverTimeRef.current = data.serverTime
        applyPresence(data)
        setLoadFailed(false)
        applyRemoved(data.removed)
        applyEdited(data.edited)
        if (data.messages.length) setMessages((current) => mergeSorted(current ?? [], data.messages))
        if (data.messages.some((message) => !sameAddress(message.sender, me))) playCue('receive')
        applyViews(data.views)
        if (data.hasMore) {
          // More landed than one page holds (the card sat closed through a busy stretch). A
          // reader at the bottom skips straight to the newest page instead of being parked
          // behind Latest; one scrolled up into history keeps their place
          if (stickRef.current) {
            const latest = await fetchRoomMessages({ token: tokenRef.current })
            if (cancelled) return
            serverTimeRef.current = latest.serverTime
            setMessages(latest.messages)
            setHasOlder(latest.hasMore)
          } else {
            setHasNewer(true)
          }
        }
      } catch {
        /* The next tick tries again */
      }
    }
    if (maxId > 0) tick()
    const timer = setInterval(tick, POLL_LIVE_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [isLoaded, hasNewer, maxId, active, pageVisible, me, applyRemoved, applyEdited, applyPresence, applyViews])

  // A line counts as viewed once most of it has been on screen with the card open and the tab
  // in front; each line is sent once per page, and the server counts each reader once
  const viewedRef = useRef(new Set())
  const viewQueueRef = useRef(new Set())
  const viewTimerRef = useRef(0)
  const meRef = useRef(me)
  useEffect(() => {
    meRef.current = me
  }, [me])
  const flushViews = useCallback(() => {
    viewTimerRef.current = 0
    const ids = [...viewQueueRef.current]
    viewQueueRef.current.clear()
    if (!ids.length) return
    let viewer = meRef.current
    try {
      viewer = getViewerId(meRef.current)
    } catch {
      /* storage blocked: a guest cannot be told apart from the next one, so only wallets count */
    }
    if (!viewer) return
    recordLineViews(tokenRef.current, ids, viewer).catch(() => {
      for (const id of ids) viewedRef.current.delete(id)
    })
  }, [])
  useEffect(() => {
    const list = listRef.current
    const content = contentRef.current
    if (!isLoaded || !active || !pageVisible || !list || !content) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = Number(entry.target.dataset.lineId)
          if (!entry.isIntersecting || !Number.isInteger(id) || id <= 0 || viewedRef.current.has(id)) continue
          viewedRef.current.add(id)
          viewQueueRef.current.add(id)
        }
        if (viewQueueRef.current.size && !viewTimerRef.current) viewTimerRef.current = window.setTimeout(flushViews, VIEW_FLUSH_MS)
      },
      { root: list, threshold: 0.6 }
    )
    content.querySelectorAll('[data-line-id]').forEach((line) => observer.observe(line))
    return () => observer.disconnect()
  }, [isLoaded, active, pageVisible, messages, flushViews])
  // Whatever is still queued goes out when the room goes away
  useEffect(
    () => () => {
      if (viewTimerRef.current) window.clearTimeout(viewTimerRef.current)
      flushViews()
    },
    [flushViews]
  )

  // Following the newest line while the reader sits at the bottom
  useEffect(() => {
    const list = listRef.current
    if (list && active && stickRef.current && initialScrollDone) list.scrollTop = list.scrollHeight
  }, [maxId, active, initialScrollDone])

  // A GIF or a face that finishes loading grows the content under the reader, and a draft that
  // grows a line shrinks the room over it; while they sit at the bottom the view stays pinned there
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

  // Reopening always lands on the newest line; an unread mention wins, so the card opens on
  // the line that called them
  useEffect(() => {
    if (!active || !initialScrollDone) return undefined
    const frame = requestAnimationFrame(() => {
      const list = listRef.current
      if (!list) return
      const mentioned = focusId > 0 ? list.querySelector(`[data-line-id="${focusId}"]`) : null
      if (mentioned) {
        stickRef.current = false
        list.scrollTop = Math.max(0, mentioned.offsetTop - list.offsetTop - 48)
        return
      }
      stickRef.current = true
      list.scrollTop = list.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [active, initialScrollDone, focusId])

  // What the reader has scrolled to the bottom of has been seen
  useEffect(() => {
    if (active && atBottom && !hasNewer && maxId > 0) {
      markSeen(maxId)
      onSeen()
    }
  }, [active, atBottom, hasNewer, maxId, markSeen, onSeen])

  const loadOlder = useCallback(async () => {
    if (pagingRef.current || !hasOlder || !minId) return
    pagingRef.current = true
    setIsPaging(true)
    const list = listRef.current
    const heightBefore = list?.scrollHeight ?? 0
    try {
      const page = await fetchRoomMessages({ token: tokenRef.current, before: minId })
      setMessages((current) => mergeSorted(current ?? [], page.messages))
      setHasOlder(page.hasMore)
      // Keep the line the reader was on where it was while the older page lands above it
      requestAnimationFrame(() => {
        if (list) list.scrollTop += list.scrollHeight - heightBefore
      })
    } catch {
      /* Scrolling again retries */
    } finally {
      pagingRef.current = false
      setIsPaging(false)
    }
  }, [hasOlder, minId])

  const loadNewer = useCallback(async () => {
    if (pagingRef.current || !hasNewer || !maxId) return
    pagingRef.current = true
    setIsPaging(true)
    try {
      const page = await fetchRoomMessages({ token: tokenRef.current, after: maxId, deletedSince: serverTimeRef.current })
      serverTimeRef.current = page.serverTime
      applyRemoved(page.removed)
      applyEdited(page.edited)
      setMessages((current) => mergeSorted(current ?? [], page.messages))
      setHasNewer(page.hasMore)
    } catch {
      /* Scrolling again retries */
    } finally {
      pagingRef.current = false
      setIsPaging(false)
    }
  }, [hasNewer, maxId, applyRemoved, applyEdited])

  const onScroll = () => {
    const list = listRef.current
    if (!list) return
    // Hidden behind search, the list reads 0 and must not count as the reader scrolling up
    if (!active || searching) return
    // Only the reader moving up lets go of the bottom: a line landing under them, or a pin whose
    // scroll event arrives after more content did, leaves the view short of it without moving it up
    const movedUp = list.scrollTop < savedScrollRef.current
    savedScrollRef.current = list.scrollTop
    const fromBottom = list.scrollHeight - list.scrollTop - list.clientHeight
    const bottom = fromBottom < 40
    if (bottom) stickRef.current = !hasNewer
    else if (movedUp) stickRef.current = false
    // Still following, the content observer pins it again before the next paint
    setAtBottom(bottom || stickRef.current)
    if (list.scrollTop < EDGE_PX) loadOlder()
    if (fromBottom < EDGE_PX) loadNewer()
  }

  const jumpToLatest = async () => {
    try {
      const page = await fetchRoomMessages({ token: tokenRef.current })
      serverTimeRef.current = page.serverTime
      setMessages(page.messages)
      setHasOlder(page.hasMore)
      setHasNewer(false)
      stickRef.current = true
      requestAnimationFrame(() => {
        const list = listRef.current
        if (list) list.scrollTop = list.scrollHeight
      })
    } catch (error) {
      toast(error?.message || 'Could not load the latest messages', 'error')
    }
  }

  // The line the next send answers, picked from a line's menu
  const [replyTarget, setReplyTarget] = useState(null)
  // The picture opened at full size
  const [viewed, setViewed] = useState(null)

  // A sent picture keeps showing the copy on this device until the proxy has its own ready,
  // so the line never blanks while the first encode is made
  const settlePreview = (id, file, localUrl) => {
    const swap = () => {
      setMessages((current) =>
        (current ?? []).map((message) => (message.id === id && message.file?.localUrl === localUrl ? { ...message, file } : message))
      )
      // Let the swapped source paint before the local copy goes
      setTimeout(() => URL.revokeObjectURL(localUrl), 1_000)
    }
    const preload = new Image()
    preload.onload = swap
    preload.onerror = swap
    preload.src = imageThumbUrl(file)
  }

  const send = async ({ body = '', gif = null, attachment = null }) => {
    if ((!body && !gif && !attachment) || !token) return false
    const tempId = `pending-${Date.now()}-${attachment?.key ?? ''}`
    const previousTarget = replyTarget
    const quoted = replyTarget
      ? {
          id: replyTarget.id,
          sender: replyTarget.sender,
          body: replyTarget.body,
          gif: replyTarget.gif ?? null,
          file: replyTarget.file ? { name: replyTarget.file.name, image: replyTarget.file.image, voice: replyTarget.file.voice } : null,
          deleted: false,
        }
      : null
    const isVoice = attachment?.kind === 'voice'
    const voiceMeta = isVoice ? { durationMs: attachment.durationMs, waveform: attachment.waveform } : null
    const staged = attachment
      ? {
          cid: null,
          localUrl: attachment.previewUrl,
          name: attachment.name,
          mime: attachment.mime,
          size: attachment.size,
          width: attachment.width,
          height: attachment.height,
          image: attachment.kind === 'image',
          voice: isVoice,
          ...voiceMeta,
        }
      : null
    const pending = {
      id: tempId,
      sender: me,
      kind: attachment ? attachment.kind : gif ? 'gif' : 'text',
      body,
      gif,
      file: staged,
      replyTo: quoted,
      createdAt: new Date().toISOString(),
      pending: true,
    }
    stickRef.current = true
    setMessages((current) => [...(current ?? []), pending])
    setReplyTarget(null)
    try {
      const uploaded = attachment ? await attachment.ready : null
      const file = uploaded
        ? {
            kind: attachment.kind,
            cid: uploaded.cid,
            name: attachment.name,
            mime: attachment.mime,
            size: attachment.size,
            width: uploaded.width,
            height: uploaded.height,
            ...voiceMeta,
          }
        : null
      const data = await sendRoomMessage(token, { body, gif, file, replyTo: quoted?.id ?? null })
      // A sent recording keeps playing from this device's copy, so the sender never waits on a gateway
      const local = staged?.localUrl && data.message.file ? { file: { ...data.message.file, localUrl: staged.localUrl } } : null
      // The sent line keeps the pending line's key, so its clock turns into the check in place
      setMessages((current) => {
        const rest = (current ?? []).filter((message) => message.id !== tempId)
        return rest.some((message) => message.id === data.message.id)
          ? rest.map((message) => (message.id === data.message.id ? { ...message, ...local, clientKey: tempId } : message))
          : mergeSorted(rest, [{ ...data.message, ...local, clientKey: tempId }])
      })
      if (local && staged.image) settlePreview(data.message.id, data.message.file, staged.localUrl)
      return true
    } catch (error) {
      setMessages((current) => (current ?? []).filter((message) => message.id !== tempId))
      setReplyTarget(previousTarget)
      // A token the server no longer honours is dropped, and the sign-in button comes back
      if (isChatUnauthorized(error)) clearChatToken(me)
      else toast(error?.message || 'Could not send the message', 'error')
      if (error?.status === 403) onModerated()
      return false
    }
  }

  // One emoji on one line, flipped at once and settled by what the server sends back
  const reactLine = async (id, emoji) => {
    let previous = null
    setMessages((current) =>
      (current ?? []).map((message) => {
        if (message.id !== id) return message
        previous = message.reactions ?? []
        const existing = previous.find((reaction) => reaction.emoji === emoji)
        let next
        // The names travel with the count, so the hover list is right before the server answers
        if (existing?.mine) {
          next = previous
            .map((reaction) =>
              reaction.emoji === emoji
                ? {
                    ...reaction,
                    count: reaction.count - 1,
                    mine: false,
                    by: (reaction.by ?? []).filter((wallet) => !sameAddress(wallet, me)),
                  }
                : reaction
            )
            .filter((reaction) => reaction.count > 0)
        } else if (existing) {
          next = previous.map((reaction) =>
            reaction.emoji === emoji ? { ...reaction, count: reaction.count + 1, mine: true, by: [...(reaction.by ?? []), me] } : reaction
          )
        } else {
          next = [...previous, { emoji, count: 1, mine: true, by: [me] }].sort(
            (a, b) => REACTIONS.indexOf(a.emoji) - REACTIONS.indexOf(b.emoji)
          )
        }
        return { ...message, reactions: next }
      })
    )
    try {
      const data = await toggleReaction(token, id, emoji)
      setMessages((current) => (current ?? []).map((message) => (message.id === id ? { ...message, reactions: data.reactions } : message)))
    } catch (error) {
      setMessages((current) => (current ?? []).map((message) => (message.id === id ? { ...message, reactions: previous ?? [] } : message)))
      if (isChatUnauthorized(error)) clearChatToken(me)
      else toast(error?.message || 'Could not react', 'error')
    }
  }

  // A line picked from a quote or from search is scrolled to and lit. One outside the loaded
  // window brings the page around it first, the way the room opens on the last line read
  const [foundId, setFoundId] = useState(0)
  const revealRef = useRef(IDLE_REVEAL)
  const [revealTick, setRevealTick] = useState(0)
  const jumpToLine = (id) => {
    revealRef.current = { id, state: 'idle' }
    setRevealTick((tick) => tick + 1)
  }

  // Closing search without picking a line puts the reader back where they were. Declared before
  // the reveal below, so a picked line is still pending when this runs and wins over it
  useEffect(() => {
    if (searching || !initialScrollDone || revealRef.current.id) return
    const list = listRef.current
    if (list) list.scrollTop = stickRef.current ? list.scrollHeight : savedScrollRef.current
  }, [searching, initialScrollDone])

  useEffect(() => {
    const pending = revealRef.current
    const list = listRef.current
    if (!pending.id || pending.state === 'loading' || searching || !list) return
    const target = list.querySelector(`[data-line-id="${pending.id}"]`)
    if (target) {
      revealRef.current = IDLE_REVEAL
      stickRef.current = false
      list.scrollTop = Math.max(0, target.offsetTop - list.offsetTop - 48)
      savedScrollRef.current = list.scrollTop
      setFoundId(pending.id)
      return
    }
    if (pending.state === 'loaded') {
      revealRef.current = IDLE_REVEAL
      toast('That message is no longer in the chat')
      return
    }
    pending.state = 'loading'
    Promise.all([
      fetchRoomMessages({ token: tokenRef.current, before: pending.id + 1 }),
      fetchRoomMessages({ token: tokenRef.current, after: pending.id }),
    ])
      .then(([olderPage, newerPage]) => {
        if (revealRef.current !== pending) return
        pending.state = 'loaded'
        serverTimeRef.current = newerPage.serverTime
        stickRef.current = false
        setMessages(mergeSorted(olderPage.messages, newerPage.messages))
        setHasOlder(olderPage.hasMore)
        setHasNewer(newerPage.hasMore)
      })
      .catch(() => {
        if (revealRef.current !== pending) return
        revealRef.current = IDLE_REVEAL
        toast('Could not load that message', 'error')
      })
  }, [messages, searching, revealTick])
  useEffect(() => {
    if (!foundId) return undefined
    const timer = setTimeout(() => setFoundId(0), FOUND_FLASH_MS)
    return () => clearTimeout(timer)
  }, [foundId])

  // A line of the reader's own: rewritten in place, or taken back
  const [editingId, setEditingId] = useState(null)
  const stopEditing = () => {
    setEditingId(null)
    composerRef.current?.focus()
  }
  // The last thing the reader said here, for the up arrow in an empty box
  const editLast = () => {
    const own = (messages ?? []).findLast((message) => typeof message.id === 'number' && !message.file?.voice && sameAddress(message.sender, me))
    if (!own) return false
    setEditingId(own.id)
    return true
  }
  const saveEdit = async (id, text) => {
    try {
      const data = await editRoomMessage(token, id, text)
      applyEdited([data.message])
      stopEditing()
    } catch (error) {
      if (isChatUnauthorized(error)) clearChatToken(me)
      else toast(error?.message || 'Could not edit the message', 'error')
    }
  }
  const deleteOwn = async (id) => {
    try {
      await deleteRoomMessage(token, id)
      applyRemoved([id])
    } catch (error) {
      if (isChatUnauthorized(error)) clearChatToken(me)
      else toast(error?.message || 'Could not delete the message', 'error')
    }
  }

  const moderate = async (payload, done) => {
    try {
      const result = await moderateChat(token, payload)
      done?.(result)
      onModerated()
    } catch (error) {
      toast(error?.message || 'Moderation action failed', 'error')
    }
  }

  const showJump = (hasNewer || !atBottom) && !searching
  // What came in under a reader who has scrolled up
  const missed = showJump ? (messages ?? []).filter((message) => numericId(message) > lastSeenId && !sameAddress(message.sender, me)).length : 0

  return (
    <>
      {searching && (
        <ChatSearch
          onClose={onCloseSearch}
          onPick={(id) => {
            jumpToLine(id)
            onCloseSearch()
          }}
        />
      )}
      {/* Hidden rather than unmounted behind search, so the loaded window and its place survive */}
      <div className={styles.room} ref={listRef} onScroll={onScroll} hidden={searching} role="log" aria-live="off" aria-label="Messages in the chat">
        <div className={styles.room__content} ref={contentRef}>
          {messages === null ? (
            <ChatSkeleton />
          ) : (
            <>
              {hasOlder && <EarlierButton isLoading={isPaging} onClick={loadOlder} />}
              {messages.length === 0 &&
                (loadFailed ? (
                  <ChatGate icon={WarningCircleIcon} title="The chat could not be loaded">
                    Trying again…
                  </ChatGate>
                ) : (
                  <ChatGate icon={ChatsCircleIcon} title="Nobody has said anything yet">
                    Everyone on Hup can read what is written here. Be the first.
                  </ChatGate>
                ))}
              {groupRuns(messages, openedAtId).map((run) => (
                <ChatRun
                  key={run.key}
                  run={run}
                  me={me}
                  chatMe={chatMe}
                  dividerRef={run.divider ? dividerRef : null}
                  foundId={foundId}
                  onModerate={moderate}
                  onRemoved={(id) => applyRemoved([id])}
                  editingId={editingId}
                  onEdit={setEditingId}
                  onSaveEdit={saveEdit}
                  onCancelEdit={stopEditing}
                  onDeleteOwn={deleteOwn}
                  onReply={token ? setReplyTarget : null}
                  onReact={token ? reactLine : null}
                  onJump={jumpToLine}
                  onOpenImage={setViewed}
                />
              ))}
              {hasNewer && <EarlierButton isLoading={isPaging} label="Show newer messages" onClick={loadNewer} />}
            </>
          )}
        </div>
      </div>

      <LineStatusReader lines={messages} me={me} active={active && pageVisible && !searching} />

      {typists.length > 0 && !searching && (
        <div className={styles.typing}>
          <span className={styles.typing__faces}>
            {typists.map((wallet) => (
              <Profile key={wallet} creator={wallet} variant="imageOnly" size={18} hoverCard={false} fingerprint={false} />
            ))}
          </span>
          <span className={styles.typing__label}>{typists.length === 1 ? 'is typing…' : 'are typing…'}</span>
        </div>
      )}

      {showJump && messages?.length > 0 && <JumpButton count={missed} hasMore={hasNewer} onClick={jumpToLatest} />}

      {!me ? (
        <RoomGate text="Connect a wallet to join in" action="Connect" onClick={onConnect} />
      ) : !token ? (
        <RoomGate
          text={isSigningIn ? 'Confirm the sign-in in your wallet' : 'Sign in with your wallet to write here'}
          action="Sign in"
          onClick={onSignIn}
          disabled={isSigningIn}
        />
      ) : chatMe?.bannedUntil ? (
        <RoomGate
          text={`You can write here again on ${stampDate.format(new Date(chatMe.bannedUntil))}`}
          detail={chatMe.banReason ? `Banned for: ${chatMe.banReason}` : 'A moderator banned you until then'}
        />
      ) : (
        <Composer
          ref={composerRef}
          onSend={send}
          viewer={me}
          onTyping={token ? (on) => reportTyping(token, on).catch(() => {}) : null}
          replyTo={replyTarget}
          onCancelReply={() => setReplyTarget(null)}
          placeholder="Message everyone"
          onEditLast={editLast}
        />
      )}

      <ImageViewer image={viewed} onClose={() => setViewed(null)} />
    </>
  )
}

// Where the composer would be, in its shape, for a reader who cannot write here yet
function RoomGate({ text, detail = null, action = null, onClick, disabled = false }) {
  return (
    <div className={styles.gate}>
      <div className={styles.gate__box}>
        <p className={styles.gate__text}>
          {text}
          {detail && <span className={styles.gate__detail}>{detail}</span>}
        </p>
        {action && (
          <button type="button" className={styles.gate__button} onClick={onClick} disabled={disabled}>
            {action}
          </button>
        )}
      </div>
    </div>
  )
}

// More of the conversation, for whoever does not get there by scrolling, which loads it too
function EarlierButton({ isLoading, label = 'Show earlier messages', onClick }) {
  return (
    <div className={styles.room__notice}>
      {isLoading ? (
        <>
          <Spinner size={16} color="currentColor" /> Loading messages…
        </>
      ) : (
        <button type="button" className={styles.room__more} onClick={onClick}>
          {label}
        </button>
      )}
    </div>
  )
}

/** Back down to the newest line, saying how many came in meanwhile. */
function JumpButton({ count = 0, hasMore = false, onClick }) {
  return (
    <Rise as="button" type="button" className={styles.jump} onClick={onClick}>
      <ArrowDownIcon size={14} weight="bold" aria-hidden="true" />
      {count > 0 ? `${compactCount.format(count)}${hasMore ? '+' : ''} new` : 'Latest'}
    </Rise>
  )
}

/**
 * Says a new line out loud, once, to a reader who cannot see it land. The list itself stays quiet:
 * older pages, edits and "seen by" counts change it all the time. `lines` is null until loaded.
 */
function LineStatusReader({ lines, me, active }) {
  const { cache } = useSWRConfig()
  const newestRef = useRef(null)
  const [text, setText] = useState('')
  useEffect(() => {
    if (!lines) return
    const newest = Math.max(0, ...lines.map(numericId))
    const known = newestRef.current
    newestRef.current = Math.max(known ?? 0, newest)
    if (known === null || !active || newest <= known) return
    const arrived = lines.filter((line) => numericId(line) > known && !sameAddress(line.sender, me))
    if (!arrived.length) return
    const last = arrived[arrived.length - 1]
    setText(arrived.length > 1 ? `${arrived.length} new messages` : `${profileDisplayName(readCachedProfile(cache, last.sender), last.sender)}: ${quoteText(last)}`)
  }, [lines, me, active, cache])
  return (
    <p className={styles.spoken} role="status">
      {text}
    </p>
  )
}

// "Yesterday 6:52 PM" where a new day starts, the time alone after a pause within one
function RunStamp({ at, isNewDay }) {
  const now = useChatClock()
  if (!Number.isFinite(at)) return null
  return (
    <time className={styles.stamp} dir="auto" dateTime={new Date(at).toISOString()} title={stampDate.format(new Date(at))}>
      {isNewDay && <span className={styles.stamp__day}>{chatDay(at, now)}</span>}
      {chatClock(at)}
    </time>
  )
}

/** `personal` for a conversation of two, where whose line it is shows from its side of the card. */
function ChatRun({
  run,
  personal = false,
  me,
  chatMe,
  dividerRef,
  foundId,
  onModerate,
  onRemoved,
  editingId,
  onEdit,
  onSaveEdit,
  onCancelEdit,
  onDeleteOwn,
  onReply,
  onReact,
  onJump,
  onOpenImage,
}) {
  const mine = sameAddress(run.sender, me)
  const named = !mine && !personal
  const first = run.messages[0]
  const isModerator = first.senderRole === 'moderator'

  return (
    <>
      {run.stamp && <RunStamp at={parseChatTime(first.createdAt)} isNewDay={run.stamp === 'day'} />}
      {dividerRef && (
        <div className={styles.divider} ref={dividerRef} role="separator" aria-label="New messages">
          <span>New messages</span>
        </div>
      )}
      <section className={clsx(styles.run, mine ? styles['run--mine'] : styles['run--theirs'])}>
        {/* The face column spans the whole run and sticks to the bottom of the scroll area, so
            it stays in view however long the run is */}
        {named && (
          <div className={styles.run__face}>
            <Profile creator={run.sender} variant="imageOnly" size={28} hoverCard={false} fingerprint={false} />
          </div>
        )}
        <div className={styles.run__stack}>
          {named && (
            <div className={styles.run__name}>
              <Profile
                creator={run.sender}
                variant="fullWithoutTime"
                size={16}
                hoverCard={false}
                fingerprint={false}
                className={styles.run__profile}
              />
              {isModerator && (
                <span className={styles.run__mod} title="Moderator">
                  <ShieldCheckIcon size={12} weight="fill" />
                  Mod
                </span>
              )}
            </div>
          )}
          {run.messages.map((message, index) => (
            <ChatLine
              key={message.clientKey ?? message.id}
              message={message}
              last={index === run.messages.length - 1}
              found={foundId === message.id}
              mine={mine}
              me={me}
              chatMe={chatMe}
              isModerator={isModerator}
              onModerate={onModerate}
              onRemoved={onRemoved}
              editing={editingId === message.id}
              onEdit={onEdit}
              onSaveEdit={onSaveEdit}
              onCancelEdit={onCancelEdit}
              onDeleteOwn={onDeleteOwn}
              onReply={onReply}
              onReact={onReact}
              onJump={onJump}
              onOpenImage={onOpenImage}
            />
          ))}
        </div>
      </section>
    </>
  )
}

function ChatLine({
  message,
  last,
  found = false,
  mine,
  me,
  chatMe,
  isModerator,
  editing,
  onEdit,
  onSaveEdit,
  onCancelEdit,
  onDeleteOwn,
  onReply,
  onReact,
  onJump,
  onOpenImage,
  onModerate,
  onRemoved,
}) {
  const settled = !message.pending && typeof message.id === 'number'
  const picture = message.file?.image ? message.file : null
  const sticker = stickerFromBody(message.body)
  const caption = stickerCaption(message.body)
  const voice = message.file?.voice ? message.file : null
  const attached = message.file && !picture && !voice ? message.file : null
  const isMedia = Boolean(message.gif || picture)
  const canOwn = mine && settled
  const canModerateLine = Boolean(chatMe?.canModerate) && !mine && settled
  const words = caption ? toEditable(caption).text : ''
  const hasMenu = settled && Boolean(words || onReply || onReact || canOwn || canModerateLine)
  const when = message.pending ? 'Sending…' : stampDate.format(new Date(parseChatTime(message.createdAt)))
  // Only a line typed here rises in; history and polled lines are already in place
  const [arrived] = useState(Boolean(message.pending))
  const Root = arrived ? Rise : 'div'

  return (
    <Root
      className={clsx(styles.line, isMedia && styles['line--media'], editing && styles['line--editing'], found && styles['line--found'])}
      data-line-id={message.id}
    >
      {!editing && message.replyTo && <Quote reply={message.replyTo} onJump={onJump} />}
      {editing ? (
        <LineEditor body={message.body} onSave={(text) => onSaveEdit(message.id, text)} onCancel={onCancelEdit} />
      ) : (
        <div className={styles.line__body}>
          {message.gif && (
            <span className={styles.line__media}>
              <button
                type="button"
                className={styles.line__open}
                onClick={() => onOpenImage({ src: message.gif, alt: 'GIF' })}
                aria-label="Open the GIF at full size"
              >
                {/* A Giphy CDN URL straight from the picker: the optimizer would only re-fetch it */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.line__gif} src={message.gif} alt="GIF" loading="lazy" title={when} />
              </button>
            </span>
          )}
          {picture && (
            <span className={styles.line__media}>
              <button
                type="button"
                className={styles.line__open}
                onClick={() =>
                  onOpenImage({
                    src: imageFullUrl(picture),
                    name: picture.name,
                    href: picture.cid ? chatFileUrl(picture.cid, picture.name) : null,
                  })
                }
                aria-label={`Open ${picture.name} at full size`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className={styles.line__image}
                  src={imageThumbUrl(picture)}
                  alt={picture.name}
                  loading="lazy"
                  title={when}
                  style={imageBoxStyle(picture)}
                />
              </button>
            </span>
          )}
          {voice && (
            <div className={clsx(styles.bubble, styles['bubble--voice'])} title={when}>
              <VoiceMessage src={voiceSources(voice)} duration={voice.durationMs / 1000} waveform={voice.waveform} />
            </div>
          )}
          {attached && <FileChip file={attached} title={when} />}
          {sticker && !caption && <AnimatedSticker sticker={sticker} />}
          {caption && (
            <p className={clsx(styles.bubble, (isMedia || attached || voice) && styles['bubble--caption'])} title={when}>
              {chatParagraphs(caption).map((parts, row) => (
                <span key={row} className={styles.bubble__paragraph}>
                  {row === 0 && sticker && <AnimatedSticker sticker={sticker} inline />}
                  {parts.map((part, index) =>
                    part.type === 'link' ? (
                      <a key={index} href={part.value} target="_blank" rel="nofollow noopener noreferrer" className={styles.bubble__link}>
                        {part.value}
                      </a>
                    ) : part.type === 'mention' ? (
                      <Link
                        key={index}
                        href={`/${part.address}`}
                        prefetch={false}
                        className={clsx(styles.bubble__mention, sameAddress(part.address, me) && styles['bubble__mention--me'])}
                      >
                        @{part.label}
                      </Link>
                    ) : (
                      <span key={index}>{part.value}</span>
                    )
                  )}
                </span>
              ))}
            </p>
          )}
        </div>
      )}
      {!editing && message.reactions?.length > 0 && (
        <div className={styles.reactions}>
          {message.reactions.map((reaction) => (
            <ReactionChip
              key={reaction.emoji}
              reaction={reaction}
              onReact={onReact && settled ? () => onReact(message.id, reaction.emoji) : null}
            />
          ))}
        </div>
      )}
      {!editing && (last || message.editedAt) && <LineStatus message={message} mine={mine} last={last} />}
      {hasMenu && !editing && (
        <div className={styles.line__tools}>
          {onReply && (
            // A shortcut for the pointer; the keyboard and touch find it in the menu
            <button
              type="button"
              tabIndex={-1}
              className={clsx(styles.line__tool, styles['line__tool--reply'])}
              onClick={() => onReply(message)}
              aria-label="Reply"
              title="Reply"
            >
              <ArrowBendUpLeftIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          )}
          <LineMenu
            className={styles.line__tool}
            message={message}
            text={words}
            mine={mine}
            isModerator={isModerator}
            chatMe={chatMe}
            onReply={onReply}
            onReact={onReact}
            onEdit={canOwn && !voice ? onEdit : null}
            onDelete={canOwn ? onDeleteOwn : null}
            onModerate={onModerate}
            onRemoved={onRemoved}
          />
        </div>
      )}
    </Root>
  )
}

/**
 * Under a run's last bubble: who has seen it and how long ago. The sender never counts as a
 * viewer, so "Not seen yet" means nobody else has. An edited line says so wherever it sits.
 */
function LineStatus({ message, mine, last }) {
  const now = useChatClock()
  const sentAt = parseChatTime(message.createdAt)
  // A private line carries no view count at all: who has read it is not something the server knows
  const seen = message.views == null ? null : message.views > 0 ? `Seen by ${viewCount.format(message.views)}` : mine ? 'Not seen yet' : null
  const ago = now - sentAt < JUST_NOW_MS ? 'now' : toRelativeTime(message.createdAt)
  const label = (
    <span className={styles.status__parts}>
      {message.editedAt && <span className={styles.status__part}>Edited</span>}
      {last && seen && <span className={styles.status__part}>{seen}</span>}
      {last && (
        <time className={styles.status__part} dateTime={new Date(sentAt).toISOString()} title={stampDate.format(new Date(sentAt))}>
          {ago}
        </time>
      )}
    </span>
  )

  return (
    <div className={styles.status}>
      {mine ? (
        <Morph
          active={!message.pending}
          off={
            <span className={styles.status__parts}>
              <MessageLoader />
              Sending…
            </span>
          }
          on={label}
        />
      ) : (
        label
      )}
    </div>
  )
}

// A video opened in its bubble. It stops when nobody can see it: the room stays mounted while minimized
function ChatVideo({ file, src = null, onFail }) {
  const videoRef = useRef(null)
  const [box, setBox] = useState(VIDEO_BOX_PENDING)
  // A private video is handed over already opened; a public one streams from the gateways
  const sources = src ? [src] : resolveIPFSStreamUrls(`ipfs://${file.cid}`)
  // A dead last source and the player's own error can both report the one failure
  const failedRef = useRef(false)
  const fail = () => {
    if (failedRef.current) return
    failedRef.current = true
    onFail()
  }

  useEffect(() => {
    const video = videoRef.current
    if (!video) return undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && !document.fullscreenElement) video.pause()
    })
    observer.observe(video)
    return () => observer.disconnect()
  }, [])

  return (
    <video
      ref={videoRef}
      className={styles.file__video}
      style={box}
      controls
      autoPlay
      playsInline
      aria-label={file.name}
      onError={fail}
      onLoadedMetadata={(event) => {
        const { videoWidth: width, videoHeight: height } = event.currentTarget
        // Sound and no picture is a codec this browser lacks, as Chrome with an iPhone's HEVC
        if (!width || !height) fail()
        else setBox(imageBoxStyle({ width, height }))
      }}
    >
      {/* The browser moves on to the next <source> when one fails to load */}
      {sources.map((source, index) => (
        <source key={source} src={source} onError={index === sources.length - 1 ? fail : undefined} />
      ))}
    </video>
  )
}

// A file as a bubble: its name and size, and a tap away from the download once it is pinned.
// A video plays in the bubble first: a browser that cannot show its format as a page only
// downloads it, and a framed room may get no tab at all
function FileChip({ file, title }) {
  const [player, setPlayer] = useState('idle')
  // A private video is sealed where it is stored: `file.open` fetches and opens it, then it plays here
  const [opened, setOpened] = useState(null)
  const canPlay = Boolean(file.cid || file.open) && file.mime?.startsWith('video/') && player !== 'failed'
  const play = async () => {
    if (!file.open) return setPlayer('open')
    setPlayer('opening')
    try {
      setOpened(await file.open())
      setPlayer('open')
    } catch {
      setPlayer('idle')
      toast(`${file.name} could not be opened`, 'error')
    }
  }
  const Icon = canPlay ? (player === 'open' ? DownloadSimpleIcon : PlayIcon) : FileIcon
  const body = (
    <>
      <span className={styles.file__icon}>
        <Icon size={22} weight={Icon === PlayIcon ? 'fill' : 'regular'} />
      </span>
      <span className={styles.file__text}>
        <span className={styles.file__name}>{file.name}</span>
        <span className={styles.file__size}>{formatBytes(file.size)}</span>
      </span>
    </>
  )
  const fail = () => {
    setPlayer('failed')
    toast(`${file.name} can't be played in this browser. Tap it to download`, 'error')
  }
  return (
    <div className={clsx(styles.bubble, styles.file)} title={title}>
      {canPlay && player === 'open' && <ChatVideo file={file} src={opened} onFail={fail} />}
      {canPlay && (player === 'idle' || player === 'opening') ? (
        <button
          type="button"
          className={clsx(styles.file__link, styles['file__link--play'])}
          onClick={play}
          disabled={player === 'opening'}
          aria-label={`Play ${file.name}`}
        >
          {body}
        </button>
      ) : file.download ? (
        // A private file is sealed where it is pinned: it is opened here, then saved
        <button type="button" className={styles.file__link} onClick={file.download} aria-label={`Download ${file.name}`}>
          {body}
        </button>
      ) : file.cid ? (
        <a
          className={styles.file__link}
          href={chatFileUrl(file.cid, file.name)}
          download={file.name}
          target="_blank"
          rel="nofollow noopener noreferrer"
          aria-label={`Download ${file.name}`}
        >
          {body}
        </a>
      ) : (
        <span className={styles.file__link}>{body}</span>
      )}
    </div>
  )
}

// Rewrites one line in place. Enter saves, Escape or Cancel leaves it as it was.
function LineEditor({ body, onSave, onCancel }) {
  const [initial] = useState(() => toEditable(body))
  const [text, setText] = useState(initial.text)
  const [isSaving, setIsSaving] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])

  const save = async () => {
    const trimmed = text.trim()
    if (!trimmed || isSaving) return
    if (trimmed === initial.text.trim()) {
      onCancel()
      return
    }
    setIsSaving(true)
    await onSave(mentionsToWire(trimmed, initial.mentions))
    setIsSaving(false)
  }

  return (
    <div className={styles.editor}>
      <textarea
        ref={inputRef}
        className={styles.editor__input}
        dir="auto"
        value={text}
        rows={1}
        maxLength={BODY_MAX_CHARS}
        aria-label="Edit message"
        onChange={(event) => setText(event.target.value)}
        enterKeyHint="done"
        onKeyDown={(event) => {
          const isComposing = isImeKey(event)
          if (event.key === 'Escape' && !isComposing) {
            event.preventDefault()
            onCancel()
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            if (!isComposing) save()
          }
        }}
      />
      <div className={styles.editor__actions}>
        <button type="button" className={styles.editor__button} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={clsx(styles.editor__button, styles['editor__button--save'])}
          onClick={save}
          disabled={!text.trim() || isSaving}
        >
          Save
        </button>
      </div>
    </div>
  )
}

/**
 * Who is in the room, as a live dot and a count, so the bar keeps its room for the tabs. A click
 * opens the list in a modal; the faces are there. Only wallets signed in to chat can be counted.
 */
function OnlineChip({ presence }) {
  const dialogRef = useRef(null)
  const [isOpen, setIsOpen] = useState(false)
  const extra = presence.count - presence.wallets.length

  return (
    <>
      <button
        type="button"
        className={styles.online}
        aria-label={`${presence.count} online, show who`}
        aria-haspopup="dialog"
        title="Who is online"
        onClick={() => {
          setIsOpen(true)
          dialogRef.current?.open()
        }}
      >
        <span className={styles.online__dot} aria-hidden="true" />
        {compactCount.format(presence.count)}
      </button>
      {/* Its close and cancel stop here: React carries them up the tree, past the card */}
      <NativeDialog
        ref={dialogRef}
        lightDismiss
        className={styles.roster}
        aria-label="Online now"
        onClose={(event) => event.stopPropagation()}
        onCancel={(event) => event.stopPropagation()}
        onExited={() => setIsOpen(false)}
      >
        <header className={styles.roster__head}>
          <span className={styles.online__dot} aria-hidden="true" />
          <span className={styles.roster__title}>{compactCount.format(presence.count)} online now</span>
          <button type="button" className={styles.roster__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
            <XIcon size={16} weight="bold" />
          </button>
        </header>
        {isOpen && (
          <div className={styles.roster__list}>
            {presence.wallets.map((wallet) => (
              <Profile key={wallet} creator={wallet} variant="fullWithoutTime" size={32} hoverCard={false} fingerprint={false} />
            ))}
            {extra > 0 && <span className={styles.roster__more}>and {extra} more</span>}
          </div>
        )}
      </NativeDialog>
    </>
  )
}

/**
 * One reaction chip, with the people behind it on hover. The trigger is a span rather than a
 * button on purpose: `popovertarget` only activates on buttons, so the chip inside keeps its
 * own click for the reaction and the panel is left to the hover.
 */
function ReactionChip({ reaction, onReact }) {
  const [opened, setOpened] = useState(false)
  const shown = reaction.by ?? []
  const extra = reaction.count - shown.length

  return (
    <NativePopover
      openOnHover
      placement="top-start"
      className={styles.who}
      onToggle={(event) => {
        if (event.newState === 'open') setOpened(true)
      }}
      trigger={
        <span className={styles.reaction__wrap}>
          <button
            type="button"
            className={clsx(styles.reaction, reaction.mine && styles['reaction--mine'])}
            onClick={() => onReact?.()}
            disabled={!onReact}
            aria-pressed={reaction.mine}
            aria-label={`${reaction.emoji} ${reaction.count}`}
          >
            {reaction.emoji}
            <span className={styles.reaction__count}>{reaction.count}</span>
          </button>
        </span>
      }
    >
      {() =>
        opened ? (
          <>
            <div className={styles.who__head}>
              <span aria-hidden="true">{reaction.emoji}</span>
              <span>
                {reaction.count} {reaction.count === 1 ? 'reaction' : 'reactions'}
              </span>
            </div>
            <div className={styles.who__list}>
              {shown.map((wallet) => (
                <Profile key={wallet} creator={wallet} variant="fullWithoutTime" size={20} hoverCard={false} fingerprint={false} />
              ))}
              {extra > 0 && <span className={styles.who__more}>and {extra} more</span>}
            </div>
          </>
        ) : null
      }
    </NativePopover>
  )
}

/** The first words of a quoted line, mentions collapsed to their handle, or of a quoted status. */
const quoteText = (reply) => {
  if (reply?.status) return `Status: ${reply.body}`
  const sticker = stickerFromBody(reply?.body)
  if (sticker) return stickerCaption(reply.body) || `Sticker: ${sticker.label}`
  const { text } = toEditable(reply?.body || '')
  if (text) return text
  if (reply?.gif) return 'GIF'
  if (reply?.file) return reply.file.voice ? 'Voice message' : reply.file.image ? 'Photo' : reply.file.name
  return ''
}

// The line being answered, above the bubble. A div, not a button: the name inside is a link
function Quote({ reply, onJump }) {
  if (reply.deleted) {
    return (
      <div className={clsx(styles.quote, styles['quote--gone'])}>
        <span className={styles.quote__text}>Message deleted</span>
      </div>
    )
  }
  const jump = () => onJump?.(reply.id)
  // A status is not a line of the conversation, so its quote has nowhere to jump to
  const jumpProps = reply.status
    ? null
    : {
        role: 'button',
        tabIndex: 0,
        onClick: jump,
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            jump()
          }
        },
      }
  return (
    <div className={clsx(styles.quote, reply.status && styles['quote--status'])} {...jumpProps}>
      <Profile
        creator={reply.sender}
        variant="fullWithoutTime"
        size={18}
        hoverCard={false}
        fingerprint={false}
        className={clsx(styles.quote__profile, styles.quote__name)}
      />
      <span className={styles.quote__text} dir="auto">
        {quoteText(reply)}
      </span>
    </div>
  )
}

/**
 * The part of a hit around its first match, split so the match can be marked. A hit on a file
 * name with a caption shows the name, since the caption is not what matched.
 */
const searchSnippet = (message, query) => {
  const { text: body } = toEditable(message.body || '')
  const name = message.file?.name ?? ''
  const needle = query.toLocaleLowerCase()
  const text = !body.toLocaleLowerCase().includes(needle) && name.toLocaleLowerCase().includes(needle) ? name : body || quoteText(message)
  const at = text.toLocaleLowerCase().indexOf(needle)
  // The server's collation also folds accents, so a hit can have no exact match to mark
  if (at < 0) return { before: text.slice(0, SNIPPET_LENGTH), match: '', after: '' }
  const start = Math.max(0, at - SNIPPET_LEAD)
  const end = Math.min(text.length, start + SNIPPET_LENGTH)
  return {
    before: `${start > 0 ? '…' : ''}${text.slice(start, at)}`,
    match: text.slice(at, at + needle.length),
    after: `${text.slice(at + needle.length, end)}${end < text.length ? '…' : ''}`,
  }
}

/**
 * Search over the room, in place of its lines while it is up. Results are the newest matching
 * lines; picking one closes the panel and scrolls the room to it. Escape closes it.
 */
function ChatSearch({ onPick, onClose }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState({ query: '', messages: [], hasMore: false, failed: false })
  const inputRef = useRef(null)
  const trimmed = query.trim()
  const ready = trimmed.length >= SEARCH_MIN_CHARS
  const isLoading = ready && result.query !== trimmed

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!ready) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      searchRoomMessages({ q: trimmed, signal: controller.signal })
        .then((data) => setResult({ query: trimmed, messages: data.messages ?? [], hasMore: Boolean(data.hasMore), failed: false }))
        .catch((error) => {
          if (error?.name !== 'AbortError') setResult({ query: trimmed, messages: [], hasMore: false, failed: true })
        })
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [trimmed, ready])

  return (
    <div className={styles.search} role="search">
      <ChatSearchField
        ref={inputRef}
        value={query}
        onChange={setQuery}
        label="Search messages"
        className={styles.search__field}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || isImeKey(event)) return
          event.preventDefault()
          onClose()
        }}
      />
      <div className={styles.search__results} aria-live="polite" aria-busy={isLoading}>
        {!ready ? (
          <p className={styles.search__notice}>Find a message by its words or a file&apos;s name</p>
        ) : isLoading ? (
          <ContentSpinner className={styles.search__notice} />
        ) : result.failed ? (
          <p className={styles.search__notice}>Search failed. Try again in a moment</p>
        ) : result.messages.length === 0 ? (
          <EmptyState icon={MagnifyingGlassIcon} align="center" size="sm" className={styles.search__empty}>
            No messages match “{trimmed}”
          </EmptyState>
        ) : (
          <>
            <ul className={styles.search__list}>
              {result.messages.map((message) => (
                <SearchHit key={message.id} message={message} query={trimmed} onPick={onPick} />
              ))}
            </ul>
            {result.hasMore && <p className={styles.search__notice}>Showing the newest {result.messages.length} matches</p>}
          </>
        )}
      </div>
    </div>
  )
}

// One result. A div, not a button: the name inside is a link
function SearchHit({ message, query, onPick }) {
  const snippet = searchSnippet(message, query)
  const sentAt = parseChatTime(message.createdAt)
  const pick = () => onPick(message.id)
  return (
    <li>
      <div
        className={styles.search__hit}
        role="button"
        tabIndex={0}
        onClick={pick}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            pick()
          }
        }}
      >
        <span className={styles.search__meta}>
          <Profile
            creator={message.sender}
            variant="fullWithoutTime"
            size={16}
            hoverCard={false}
            fingerprint={false}
            className={clsx(styles.run__profile, styles.search__name)}
          />
          <time className={styles.search__time} dateTime={new Date(sentAt).toISOString()} title={stampDate.format(new Date(sentAt))}>
            {toRelativeTime(message.createdAt)}
          </time>
        </span>
        <span className={styles.search__text} dir="auto">
          {snippet.before}
          {snippet.match && <mark className={styles.search__match}>{snippet.match}</mark>}
          {snippet.after}
        </span>
      </div>
    </li>
  )
}

/**
 * The box a line is written in, for the room and for a private conversation. `draft` is what was
 * left here before, and `onDraft` takes what is left when it goes away; `onEditLast` opens the
 * reader's last line for editing and says whether there was one.
 */
function Composer({
  ref,
  onSend,
  viewer,
  replyTo,
  onCancelReply,
  onTyping,
  upload,
  placeholder,
  draft: kept = null,
  onDraft = null,
  onEditLast = null,
  autoFocus = false,
}) {
  const countId = useId()
  const [draft, setDraft] = useState(kept?.text ?? '')
  const [isSending, setIsSending] = useState(false)
  const formRef = useRef(null)
  const inputRef = useRef(null)
  const gifPickerRef = useRef(null)
  const mentionPickerRef = useRef(null)
  // The `@query` under the caret, when there is one; the picker is open exactly then
  const [mention, setMention] = useState(null)
  // Picked people, by the label they show as, so the draft stays readable and the wire format
  // is only written at send time
  const mentionsRef = useRef(new Map(kept?.mentions))
  // A picked GIF waits here for its caption; Send carries both
  const [gif, setGif] = useState(null)
  const [sticker, setSticker] = useState(null)
  // Pictures and files picked or pasted, uploading while the caption is written
  const attachments = useChatAttachments({ address: viewer, upload })
  const fileInputRef = useRef(null)
  // A line carries one attachment, so staging files puts a waiting GIF away
  const attach = (files) => {
    if (attachments.add(files)) {
      setGif(null)
      setSticker(null)
    }
    requestAnimationFrame(() => inputRef.current?.focus())
  }
  // Keystrokes are not requests: the server is told at most every few seconds, and once on stop
  const typingSentAt = useRef(0)
  const reportWriting = (on) => {
    if (!onTyping) return
    if (on && Date.now() - typingSentAt.current < 3000) return
    typingSentAt.current = on ? Date.now() : 0
    onTyping(on)
  }
  // A card closed mid-sentence would otherwise leave the line up until the stamp expires
  const onTypingRef = useRef(onTyping)
  useEffect(() => {
    onTypingRef.current = onTyping
  }, [onTyping])
  useEffect(
    () => () => {
      if (typingSentAt.current) onTypingRef.current?.(false)
    },
    []
  )

  useEffect(() => {
    if (replyTo) inputRef.current?.focus()
  }, [replyTo])

  // On a phone focus brings the keyboard up over half the conversation, so there it waits for a tap
  const focusForTyping = () => {
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus({ preventScroll: true })
  }
  useImperativeHandle(ref, () => ({ focus: focusForTyping }), [])
  // A conversation just opened is ready to be written in, unless the reader is typing somewhere else
  useEffect(() => {
    if (autoFocus && !document.activeElement?.matches('input, textarea, [contenteditable]')) focusForTyping()
  }, [autoFocus])

  const leaveRef = useRef(null)
  useEffect(() => {
    leaveRef.current = () => onDraft?.({ text: draft, mentions: new Map(mentionsRef.current) })
  })
  useEffect(() => () => leaveRef.current?.(), [])

  // Files dropped anywhere on the conversation land here, as if they had been picked
  const [isDropping, setIsDropping] = useState(false)
  const attachRef = useRef(null)
  useEffect(() => {
    attachRef.current = attach
  })
  useEffect(() => {
    const pane = formRef.current?.closest('[data-chat-pane]')
    if (!pane) return undefined
    const carriesFiles = (event) => Boolean(event.dataTransfer?.types.includes('Files'))
    const onDragOver = (event) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setIsDropping(true)
    }
    const onDragLeave = (event) => {
      if (!pane.contains(event.relatedTarget)) setIsDropping(false)
    }
    const onDrop = (event) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      setIsDropping(false)
      attachRef.current(Array.from(event.dataTransfer.files))
    }
    pane.addEventListener('dragover', onDragOver)
    pane.addEventListener('dragleave', onDragLeave)
    pane.addEventListener('drop', onDrop)
    return () => {
      pane.removeEventListener('dragover', onDragOver)
      pane.removeEventListener('dragleave', onDragLeave)
      pane.removeEventListener('drop', onDrop)
    }
  }, [])

  const syncMention = (value, caret) => {
    const found = MENTION_QUERY_PATTERN.exec(value.slice(0, caret))
    if (!found) {
      setMention(null)
      return
    }
    const rect = inputRef.current?.getBoundingClientRect()
    setMention((current) => (current?.query === found[2] ? current : { query: found[2], caretRect: rect ?? null }))
  }

  const insertMention = (suggestion) => {
    const input = inputRef.current
    const caret = input?.selectionStart ?? draft.length
    const found = MENTION_QUERY_PATTERN.exec(draft.slice(0, caret))
    setMention(null)
    if (!found) return
    const label = mentionLabel(suggestion.username || suggestion.name || suggestion.ensName, suggestion.address)
    mentionsRef.current.set(label, suggestion.address)
    const start = caret - found[2].length - 1
    setDraft(`${draft.slice(0, start)}@${label} ${draft.slice(caret)}`)
    requestAnimationFrame(() => {
      if (!input) return
      input.focus()
      const at = start + label.length + 2
      input.setSelectionRange(at, at)
    })
  }

  const toWire = (text) => mentionsToWire(text, mentionsRef.current)

  // Each attachment goes out as a line of its own, in order, the caption under the last
  const sendAttachments = async (caption) => {
    const staged = attachments.take()
    for (const [index, attachment] of staged.entries()) {
      const isLast = index === staged.length - 1
      const sent = await onSend({ body: isLast ? caption : '', attachment })
      if (sent) continue
      attachments.restore(staged.slice(index))
      return false
    }
    return true
  }

  const submit = async () => {
    const text = draft.trim()
    const hasAttachments = attachments.items.length > 0
    if ((!text && !gif && !sticker && !hasAttachments) || isSending) return
    const body = sticker ? stickerBody(sticker, toWire(text)) : toWire(text)
    if (body.length > BODY_MAX_CHARS) {
      toast('Message is too long. Shorten the caption to send it.', 'error')
      return
    }
    playCue('send')
    setIsSending(true)
    setDraft('')
    setMention(null)
    reportWriting(false)
    // What is typed while this one is on its way is the next message, with mentions of its own
    const mentions = mentionsRef.current
    mentionsRef.current = new Map()
    const sent = hasAttachments ? await sendAttachments(body) : await onSend({ body, gif: gif?.full?.url ?? null })
    if (sent) {
      setGif(null)
      setSticker(null)
    } else {
      mentionsRef.current = new Map([...mentions, ...mentionsRef.current])
      setDraft((typed) => (typed.trim() ? `${text}\n${typed}` : text))
    }
    setIsSending(false)
    inputRef.current?.focus()
  }

  const insertEmoji = (glyph) => {
    const input = inputRef.current
    const start = input?.selectionStart ?? draft.length
    const end = input?.selectionEnd ?? draft.length
    const next = draft.slice(0, start) + glyph + draft.slice(end)
    setDraft(next)
    requestAnimationFrame(() => {
      if (!input) return
      input.focus()
      input.setSelectionRange(start + glyph.length, start + glyph.length)
    })
  }

  // The recorder takes the box's place while it is open; the draft waits for it underneath
  const [canRecord] = useState(canRecordVoice)
  const [isRecording, setIsRecording] = useState(false)
  const closeRecorder = useCallback(() => {
    setIsRecording(false)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  // A recording goes out on its own the moment it is sent; if the send fails it waits in the tray
  const sendVoice = async (voice) => {
    const attachment = attachments.prepareVoice(voice)
    if (!attachment) return
    playCue('send')
    const sent = await onSend({ attachment })
    if (!sent) attachments.restore([attachment])
  }

  const canSend = draft.trim().length > 0 || Boolean(gif) || Boolean(sticker) || attachments.items.length > 0
  const charsLeft = BODY_MAX_CHARS - draft.length
  const isNearLimit = charsLeft <= BODY_WARN_CHARS

  const selectSticker = (picked) => {
    if (isSending) return
    attachments.clear()
    setGif(null)
    setSticker(picked)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  return (
    <form
      ref={formRef}
      className={styles.composer}
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {isDropping && (
        <div className={styles.drop} aria-hidden="true">
          <UploadSimpleIcon size={28} weight="bold" />
          Drop to attach
        </div>
      )}
      {replyTo && (
        <div className={styles.staged}>
          <div className={styles.staged__quote}>
            <Profile
              creator={replyTo.sender}
              variant="fullWithoutTime"
              size={18}
              hoverCard={false}
              fingerprint={false}
              className={clsx(styles.quote__profile, styles.staged__name)}
            />
            <span className={styles.staged__text} dir="auto">
              {quoteText(replyTo)}
            </span>
          </div>
          <button type="button" className={styles.staged__close} onClick={onCancelReply} aria-label="Cancel reply">
            <XIcon size={16} weight="bold" />
          </button>
        </div>
      )}
      {sticker && (
        <div className={styles.staged}>
          <AnimatedSticker sticker={sticker} />
          <span className={styles.staged__hint}>Add a message, then press Send</span>
          <button type="button" className={styles.staged__close} disabled={isSending} onClick={() => setSticker(null)} aria-label="Remove sticker">
            <XIcon size={16} weight="bold" />
          </button>
        </div>
      )}
      {gif && (
        <div className={styles.staged}>
          {/* The picker's own preview rendition, as it already showed it */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.staged__gif} src={gif.preview?.url || gif.full?.url} alt="" />
          <span className={styles.staged__hint}>Add a caption, or send it as it is</span>
          <button type="button" className={styles.staged__close} onClick={() => setGif(null)} aria-label="Remove GIF">
            <XIcon size={16} weight="bold" />
          </button>
        </div>
      )}
      {attachments.items.length > 0 && (
        <div className={styles.tray}>
          {attachments.items.map((item) => (
            <div key={item.key} className={clsx(styles.tray__tile, item.kind !== 'image' && styles['tray__tile--file'])} title={item.name}>
              {item.kind === 'image' ? (
                // The copy on this device, shown while it uploads
                // eslint-disable-next-line @next/next/no-img-element
                <img className={styles.tray__image} src={item.previewUrl} alt={item.name} />
              ) : item.kind === 'voice' ? (
                <>
                  <MicrophoneIcon size={20} />
                  <span className={styles.tray__name}>Voice {formatVoiceDuration(item.durationMs / 1000)}</span>
                </>
              ) : (
                <>
                  <FileIcon size={20} />
                  <span className={styles.tray__name}>{item.name}</span>
                </>
              )}
              {item.status === 'uploading' && (
                <span className={styles.tray__progress} role="status" aria-label={`Uploading ${item.name}`}>
                  {uploadPercent.format(item.progress)}
                </span>
              )}
              <button
                type="button"
                className={styles.tray__remove}
                onClick={() => attachments.remove(item.key)}
                aria-label={`Remove ${item.name}`}
              >
                <XIcon size={12} weight="bold" />
              </button>
            </div>
          ))}
        </div>
      )}
      {/* The frame is drawn behind the content and sized from it with anchor-size(), so a draft
          that grows a line, or the recorder taking its place, eases the box instead of snapping it */}
      <div className={styles.composer__box}>
        <div className={styles.composer__content}>
          {isRecording ? (
            <VoiceRecorder
              className={styles.composer__recorder}
              onSend={sendVoice}
              onClose={closeRecorder}
              onError={(message) => toast(message, 'error')}
            />
          ) : (
            <>
              <textarea
                ref={inputRef}
                className={styles.composer__input}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  reportWriting(event.target.value.trim().length > 0)
                  syncMention(event.target.value, event.target.selectionStart ?? event.target.value.length)
                }}
                onKeyUp={(event) => {
                  if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') {
                    syncMention(event.target.value, event.target.selectionStart ?? event.target.value.length)
                  }
                }}
                onBlur={() => setMention(null)}
                onPaste={(event) => {
                  const files = Array.from(event.clipboardData?.files ?? [])
                  // Text copied from a document arrives with a picture of itself beside it; the text wins
                  if (!files.length || event.clipboardData.getData('text/plain')) return
                  event.preventDefault()
                  attach(files)
                }}
                onKeyDown={(event) => {
                  if (mentionPickerRef.current?.handleKeyDown(event)) return
                  const isComposing = isImeKey(event)
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    // That Enter confirms the word being composed; the next one sends
                    if (!isComposing) submit()
                  } else if (event.key === 'Escape' && replyTo && !isComposing) {
                    event.preventDefault()
                    onCancelReply()
                  } else if (event.key === 'ArrowUp' && !canSend && !draft && !isComposing && onEditLast?.()) {
                    event.preventDefault()
                  }
                }}
                placeholder={placeholder}
                dir="auto"
                rows={1}
                maxLength={BODY_MAX_CHARS}
                enterKeyHint="send"
                aria-label={placeholder}
                aria-describedby={isNearLimit ? countId : undefined}
              />
              <div className={styles.composer__tools}>
                <button
                  type="button"
                  className={styles.composer__tool}
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach"
                  aria-label="Attach an image or a file"
                >
                  <PaperclipIcon size={20} />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={CHAT_FILE_ACCEPT}
                  multiple
                  hidden
                  onChange={(event) => {
                    attach(event.target.files)
                    // The same file picked twice in a row still has to fire a change
                    event.target.value = ''
                  }}
                />
                <div className={styles.composer__tool}>
                  <EmojiPicker onSelect={insertEmoji} />
                </div>
                <div className={styles.composer__tool}>
                  <StickerPicker onSelect={selectSticker} disabled={isSending} />
                </div>
                <button
                  type="button"
                  className={styles.composer__tool}
                  onClick={() => gifPickerRef.current?.open()}
                  title="GIF"
                  aria-label="Send a GIF"
                >
                  <GifIcon size={20} />
                </button>
                {canRecord && (
                  <button
                    type="button"
                    className={styles.composer__tool}
                    onClick={() => setIsRecording(true)}
                    title="Voice message"
                    aria-label="Record a voice message"
                  >
                    <MicrophoneIcon size={20} />
                  </button>
                )}
                {isNearLimit && (
                  <span id={countId} className={clsx(styles.composer__count, charsLeft <= 0 && styles['composer__count--full'])}>
                    {charsLeft}
                    <span className={styles.spoken}> characters left</span>
                  </span>
                )}
                <button
                  type="submit"
                  className={clsx(styles.composer__send, canSend && styles['composer__send--ready'])}
                  disabled={!canSend || isSending}
                  aria-label="Send"
                  title="Send"
                >
                  <ArrowUpIcon size={18} weight="bold" />
                </button>
              </div>
            </>
          )}
        </div>
        <span className={styles.composer__frame} aria-hidden />
      </div>
      <MentionPicker
        ref={mentionPickerRef}
        query={mention?.query ?? ''}
        caretRect={mention?.caretRect ?? null}
        viewer={viewer ?? null}
        onPick={insertMention}
        onDismiss={() => setMention(null)}
      />
      <GifPicker
        ref={gifPickerRef}
        onSelect={(picked) => {
          attachments.clear()
          setGif(picked)
          setSticker(null)
          requestAnimationFrame(() => inputRef.current?.focus())
        }}
      />
    </form>
  )
}

// What private messages borrow from the room, so both sides of the card draw a line the same way
const DM_PARTS = { ChatRun, Composer, EarlierButton, JumpButton, LineStatusReader, groupRuns, mergeSorted }
