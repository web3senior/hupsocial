'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useConnection, usePublicClient, useSignMessage, useSignTypedData, useSwitchChain } from 'wagmi'
import { signTypedData, writeContract } from 'wagmi/actions'
import { isSessionActive } from '@/lib/burnerSession'
import { gaslessCooldown, isGaslessEnabled, relayHupAction } from '@/lib/relayGasless'
import { formatWait } from '@/config/gasless'
import HupCommunityABI from '@/abis/HupCommunity'
import { getCachedIdentityPrivKeyHex, unwrapContentKey, encryptPostContent } from '@/lib/communityVault'
import { ArrowClockwiseIcon, ArrowLeftIcon, ArrowRightIcon, ArticleIcon, BankIcon, CalendarDotsIcon, CaretDownIcon, CaretRightIcon, UsersThreeIcon, ChartLineUpIcon, CheckIcon, CoinsIcon, DotsSixVerticalIcon, DotsThreeIcon, EyeSlashIcon, GifIcon, GlobeHemisphereWestIcon, BagIcon, ImageIcon, ImagesSquareIcon, ListChecksIcon, LockSimpleIcon, MicrophoneIcon, MonitorPlayIcon, MusicNotesIcon, PlusIcon, PuzzlePieceIcon, SlidersHorizontalIcon, StorefrontIcon, TextAaIcon, TextBIcon, TextItalicIcon, ToolboxIcon, TrashIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import abi from '@/abi/post.json'
import { toast } from '@/components/NextToast'
import { trackPostPublication } from '@/lib/postPublication'
import { continueThread, threadPartCopy } from '@/lib/threadPublication'
import { useComposerStore } from '@/stores/useComposerStore'
import { addPendingPost, removePendingPost } from '@/db/pendingPosts'
import { useProfile } from '@/hooks/useProfile'
import useMyCommunities from '@/hooks/useMyCommunities'
import { useClientMounted } from '@/hooks/useClientMount'
import { useActiveChain } from '@/hooks/useActiveChain'
import useVisualViewport from '@/hooks/useVisualViewport'
import { getActiveChain } from '@/lib/communication'
import { CONTRACTS, config } from '@/config/wagmi'
import { appChains } from '@/config/contracts'
import { HUP_SOLANA_KIND, isSolanaNetworkId, solanaChainFor } from '@/config/solana'
import { useSolanaWallet } from '@/hooks/useSolanaWallet'
import { hupInstruction, readHupConfig } from '@/lib/solana/hup'
import { sendHupAction } from '@/lib/solana/relay'
import SolanaConnectButton from '@/components/ui/SolanaConnectButton'
import { ContentType } from '@/lib/content'
import { renderMarkdown } from '@/lib/markdown'
import { MENTION_LINK_PATTERN, mentionLabel, mentionMarkdown } from '@/lib/mentions'
import styles from '@/components/NewPost.module.scss'
import NativeDialog from '@/components/ui/NativeDialog'
import NativePopover from '@/components/ui/NativePopover'
import DialogHeader from '@/components/ui/DialogHeader'
import NetworkSelect from '@/components/ui/NetworkSelect'
import GifPicker from '@/components/GifPicker'
import EmojiPicker from '@/components/EmojiPicker'
import SellNftModal from '@/components/SellNftModal'
import AttachMarketModal from '@/components/AttachMarketModal'
import AttachDropModal from '@/components/AttachDropModal'
import DropCard from '@/components/DropCard'
import AttachMiniAppDialog from '@/components/AttachMiniAppDialog'
import { useMiniApp } from '@/hooks/useApps'
import AttachSongDialog from '@/components/music/AttachSongDialog'
import { useSong } from '@/hooks/useMusic'
import AttachTokenTradeDialog from '@/components/AttachTokenTradeDialog'
import CreatePollDialog from '@/components/CreatePollDialog'
import AttachPollDialog from '@/components/AttachPollDialog'
import CreateFundDialog from '@/components/CreateFundDialog'
import AttachFundDialog from '@/components/AttachFundDialog'
import AttachTaskDialog from '@/components/AttachTaskDialog'
import CreateProposalDialog from '@/app/proposals/_components/CreateProposalDialog'
import ProposalEmbed from '@/components/ProposalEmbed'
import { governanceAddressFor } from '@/lib/communityGovernance'
import { SEALED_PLACEHOLDER, categoryLabel } from '@/lib/task'
import { sealSubmission } from '@/lib/taskVault'
import { requestTaskFunding } from '@/lib/taskFundingBus'
import SchedulePostDialog from '@/components/SchedulePostDialog'
import {
  canScheduleOn,
  createScheduledPost,
  formatWillSend,
  isSchedulingLive,
  pokeScheduledRunner,
  randomNonce,
  signScheduledPost,
} from '@/lib/scheduledPosts'
import { SCHEDULE_MIN_LEAD_S } from '@/lib/scheduleSignature'
import Profile from './Profile'
import MediaGallery from './Gallery'
import MediaStrip from './MediaStrip'
import MentionPicker from './MentionPicker'
import clsx from 'clsx'
import { resolveIPFSUrl, resolveIPFSImageUrl, resolveStorageImageUrl } from '@/lib/storageHelper'
import { uploadFileToIPFS as uploadToIPFS, withAuthor } from '@/lib/ipfs'
import { getPostStoragePreference } from '@/hooks/usePostStoragePreference'
import { captureVideoPoster } from '@/lib/videoPoster'
import { shortUploadError } from '@/lib/uploadErrors'
import { describeWalletError } from '@/lib/walletErrors'
import { canOptimizeVideo, optimizeVideo } from '@/lib/videoOptimizer'
import { detectAiProvenance } from '@/lib/aiProvenance'
import { FREE_VIDEO_MB, PREMIUM_VIDEO_MB } from '@/lib/premium'
import { usePremium } from '@/hooks/usePremium'

const MAX_MEDIA_ITEMS = 8
const MAX_MEDIA_SIZE_MB = 10
// Video needs its own ceiling — a few seconds of phone footage already clears the image limit.
// Uploads above ~4MB bypass the serverless route and go straight to storage, so the cap is a
// storage-cost decision rather than a platform one. Kept in step with MAX_UPLOAD_BYTES in
// /api/ipfs/presign, which enforces it server-side.
const MAX_VIDEO_SIZE_MB = FREE_VIDEO_MB
const MAX_POST_LENGTH = 5000
const MAX_HISTORY_ENTRIES = 100
// iOS Safari can hold a video's metadata back indefinitely (Low Power Mode, cellular); the
// dimensions are a nicety and the tile must not wait on them
const MEDIA_PROBE_TIMEOUT_MS = 5000
const HISTORY_DEBOUNCE_MS = 300

// ■■■ [Utility Helpers] ■■■

const normalizePrefillValue = (value) => {
  if (Array.isArray(value)) {
    return value.find((item) => typeof item === 'string' && item.length > 0) || ''
  }
  return typeof value === 'string' ? value : ''
}

// Lone UTF-16 surrogates (half an emoji, e.g. from an interrupted paste or a buggy input
// method) are invalid Unicode: encodeURIComponent throws on them and they publish as
// permanently broken text — strip them before the content ever reaches IPFS.
const stripLoneSurrogates = (text) =>
  typeof text === 'string' ? text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '') : ''

const createPostContent = (text = '', mediaItems = []) => ({
  version: '1',
  elements: [
    { type: 'text', data: { text: stripLoneSurrogates(text) } },
    { type: 'media', data: { items: mediaItems } },
  ],
})

const getContentPayload = (existingPost) => {
  const content = existingPost?.content
  if (!content) return null
  if (typeof content === 'string') {
    try { return JSON.parse(content) } catch { return null }
  }
  return content
}

const getContentElement = (content, type) =>
  content?.elements?.find((element) => element?.type === type)

const getDraftStorageKey = (scope = '') => `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX}post-content${scope}`

// Attachment references live beside the content draft rather than inside it:
// getSerializablePostContent spreads whatever is on the content object into the published
// payload, so an extra key there would end up onchain in every post.
//
// Only the poll is kept so far, and for a specific reason — a poll is created onchain before
// it is attached, so a refresh between the two strands a real transaction with nothing
// pointing at it. The other attachments have the same shape and the same gap.
const getAttachmentDraftKey = (scope = '') => `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX}post-attachments${scope}`

// A thread's parts after the first, as an array of the same { elements } content the first part
// keeps in getDraftStorageKey — beside it, not inside it, for the same reason as the attachments
const getThreadDraftKey = (scope = '') => `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX}post-thread${scope}`

const loadThreadDraft = (scope = '') => {
  if (typeof window === 'undefined') return []
  try {
    const parsed = JSON.parse(localStorage.getItem(getThreadDraftKey(scope)) || '[]')
    return Array.isArray(parsed) ? parsed.filter((content) => Array.isArray(content?.elements)) : []
  } catch {
    return []
  }
}

// Every draft slot a plain post owns, emptied together once that post has gone out
const clearPostDrafts = (scope = '') => {
  localStorage.removeItem(getDraftStorageKey(scope))
  localStorage.removeItem(getAttachmentDraftKey(scope))
  localStorage.removeItem(getThreadDraftKey(scope))
}

const loadAttachmentDraft = (scope = '') => {
  if (typeof window === 'undefined') return null
  try {
    const parsed = JSON.parse(localStorage.getItem(getAttachmentDraftKey(scope)) || 'null')
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

// Only media items that finished uploading are saved (see getSerializablePostContent), so a
// draft's cids stay resolvable even after a refresh drops the in-memory blob URLs.
const loadDraftContent = (scope = '') => {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(getDraftStorageKey(scope))
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed?.elements) ? parsed : null
  } catch {
    return null
  }
}

// A published payload carries its attachment references alongside the content (see the tail of
// handleCreatePost), and each of those is restored into its own state. Leaving them on the
// content object would have getSerializablePostContent spread a second copy into the next one.
const ATTACHMENT_KEYS = ['quoteOf', 'communityId', 'nftListing', 'predictMarket', 'nftDrop', 'miniApp', 'song', 'poll', 'hupFund', 'hupTask', 'article', 'tokenTrade', 'proposal']

const stripAttachments = (content) => {
  const bare = { ...content }
  for (const key of ATTACHMENT_KEYS) delete bare[key]
  return bare
}

const getInitialPostContent = (text, url, actionType, existingPost, restoredContent, scope = '') => {
  // A submission the chain rejected comes back exactly as it was sent — ahead of the draft,
  // which the composer already cleared when it closed on the transaction
  if (restoredContent?.elements) return stripAttachments(restoredContent)

  if (actionType === 'edit' && existingPost) {
    const content = getContentPayload(existingPost)
    const existingText = getContentElement(content, 'text')?.data?.text || ''
    const existingMedia = getContentElement(content, 'media')?.data?.items || []
    return createPostContent(existingText, existingMedia)
  }

  const hasPrefill = Boolean(normalizePrefillValue(text) || normalizePrefillValue(url))
  const draft = !hasPrefill && (actionType === 'post' || (actionType === 'comment' && scope)) ? loadDraftContent(scope) : null
  if (draft) return draft

  return createPostContent([normalizePrefillValue(text), normalizePrefillValue(url)].filter(Boolean).join('\n'))
}

// Extract the text/media of the post being replied to, matching Post.jsx's content-shape handling
const getReplyTargetText = (target) => {
  if (!target) return ''
  if (target?.content?.encrypted) return '🔒 Encrypted community post — open the community to view'
  if (target?.content?.elements?.length > 1) return target.content.elements[0]?.data?.text || ''
  return `${target?.content || ''}`
}

const getReplyTargetMedia = (target) =>
  target?.content?.elements?.length > 1 ? target.content.elements[1]?.data?.items || [] : []

// Map a file's MIME type onto the composer's media taxonomy
const getMediaType = (file) => {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  if (file.type.startsWith('audio/')) return 'audio'
  return null
}

// Premium raises the video ceiling only — an image that large is a mistake, not a perk.
const getMaxSizeMb = (mediaType, isPremium = false) =>
  mediaType === 'video' ? (isPremium ? PREMIUM_VIDEO_MB : MAX_VIDEO_SIZE_MB) : MAX_MEDIA_SIZE_MB

// Every attachment starts with a generated "Hup asset …" description; anything else the author wrote
const hasCustomAlt = (item) => Boolean(item?.alt) && !item.alt.startsWith('Hup asset')

const getMediaPreviewSrc = (item) =>
  item.localUrl || (item.type === 'image' ? resolveIPFSImageUrl(item.cid, { width: 800 }) : resolveIPFSUrl(item.cid))

// Unix seconds, for timestamps taken in handlers (the ghost card's), kept out of the component body
const nowSeconds = () => Math.floor(Date.now() / 1000)

// What leaves the composer — as a draft or as the post payload. A tile still uploading (or one
// that failed) has no cid and nothing to say offchain; a restored draft could not resume it anyway.
const getSerializablePostContent = (content) => ({
  ...content,
  elements: content.elements.map((element) => {
    if (element.type !== 'media') return element
    return {
      ...element,
      data: {
        ...element.data,
        items: element.data.items
          .filter((item) => Boolean(item.cid))
          .map(({ localUrl, status, progress, error, uploadId, ...item }) => item),
      },
    }
  }),
})

// Submit may run a render before the last upload's cid reached state — its promise resolved
// with the cid first. Fold the resolved results in so the payload is built from what landed.
const withUploadResults = (content, results) => {
  if (!results.length) return content
  const byId = new Map(results.map((result) => [result.uploadId, result]))
  return {
    ...content,
    elements: content.elements.map((element) => {
      if (element.type !== 'media') return element
      return {
        ...element,
        data: {
          ...element.data,
          items: element.data.items.map((item) => {
            const result = byId.get(item.uploadId)
            return result ? { ...item, cid: result.cid, poster: result.poster, preview: result.preview } : item
          }),
        },
      }
    }),
  }
}

// Tiles are keyed by upload id, not index: indices shift when a neighbour is removed mid-upload
const newUploadId = () =>
  typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`

// A tile is busy while its video is being re-encoded and while its bytes are moving
const isTransferring = (item) => item.status === 'optimizing' || item.status === 'uploading'

// Tags the browser creates on Enter — each one is its own line in the editor
const BLOCK_ELEMENTS = new Set(['DIV', 'P', 'LI', 'BLOCKQUOTE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'])

const escapeEditorHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// A mention is one uneditable unit in the editor, so Backspace removes it whole and the address
// behind it can't be half-edited. The label arrives already escaped.
const mentionChipHtml = (label, address) =>
  `<span class="mention" contenteditable="false" data-mention="${address}">@${label}</span>`

// `@` at a word start, then the name typed so far, ending at the caret
const MENTION_QUERY_PATTERN = /(?:^|[\s(\u200B])@([\p{L}\p{N}_.-]{0,32})$/u

// Convert stored markdown to editor HTML (bold/italic only — used once on init).
// Escaping runs first so a post that literally contains "<b>hi</b>" re-opens as text
// rather than turning into markup on every edit.
const markdownToEditorHtml = (text) => {
  if (!text) return ''
  // CR-aware split: pasted Windows text saved "\r\n" into old drafts, and a lone \r
  // in innerHTML gets parser-normalized into a newline — doubling every break
  return text
    .split(/\r\n|[\r\n]/)
    .map((line) =>
      escapeEditorHtml(line)
        .replace(MENTION_LINK_PATTERN, (match, label, address) => mentionChipHtml(label, address))
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
    )
    .join('<br>')
}

// Inline formatting tags and the markdown marker each one serializes to
const INLINE_MARKERS = { STRONG: '**', B: '**', EM: '*', I: '*' }

// Edge whitespace stays outside the markers: markdown refuses "** 🔧 Burn**" and "**link **", and a
// selection drags that space in constantly (double-click trailing space, end-of-node nbsp, a line break)
const wrapInline = (text, marker) => {
  const leading = text.match(/^[\s​]*/)[0]
  const trailing = text.match(/[\s​]*$/)[0]
  const inner = text.slice(leading.length, text.length - trailing.length)
  return inner ? `${leading}${marker}${inner}${marker}${trailing}` : text
}

// Convert the editor DOM back to markdown for state / onchain storage.
//
// This walks nodes rather than string-replacing tags because a contentEditable mixes
// two line models: the explicit <br>s we seed on init, and the block wrappers the
// browser produces once the user presses Enter. Every browser-made block also carries
// a trailing filler <br> that exists only to give the line height — scraping innerHTML
// counted that filler *and* the block boundary, so each edit pass added a blank line.
const editorToMarkdown = (editor) => {
  if (!editor) return ''

  let out = ''
  const atLineStart = () => !out || out.endsWith('\n')

  const walk = (node) => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        // Pasted Windows clipboard text arrives with \r\n line endings
        out += child.data.replace(/\r\n|\r/g, '\n')
        return
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return

      const tag = child.nodeName
      if (tag === 'BR') {
        // No following sibling means this is the filler <br> the browser adds, not a typed break
        if (child.nextSibling) out += '\n'
        return
      }
      if (BLOCK_ELEMENTS.has(tag)) {
        if (!atLineStart()) out += '\n'
        walk(child)
        if (child.nextSibling) out += '\n'
        return
      }
      if (child.dataset?.mention) {
        out += mentionMarkdown(child.textContent.replace(/^@/, ''), child.dataset.mention)
        return
      }
      const marker = INLINE_MARKERS[tag]
      if (marker) {
        const start = out.length
        walk(child)
        out = out.slice(0, start) + wrapInline(out.slice(start), marker)
        return
      }
      walk(child)
    })
  }

  walk(editor)

  // Text nodes carry already-decoded characters, so the zero-width space applyFormat
  // parks after a tag and the nbsp the browser inserts are stripped as literals here
  return out
    .replace(/​/g, '')
    .replace(/ /g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Caret position as a child-index path from the editor root — plain node references
// would go stale when an undo/redo restore replaces the editor's innerHTML
const getCaretState = (editor) => {
  const selection = window.getSelection()
  if (!editor || !selection || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  if (!editor.contains(range.startContainer)) return null
  const path = []
  let node = range.startContainer
  while (node && node !== editor) {
    path.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes, node))
    node = node.parentNode
  }
  return { path, offset: range.startOffset }
}

const restoreCaretState = (editor, caret) => {
  let node = editor
  let valid = Boolean(caret)
  if (valid) {
    for (const index of caret.path) {
      if (!node.childNodes[index]) {
        valid = false
        break
      }
      node = node.childNodes[index]
    }
  }
  const range = document.createRange()
  if (valid) {
    const maxOffset = node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length
    range.setStart(node, Math.min(caret.offset, maxOffset))
    range.collapse(true)
  } else {
    range.selectNodeContents(editor)
    range.collapse(false)
  }
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
}

// ■■■ [Thread Parts] ■■■

// The key the first part's undo history is parked under while a later part is active
const MAIN_PART = 'main'

// Every part's picture, and the column the rail runs down — the stylesheet reads the width
// from --rail-avatar-size, so the two cannot drift apart
const RAIL_AVATAR_SIZE = 40
// The faded "Add to thread" picture, centered in that same column
const ADD_PART_AVATAR_SIZE = 22

const partText = (part) => part.content.elements[0].data.text
const partMedia = (part) => part.content.elements[1].data.items
const partHasBody = (part) => partText(part).trim().length > 0 || partMedia(part).length > 0

const withMediaItems = (content, update) => ({
  ...content,
  elements: content.elements.map((element, index) =>
    index === 1 ? { ...element, data: { ...element.data, items: update(element.data.items) } } : element
  ),
})

// Reorders the strip's tiles by their place in it. Audio shares the array but is listed apart, so
// it keeps its slots and only the images and videos trade theirs.
const moveVisualItem = (items, from, to) => {
  const visuals = items.filter((item) => item.type !== 'audio')
  visuals.splice(to, 0, ...visuals.splice(from, 1))
  return items.map((item) => (item.type === 'audio' ? item : visuals.shift()))
}

// A tile follows its media's shape only this far: past it the controls no longer fit over the tile
const MIN_TILE_RATIO = 0.6
const MAX_TILE_RATIO = 3
const getTileRatio = ({ width, height }) =>
  width && height ? Math.min(Math.max(width / height, MIN_TILE_RATIO), MAX_TILE_RATIO) : undefined

const seedHistory = (editor) => ({ stack: [{ html: editor.innerHTML, caret: getCaretState(editor) }], index: 0, timer: null, restoring: false })

const placeCaretAtEnd = (editor) => {
  if (!editor) return
  editor.focus()
  const range = document.createRange()
  range.selectNodeContents(editor)
  range.collapse(false)
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
}

// A community's logo in the picker. The generic glyph holds the slot until the image arrives and
// stays if it never does — a slow gateway must not leave a hole where the row's picture should be
const CommunityLogo = ({ src }) => {
  const [status, setStatus] = useState('loading')
  if (!src || status === 'failed') return <UsersThreeIcon size={20} />
  return (
    <>
      {status === 'loading' && <UsersThreeIcon size={20} />}
      <img
        className={clsx(styles.community__logo, status === 'loading' && styles['community__logo--loading'])}
        src={resolveStorageImageUrl(src, { width: 64 })}
        alt=""
        onLoad={() => setStatus('loaded')}
        onError={() => setStatus('failed')}
      />
    </>
  )
}

// ■■■ [Main Component] ■■■

export default function NewPost(props) {
  const mounted = useClientMounted()
  if (!mounted) return null
  return <NewPostEditor {...props} />
}

function NewPostEditor({ persistDraft = true, text = '', url = '', seedFiles = null, startWithGif = false, close, onClose, existingPost = null, actionType = 'post', replyTarget = null, quoteTarget = null, communityTarget: communityTargetProp = null, onConfirmed, restoreState = null, article: articleSeed = null, proposal: proposalSeed = null, miniApp: miniAppSeed = null, song: songSeed = null }) {
  const mounted = useClientMounted()
  // Raises this composer's video ceiling; the presign route enforces the same number.
  const { isPremium, live: premiumLive, refresh: refreshPremium } = usePremium()
  const [showVideoLimit, setShowVideoLimit] = useState(false)

  // The plans open separately so the draft survives checkout. Recheck the limit on return.
  useEffect(() => {
    if (!showVideoLimit || isPremium) return
    const onReturn = () => refreshPremium()
    window.addEventListener('focus', onReturn)
    return () => window.removeEventListener('focus', onReturn)
  }, [showVideoLimit, isPremium, refreshPremium])
  // The composer mounts open and unmounts closed, so this tracks exactly the sheet's lifetime:
  // the mobile fullscreen sheet sizes itself off these vars to survive the software keyboard
  useVisualViewport()

  // What a rejected submission left behind (components/ComposerRecovery): the payload that was
  // pinned, which already carries every attachment reference, plus the settings it was sent with
  const restoredContent = restoreState?.content ?? null
  const draftScope = actionType === 'comment' ? ':comment' : ''
  // persistDraft={false}: a composer opened with its own text, which must not replace a saved draft
  const canPersistDraft = persistDraft && (actionType === 'post' || (actionType === 'comment' && Boolean(draftScope)))

  const initialPostContent = useMemo(
    () => getInitialPostContent(text, url, actionType, existingPost, restoredContent, draftScope),
    [text, url, actionType, existingPost, restoredContent, draftScope]
  )

  const isComment = actionType === 'comment'
  const isQuote = actionType === 'quote' && Boolean(quoteTarget)

  // A plain post can be sent into one of the author's communities from the byline, the slot
  // Threads gives "Community or topic". Picked or handed in by a community page, it is the same
  // target from here on: chain, sealing, contract and recovery all follow communityTarget.
  // Restored with the composer it failed in, so a retry lands in the same community.
  const [pickedCommunity, setPickedCommunity] = useState(() => restoreState?.pickedCommunity ?? null)
  const canPickCommunity = actionType === 'post' && !communityTargetProp
  const communityTarget = communityTargetProp ?? (canPickCommunity ? pickedCommunity : null)
  // Both replies and quotes preview the post they target with the same card
  const previewTarget = isComment ? replyTarget : isQuote ? quoteTarget : null
  const previewTargetText = useMemo(() => getReplyTargetText(previewTarget), [previewTarget])
  const previewTargetMedia = useMemo(() => getReplyTargetMedia(previewTarget), [previewTarget])
  const previewTargetHandle = previewTarget?.wallet_address
    ? `${previewTarget.wallet_address.slice(0, 6)}…${previewTarget.wallet_address.slice(-4)}`
    : ''

  const [postContent, setPostContent] = useState(() => initialPostContent)
  // The parts after the first, each with the same { text, media } content as the first. Each goes
  // onchain as a reply to the part before it once that one is indexed (lib/threadPublication); a
  // recovered thread comes back with what was left, and a refreshed one with what the draft kept —
  // under the same rule as the first part's draft (getInitialPostContent): a plain post with
  // nothing handed in.
  // initialHtml seeds a part's editor once and never changes, so React never rewrites the DOM the
  // author is typing into; `content` mirrors that DOM from then on
  const [threadParts, setThreadParts] = useState(() => {
    const hasPrefill = Boolean(normalizePrefillValue(text) || normalizePrefillValue(url))
    const draftThread = canPersistDraft && !restoreState && !hasPrefill ? loadThreadDraft(draftScope) : []
    return (restoreState?.thread ?? draftThread).map((content) => ({
      id: newUploadId(),
      content,
      initialHtml: markdownToEditorHtml(content.elements[0]?.data?.text ?? ''),
    }))
  })
  // The part the cursor is in, null for the first. The one tool row follows it, and every editor
  // handler below acts on it: focusing a part makes editorRef and historyRef point at that part's.
  const [activePartId, setActivePartId] = useState(null)
  const activePartRef = useRef(null)
  const [allowComments, setAllowComments] = useState(() => restoreState?.allowComments ?? true)
  // When the post goes out, as unix seconds, or null for right now (see SchedulePostDialog)
  const [scheduledAt, setScheduledAt] = useState(null)
  const [scheduleTimeZone, setScheduleTimeZone] = useState(null)
  const scheduleDialogRef = useRef(null)
  // Edits re-upload the whole content JSON, so the existing attachment must be carried
  // into state or saving the edit would silently drop the listing from the post
  const [nftListing, setNftListing] = useState(() =>
    restoredContent?.nftListing ?? (actionType === 'edit' ? getContentPayload(existingPost)?.nftListing ?? null : null)
  )
  const [showSellNftModal, setShowSellNftModal] = useState(false)
  // Prediction markets travel like NFT listings: a content-JSON reference to an onchain id
  const [predictMarket, setPredictMarket] = useState(() =>
    restoredContent?.predictMarket ?? (actionType === 'edit' ? getContentPayload(existingPost)?.predictMarket ?? null : null)
  )
  const [showAttachMarket, setShowAttachMarket] = useState(false)
  // NFT drops as well — a thin reference plus static art; DropCard resolves supply, phases,
  // and progress live from the HupDrops engine so the card never shows stale mint state
  const [nftDrop, setNftDrop] = useState(
    () => restoredContent?.nftDrop ?? (actionType === 'edit' ? getContentPayload(existingPost)?.nftDrop ?? null : null)
  )
  const [showAttachDrop, setShowAttachDrop] = useState(false)
  // Articles are the one attachment the composer never creates: the editor at /compose/article
  // pins the body to IPFS and hands the finished reference in as a prop, the same way a poll
  // arrives already onchain. What rides in the payload is only the card — title, cover, excerpt,
  // word count and the bodyCid — so a long read costs the feed the same bytes as a short post.
  const [article, setArticle] = useState(
    /* articleSeed outranks the stored reference so an edited article can carry its new bodyCid.
       A plain post edit passes none, and still keeps whatever the post already had. */
    () => restoredContent?.article ?? articleSeed ?? (actionType === 'edit' ? getContentPayload(existingPost)?.article ?? null : null)
  )
  // Mini apps travel the same way: a thin { appId, chainId } reference, never the frame URL, so
  // a moderator revoking an app takes effect in every post that embedded it
  const [miniApp, setMiniApp] = useState(
    () => restoredContent?.miniApp ?? miniAppSeed ?? (actionType === 'edit' ? getContentPayload(existingPost)?.miniApp ?? null : null)
  )
  const { data: attachedApp } = useMiniApp(miniApp)
  const attachMiniAppRef = useRef(null)
  // A song too: only its id, so one that is taken down stops playing in every post
  const [song, setSong] = useState(
    () => restoredContent?.song ?? songSeed ?? (actionType === 'edit' ? getContentPayload(existingPost)?.song ?? null : null)
  )
  const { data: attachedSong } = useSong(song?.id)
  const attachSongRef = useRef(null)
  // Polls travel like every other attachment: a { pollId, chainId } reference the PollCard
  // resolves live, so the tally in a post is the tally onchain rather than a frozen snapshot.
  // A fresh composer restores an attachment left over from a refresh — the poll it names is
  // already onchain and paid for.
  const [poll, setPoll] = useState(() =>
    restoredContent?.poll ?? (actionType === 'edit' ? (getContentPayload(existingPost)?.poll ?? null) : (loadAttachmentDraft(draftScope)?.poll ?? null))
  )
  const createPollRef = useRef(null)
  // The Poll button opens a chooser first — new poll, or one already asked — which then
  // hands off to createPollRef for the new-poll path
  const attachPollRef = useRef(null)

  // A fundraise is the same shape as a poll: the campaign is opened onchain first, and the
  // post only carries a reference to it, so the card always shows what has actually been
  // raised rather than a figure frozen at publish time.
  const [hupFund, setHupFund] = useState(() =>
    restoredContent?.hupFund ?? (actionType === 'edit' ? (getContentPayload(existingPost)?.hupFund ?? null) : (loadAttachmentDraft(draftScope)?.hupFund ?? null))
  )
  const createFundRef = useRef(null)
  const attachFundRef = useRef(null)

  // A task is the reverse of a fundraise: the post goes first and is funded once indexed, because
  // HupTasks keys the escrow by post id. Until then the content only carries the promised terms.
  const [hupTask, setHupTask] = useState(() =>
    restoredContent?.hupTask ?? (actionType === 'edit' ? (getContentPayload(existingPost)?.hupTask ?? null) : null)
  )
  const attachTaskRef = useRef(null)
  // Replying to a sealed task: the reply is encrypted to the task's key after moderation
  const replyTaskRef = isComment ? replyTarget?.content?.hupTask ?? null : null
  // null while unknown, '' when the task has no key yet (unfunded)
  const [taskSealKey, setTaskSealKey] = useState(null)

  useEffect(() => {
    if (!replyTaskRef?.sealed || !replyTarget?.id) return
    let cancelled = false
    fetch(`/api/v1/tasks/${Number(replyTarget.network_id)}/${replyTarget.id}`)
      .then((res) => res.json())
      .then((body) => {
        if (!cancelled) setTaskSealKey(body?.data?.task?.task_pubkey || '')
      })
      .catch(() => {
        if (!cancelled) setTaskSealKey('')
      })
    return () => {
      cancelled = true
    }
  }, [replyTaskRef?.sealed, replyTarget?.id, replyTarget?.network_id])

  // Tokens to trade are the one attachment with nothing behind them: no contract call, no
  // onchain object to strand, just { tokens, feeBps } resolved live by the card. Unlike a poll
  // or a fundraise there is nothing to recover after a refresh, so it keeps no draft.
  const [tokenTrade, setTokenTrade] = useState(() =>
    restoredContent?.tokenTrade ?? (actionType === 'edit' ? (getContentPayload(existingPost)?.tokenTrade ?? null) : null)
  )
  const attachTokenTradeRef = useRef(null)
  // A community proposal travels as { chainId, communityId, proposalId }; ProposalEmbed reads the result
  // live. Seeded by "Share to feed" on a proposal page, which opens this composer with it attached.
  const [proposal, setProposal] = useState(
    () => restoredContent?.proposal ?? proposalSeed ?? (actionType === 'edit' ? (getContentPayload(existingPost)?.proposal ?? null) : null)
  )
  // Writing in a community whose chain runs community voting: a proposal can be created here and
  // attached in one step rather than made on the proposals page and pasted back as a link
  const canCreateProposal = Boolean(communityTarget && governanceAddressFor(Number(communityTarget.networkId)))
  const createProposalRef = useRef(null)
  // Every in-flight attachment upload, keyed by uploadId: the File so a failed tile can retry,
  // the AbortController so Remove cancels the transfer, the promise so submit can await it
  const uploadsRef = useRef(new Map())
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [selectedMediaType, setSelectedMediaType] = useState(null)
  // { categories, resolve } while the advisory moderation warning awaits the author's decision
  const [moderationWarning, setModerationWarning] = useState(null)
  const moderationDialogRef = useRef(null)
  const moderationDecisionRef = useRef(false)
  // The active part's editor — every editing handler reads this one. mainEditorRef is the first
  // part's, which is also the active one until a later part takes focus (see activatePart).
  const editorRef = useRef(null)
  const mainEditorRef = useRef(null)
  // Where the caret last sat inside the editor. A selection that leaves the contenteditable is
  // gone — the emoji picker's search field takes focus, and with it the range an insertion needs —
  // so the last in-editor caret is kept here and restored when the text arrives.
  const lastCaretRef = useRef(null)
  // The `@query` being typed and the caret rect its picker hangs from
  const [mention, setMention] = useState(null)
  const mentionPickerRef = useRef(null)
  const dialogRef = useRef(null)
  const composerRef = useRef(null)
  const fileInputRef = useRef(null)
  const gifPickerRef = useRef(null)
  const mediaItemsRef = useRef([])
  const seededRef = useRef(false)
  // What the in-flight submission needs to be recognised once the indexer writes it. Filled the
  // moment the metadata is pinned, read by finishSubmission — which runs from a receipt effect
  // and so can't see handleCreatePost's locals.
  const pendingPublishRef = useRef(null)
  // Undo/redo history for the contenteditable editor. The paste handler and applyFormat
  // mutate the DOM programmatically (no execCommand), which the browser's native undo
  // stack can't track — so Ctrl+Z is backed by these snapshots instead.
  const historyRef = useRef({ stack: [], index: -1, timer: null, restoring: false })

  const { address, isConnected, status: connectionStatus, chain: walletChain } = useConnection()
  const switchChain = useSwitchChain({ config })
  // The composer's own NetworkSelect writes the disconnected selection to a module store, and
  // getActiveChain() is a plain getter that can't wake this component when it changes — so the
  // target chain below reads the subscribed value instead of re-polling on every render
  const { chainId: activeChainId } = useActiveChain()
  // The Solana wallet sits beside the EVM one; a submission bound for a Solana cluster signs with it
  const solanaWallet = useSolanaWallet()
  // A new post, thread, reply or quote closes the composer the moment Post is tapped; uploading,
  // moderation, pinning and the signature all finish behind it. Everything from there on is
  // written to outlive this component: wagmi/actions rather than hook callbacks (a hook's
  // onSuccess never fires once its component is gone), and the uploads it waits on are not
  // aborted by the unmount. Set once the submission has been handed over like that.
  const backgroundRef = useRef(false)
  // The toast and the ghost card a backgrounded submission opened at the tap, which the tracker
  // in lib/postPublication takes over once there is a transaction to watch
  const publishHandleRef = useRef(null)
  const earlyGhostIdRef = useRef(null)

  // Which community this submission belongs to, if any: an explicit community composer target
  // (posting from a community page), the replied-to post's community, or the quoted post's
  // community — quotes and replies inherit the community so they stay inside it instead of
  // leaking to the public feed.
  const communityContext = communityTarget
    ? { communityId: communityTarget.communityId, networkId: communityTarget.networkId }
    : replyTarget?.community_id
    ? { communityId: replyTarget.community_id, networkId: replyTarget.network_id }
    : quoteTarget?.community_id
    ? { communityId: quoteTarget.community_id, networkId: quoteTarget.network_id }
    : null

  // Read client on the community's network — replies/quotes land on the parent's chain, and the
  // encryption checks below must query that chain's community contract, not the wallet's chain.
  const communityPublicClient = usePublicClient({
    chainId: communityContext?.networkId ? Number(communityContext.networkId) : undefined,
  })

  // Everything inside an encrypted community stays encrypted — posts, replies, and quotes alike.
  // Encrypted-type community with an initialized key → seal with the community content key;
  // plaintext community → tag the content with communityId so cidex can verify + surface it in
  // the community feed. No key or locked vault → block rather than publish a plaintext leak.
  const sealForCommunity = async (plainContent) => {
    const communityId = communityContext?.communityId
    const communityContract = CONTRACTS[`chain${communityContext?.networkId}`]?.community
    if (!communityId || !communityContract || !communityPublicClient) return plainContent

    const read = (functionName, args) =>
      communityPublicClient.readContract({ address: communityContract, abi: HupCommunityABI, functionName, args })

    let currentKeyVersion
    try {
      currentKeyVersion = Number(await read('keyVersion', [BigInt(communityId)]))
    } catch (err) {
      console.error('Failed to resolve the community encryption state for this reply:', err)
      toast('Could not verify the community encryption settings. Try again.', 'error')
      return null
    }

    // Encryption is orthogonal to admission mode now: keyVersion > 0 is the single source of
    // truth. No key epoch → plaintext community → just carry the tag. (The old "encrypted type
    // but no key" trap can't exist anymore — the toggle and the key are set atomically.)
    if (currentKeyVersion === 0) {
      return { ...plainContent, communityId: Number(communityId) }
    }

    const privKeyHex = getCachedIdentityPrivKeyHex()
    if (!privKeyHex) {
      toast('This community is encrypted — unlock your Security Vault in Settings → Security first', 'error')
      return null
    }

    const envelope = await read('wrappedKeys', [BigInt(communityId), address, BigInt(currentKeyVersion)])
    if (!envelope || envelope === '0x') {
      toast("You don't have this community's encryption key — only members can post here", 'error')
      return null
    }

    const rawContentKey = unwrapContentKey(envelope, privKeyHex)
    const { iv, ciphertext } = await encryptPostContent(rawContentKey, plainContent)

    return { version: '1', encrypted: true, keyVersion: currentKeyVersion, iv, ciphertext, communityId: Number(communityId) }
  }

  const postText = postContent.elements[0].data.text
  const mediaItems = postContent.elements[1].data.items
  // The part the tool row acts on — a part removed while active falls back to the first
  const activeContent = (activePartId && threadParts.find((part) => part.id === activePartId)?.content) || postContent
  const activeText = activeContent.elements[0].data.text
  const activeMediaItems = activeContent.elements[1].data.items
  // Every tile in the thread, the first part's and each later one's
  const allMediaItems = [...mediaItems, ...threadParts.flatMap((part) => part.content.elements[1].data.items)]
  // Uploads run behind their tiles and gate nothing but Esc and the final submit — the author
  // keeps writing, the toolbar stays live, and Post waits for the last transfer itself
  const hasPendingUploads = allMediaItems.some(isTransferring)
  const hasFailedUploads = allMediaItems.some((item) => item.status === 'failed')
  const isBusy = isSubmitting
  const hasPostBody =
    postText.trim().length > 0 ||
    mediaItems.length > 0 ||
    Boolean(nftListing) ||
    Boolean(predictMarket) ||
    Boolean(nftDrop) ||
    Boolean(miniApp) ||
    Boolean(song) ||
    Boolean(poll) ||
    Boolean(hupFund) ||
    Boolean(hupTask) ||
    Boolean(article) ||
    Boolean(proposal)
  const isTextOverLimit = postText.length > MAX_POST_LENGTH

  // Every submission is pinned to one chain: an edit updates the post where it already lives,
  // replies and quotes land on the chain of the post they target, community posts on the
  // community's chain, and a plain post on whatever chain the wallet is currently on.
  const targetChainId =
    actionType === 'edit'
      ? Number(existingPost?.network_id) || null
      : isComment
      ? Number(replyTarget?.network_id) || null
      : isQuote
      ? Number(quoteTarget?.network_id) || null
      : communityTarget
      ? Number(communityTarget.networkId)
      : activeChainId || Number(getActiveChain()?.[0]?.id) || null
  const isSolanaTarget = isSolanaNetworkId(targetChainId)
  const targetChain = isSolanaTarget ? solanaChainFor(targetChainId) : appChains.find((chain) => chain.id === targetChainId)
  // Whoever signs this submission: the Solana wallet on a Solana cluster, the EVM wallet elsewhere
  const signerAddress = isSolanaTarget ? solanaWallet.address : address
  // The poster's own replies to their sealed task stay readable; everyone else's are sealed
  const sealsReply =
    Boolean(replyTaskRef?.sealed) && actionType !== 'edit' && String(signerAddress || '').toLowerCase() !== String(replyTarget?.wallet_address || '').toLowerCase()

  // Only a plain post is free to pick its chain — an edit, a reply, a quote, and a community
  // post all inherit theirs, so the switcher would lie about where the submission lands
  const isChainPinned = actionType !== 'post' || Boolean(communityTarget)

  // Only a plain post or a quote can wait for a later time: a reply belongs to a live thread, a
  // community post is sealed for one room's key, and Solana has no relayer path to hold it in
  // A task post is funded once it is indexed, so it has to go out now
  // A thread neither: its later parts need the earlier ones' ids, which a held signature can't know
  const canSchedule =
    (actionType === 'post' || isQuote) && !communityTarget && !isSolanaTarget && !hupTask && threadParts.length === 0 && canScheduleOn(targetChainId)
  const isScheduled = canSchedule && Boolean(scheduledAt)
  // Anything new can grow into a thread. An edit rewrites one post that already exists, and a
  // sealed task reply is one submission to the task owner, not a conversation.
  const canThread = actionType !== 'edit' && !sealsReply && !isScheduled
  // Empty parts are dropped at submit rather than refused, as Threads does
  const threadBodies = canThread ? threadParts.filter(partHasBody) : []
  const isThreadOverLimit = canThread && threadParts.some((part) => partText(part).length > MAX_POST_LENGTH)
  // Threads greys "Add to thread" until the part above it says something
  const lastPart = threadParts[threadParts.length - 1]
  const canAddPart = lastPart ? partHasBody(lastPart) : hasPostBody
  const { profile: signerProfile } = useProfile(signerAddress || null)
  // Only the communities this wallet can post in; none at all and the picker never shows
  const { communities: myCommunities } = useMyCommunities(canPickCommunity ? address : null)
  const showCommunityPicker = canPickCommunity && (myCommunities.length > 0 || Boolean(pickedCommunity))
  // A task is keyed to a post outside any community, and a community post can't be held for
  // later — so either one settles the question before the picker is opened
  const isCommunityPickLocked = Boolean(hupTask) || isScheduled
  const signerName = signerProfile?.username || signerProfile?.name || ''

  // Writes one part's content; null is the first part
  const setPartContent = (partId, update) => {
    if (!partId) setPostContent(update)
    else setThreadParts((parts) => parts.map((part) => (part.id === partId ? { ...part, content: update(part.content) } : part)))
  }

  // Each later part's editor, and the parked undo history of every editor that isn't active
  const partEditorsRef = useRef(new Map())
  const partHistoriesRef = useRef(new Map())
  // The part just added, focused once its editor has mounted
  const pendingFocusRef = useRef(null)

  // Hands the editor handlers to another part. The outgoing part's pending undo step is flushed
  // first: it reads editorRef, which is about to point somewhere else.
  const activatePart = (partId) => {
    if (activePartRef.current === partId) return
    const editor = partId ? partEditorsRef.current.get(partId) : mainEditorRef.current
    if (!editor) return
    const outgoing = historyRef.current
    if (outgoing.timer) {
      clearTimeout(outgoing.timer)
      pushHistorySnapshot()
    }
    partHistoriesRef.current.set(activePartRef.current ?? MAIN_PART, outgoing)
    editorRef.current = editor
    historyRef.current = partHistoriesRef.current.get(partId ?? MAIN_PART) ?? seedHistory(editor)
    lastCaretRef.current = null
    activePartRef.current = partId
    setActivePartId(partId)
    setMention(null)
  }

  // Ref callback with a cleanup (React 19): files the editor under its part and catches
  // context-menu undo, which arrives as beforeinput — same as on the first part's editor
  const registerPartEditor = (partId) => (editor) => {
    partEditorsRef.current.set(partId, editor)
    const handleBeforeInput = (event) => {
      if (event.inputType === 'historyUndo') {
        event.preventDefault()
        undoEdit()
      } else if (event.inputType === 'historyRedo') {
        event.preventDefault()
        redoEdit()
      }
    }
    editor.addEventListener('beforeinput', handleBeforeInput)
    return () => {
      editor.removeEventListener('beforeinput', handleBeforeInput)
      if (partEditorsRef.current.get(partId) === editor) partEditorsRef.current.delete(partId)
    }
  }

  const addThreadPart = () => {
    if (!canAddPart) return
    const id = newUploadId()
    pendingFocusRef.current = id
    setThreadParts((parts) => [...parts, { id, content: createPostContent(), initialHtml: '' }])
  }

  useEffect(() => {
    const id = pendingFocusRef.current
    const editor = id && partEditorsRef.current.get(id)
    if (!editor) return
    pendingFocusRef.current = null
    editor.focus()
  }, [threadParts])

  // A part takes its uploads with it, and hands the cursor to the part above
  const removeThreadPart = (id) => {
    const index = threadParts.findIndex((part) => part.id === id)
    if (index === -1) return
    partMedia(threadParts[index]).forEach(releaseMediaItem)
    if (activePartRef.current === id) {
      const previousId = threadParts[index - 1]?.id ?? null
      activatePart(previousId)
      placeCaretAtEnd(previousId ? partEditorsRef.current.get(previousId) : mainEditorRef.current)
    }
    partHistoriesRef.current.delete(id)
    setThreadParts((parts) => parts.filter((part) => part.id !== id))
  }

  // Relay reads (forwarder nonce, account code) must hit the chain the submission lands on
  const targetPublicClient = usePublicClient({ chainId: targetChainId || undefined })
  const { signTypedDataAsync } = useSignTypedData()
  // The one-time sign-in that unlocks the scheduled-posts API (lib/scheduledPosts.js)
  const { signMessageAsync } = useSignMessage()

  // The wallet only ever signs on the chain it is connected to — editing a Celo post from a
  // LUKSO connection would otherwise fire `update` at Celo's contract address on LUKSO, so the
  // composer prompts for a switch instead (same pattern as the Bazaar/Predict dialogs)
  const isWrongChain = !isSolanaTarget && Boolean(walletChain && targetChainId && walletChain.id !== targetChainId)

  // NFT listings ride on plain posts and post edits — the listing settles on the chain the
  // post lands on
  const canAttachNft = actionType === 'post' || actionType === 'edit'
  const nftTradeAvailable = Boolean(targetChainId && CONTRACTS[`chain${targetChainId}`]?.trade)
  // Prediction markets pin to the same chain the post lands on, like NFT listings
  const predictAvailable = Boolean(targetChainId && CONTRACTS[`chain${targetChainId}`]?.predict)
  // NFT drops too — only offered where the HupDrops engine is deployed
  const dropsAvailable = Boolean(targetChainId && CONTRACTS[`chain${targetChainId}`]?.drops)
  // Polls the same: the ballot has to settle on the chain the post lands on
  const pollsAvailable = Boolean(targetChainId && CONTRACTS[`chain${targetChainId}`]?.polls)
  // Fundraising the same: the money has to settle on the chain the post lands on
  const fundAvailable = Boolean(targetChainId && CONTRACTS[`chain${targetChainId}`]?.fund)
  // A task is keyed by the post it rides on, so it can only be added to a new post outside a community
  const tasksAvailable = actionType === 'post' && !communityTarget && Boolean(targetChainId && CONTRACTS[`chain${targetChainId}`]?.tasks)
  // The composer already holds an image and text, so the create dialog opens with two of its four
  // required fields filled — the author only types a name and a ticker

  // Every chain-gated attachment hangs off one labelled menu instead of the icon row. The row
  // grew a glyph per attachment type until it overflowed unannounced, and a bare icon never
  // said what it attached — most authors never found these at all.
  const attachOptions = [
    canAttachNft && nftTradeAvailable && {
      key: 'nft',
      icon: StorefrontIcon,
      label: 'Sell an NFT',
      hint: 'List one you own, buyable from the post',
      attached: Boolean(nftListing),
    },
    canAttachNft && pollsAvailable && {
      key: 'poll',
      icon: ListChecksIcon,
      label: 'Poll',
      hint: 'Ask a question, votes settle onchain',
      attached: Boolean(poll),
    },
    canAttachNft && fundAvailable && {
      key: 'fund',
      icon: BagIcon,
      label: 'Fundraise',
      hint: 'Collect funds toward a goal',
      attached: Boolean(hupFund),
    },
    tasksAvailable && {
      key: 'task',
      icon: ToolboxIcon,
      label: 'Task',
      hint: 'Pay agents or people for approved replies',
      attached: Boolean(hupTask),
    },
    canAttachNft && predictAvailable && {
      key: 'predict',
      icon: ChartLineUpIcon,
      label: 'Prediction market',
      hint: 'Let readers take a side on an outcome',
      attached: Boolean(predictMarket),
    },
    canAttachNft && dropsAvailable && {
      key: 'drop',
      icon: ImagesSquareIcon,
      label: 'NFT drop',
      hint: 'Attach a mint readers can join',
      attached: Boolean(nftDrop),
    },
    canAttachNft && {
      key: 'miniapp',
      icon: PuzzlePieceIcon,
      label: 'Mini app',
      hint: 'Embed an app inside the post',
      attached: Boolean(miniApp),
    },
    canAttachNft && {
      key: 'song',
      icon: MusicNotesIcon,
      label: 'Song',
      hint: 'A record that plays in the post',
      attached: Boolean(song),
    },
    // Only inside a community: the option starts a new vote there. Existing proposals reach the
    // composer through "Share to feed" on their own page; the attached card's × removes one.
    canAttachNft && canCreateProposal && {
      key: 'proposal',
      icon: BankIcon,
      label: 'Proposal',
      hint: 'Start a community vote, right in this post',
      attached: Boolean(proposal),
    },
    // Ungated by targetChainId: the widget carries its own chain, so a post on a chain with no
    // DEX can still offer a token that lives on one
    canAttachNft && {
      key: 'tokentrade',
      icon: CoinsIcon,
      label: 'Tokens to trade',
      hint: 'Readers buy in one tap, you take a cut',
      attached: Boolean(tokenTrade),
    },
  ].filter(Boolean)

  // Dispatch lives here rather than as a closure on each option: the list above is rebuilt
  // every render, and the dialog refs it would have to capture can't be read during one
  const openAttachment = (key) => {
    switch (key) {
      case 'nft': setShowSellNftModal(true); break
      case 'poll': attachPollRef.current?.open(); break
      case 'fund': attachFundRef.current?.open(); break
      case 'task': attachTaskRef.current?.open(); break
      case 'predict': setShowAttachMarket(true); break
      case 'drop': setShowAttachDrop(true); break
      case 'miniapp': attachMiniAppRef.current?.open(); break
      case 'song': attachSongRef.current?.open(); break
      case 'tokentrade': attachTokenTradeRef.current?.open(); break
      case 'proposal': createProposalRef.current?.open(); break
      default: break
    }
  }

  // Callers unmount the composer on close, so tell them only once the zoom-out has played
  // (NativeDialog's onExited). A dialog that never opened (the wallet gate) has no exit
  // animation and hands back at once.
  // Once only: a backgrounded submission closes at the tap and would close again on its hash,
  // and a second onClose from a recovered composer could clear a newer recovery than its own
  const closedRef = useRef(false)
  const finishClose = useCallback(() => {
    if (closedRef.current) return
    closedRef.current = true
    close?.()
    onClose?.()
  }, [close, onClose])

  const handleClose = useCallback(
    (e) => {
      if (e) e.stopPropagation()
      if (dialogRef.current?.isOpen()) dialogRef.current.close()
      else finishClose()
    },
    [finishClose]
  )

  // Publishing takes a signature, so a composer opened without a wallet is a dead end — the
  // entry points gate on the click, and this refuses to open for every other way in (the share
  // target, a deep link, a community composer). wagmi still reports 'reconnecting' for a beat
  // after a reload, so the verdict waits for a settled connection; the ref then latches it to
  // the mount, because disconnecting mid-compose must not throw the draft away — handleCreatePost
  // already blocks that submit.
  const isConnectionSettled = connectionStatus !== 'connecting' && connectionStatus !== 'reconnecting'
  // A Solana submission is gated by the Solana wallet inside the composer instead
  const isWalletMissing = isConnectionSettled && !isConnected && !isSolanaTarget
  const walletGateRef = useRef(false)

  useEffect(() => {
    if (walletGateRef.current || !isConnectionSettled) return
    walletGateRef.current = true
    if (isConnected || isSolanaTarget) return
    toast('Please connect wallet', 'error')
    handleClose()
  }, [isConnectionSettled, isConnected, isSolanaTarget, handleClose])

  // Typing, clicking and arrowing all open or close the picker the same way: by reading the text
  // that runs up to the caret
  const readMentionQuery = () => {
    const editor = editorRef.current
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    const node = range?.startContainer
    if (!editor || !range?.collapsed || node?.nodeType !== Node.TEXT_NODE || !editor.contains(node)) return null

    const match = node.data.slice(0, range.startOffset).match(MENTION_QUERY_PATTERN)
    return match ? { node, offset: range.startOffset, query: match[1], range, selection } : null
  }

  const syncMention = useCallback(() => {
    const found = readMentionQuery()
    if (!found) {
      setMention(null)
      return
    }

    const rects = found.range.getClientRects()
    const caretRect = rects.length ? rects[rects.length - 1] : editorRef.current.getBoundingClientRect()
    setMention((current) =>
      current?.query === found.query && current.caretRect.top === caretRect.top && current.caretRect.left === caretRect.left
        ? current
        : { query: found.query, caretRect }
    )
  }, [])

  const dismissMention = useCallback(() => setMention(null), [])

  // Lands in whichever part is being typed into — focus activated it before the first keystroke
  const updateTextContent = (nextText) => {
    setPartContent(activePartRef.current, (prevContent) => {
      const nextElements = [...prevContent.elements]
      nextElements[0] = {
        ...nextElements[0],
        data: { ...nextElements[0].data, text: nextText },
      }
      return { ...prevContent, elements: nextElements }
    })
  }

  const handleEditorInput = () => {
    updateTextContent(editorToMarkdown(editorRef.current))
    if (!historyRef.current.restoring) scheduleHistorySnapshot()
    syncMention()
  }

  const pushHistorySnapshot = () => {
    const history = historyRef.current
    history.timer = null
    if (!editorRef.current) return
    const snapshot = { html: editorRef.current.innerHTML, caret: getCaretState(editorRef.current) }
    // Content unchanged (e.g. a formatting toggle that resolved to the same markup) —
    // refresh the caret without truncating the redo branch
    if (history.stack[history.index]?.html === snapshot.html) {
      history.stack[history.index] = snapshot
      return
    }
    history.stack = [...history.stack.slice(0, history.index + 1), snapshot].slice(-MAX_HISTORY_ENTRIES)
    history.index = history.stack.length - 1
  }

  // Debounced so a burst of typing collapses into a single undo step
  const scheduleHistorySnapshot = () => {
    const history = historyRef.current
    if (history.timer) clearTimeout(history.timer)
    history.timer = setTimeout(pushHistorySnapshot, HISTORY_DEBOUNCE_MS)
  }

  const applyHistorySnapshot = (snapshot) => {
    const editor = editorRef.current
    const history = historyRef.current
    if (!editor || !snapshot) return
    history.restoring = true
    editor.innerHTML = snapshot.html
    restoreCaretState(editor, snapshot.caret)
    handleEditorInput()
    history.restoring = false
  }

  const undoEdit = () => {
    const history = historyRef.current
    // Capture any still-debouncing keystrokes first so undo steps back from the latest state
    if (history.timer) {
      clearTimeout(history.timer)
      pushHistorySnapshot()
    }
    if (history.index <= 0) return
    history.index -= 1
    applyHistorySnapshot(history.stack[history.index])
  }

  const redoEdit = () => {
    const history = historyRef.current
    if (history.index >= history.stack.length - 1) return
    history.index += 1
    applyHistorySnapshot(history.stack[history.index])
  }

  // The browser's native undo stack can't see our programmatic edits, so Ctrl+Z /
  // Ctrl+Shift+Z / Ctrl+Y are intercepted and served from the snapshot history
  const handleEditorKeyDown = (event) => {
    if (mentionPickerRef.current?.handleKeyDown(event)) return
    if (!(event.ctrlKey || event.metaKey)) return
    const key = event.key.toLowerCase()
    if (key === 'z') {
      event.preventDefault()
      if (event.shiftKey) redoEdit()
      else undoEdit()
    } else if (key === 'y') {
      event.preventDefault()
      redoEdit()
    }
  }

  // Show the modal dialog and initialize the editor once the component mounts —
  // callers keep the mount = open / unmount = close contract
  useEffect(() => {
    if (!mounted || isWalletMissing || !mainEditorRef.current) return
    dialogRef.current?.open()
    const editor = mainEditorRef.current
    editorRef.current = editor
    editor.innerHTML = markdownToEditorHtml(postText)
    placeCaretAtEnd(editor)

    // Seed the undo history with the initial content and catch context-menu
    // undo/redo, which arrives as beforeinput instead of a keydown
    historyRef.current = seedHistory(editor)
    const handleBeforeInput = (event) => {
      if (event.inputType === 'historyUndo') {
        event.preventDefault()
        undoEdit()
      } else if (event.inputType === 'historyRedo') {
        event.preventDefault()
        redoEdit()
      }
    }
    editor.addEventListener('beforeinput', handleBeforeInput)
    return () => {
      editor.removeEventListener('beforeinput', handleBeforeInput)
      if (historyRef.current.timer) clearTimeout(historyRef.current.timer)
    }
  // Only run on mount — postText intentionally excluded
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted])

  // getCaretState returns null for a selection outside the editor, so this only ever remembers
  // carets that were inside it
  useEffect(() => {
    const handleSelectionChange = () => {
      const caret = getCaretState(editorRef.current)
      if (caret) lastCaretRef.current = caret
      syncMention()
    }
    document.addEventListener('selectionchange', handleSelectionChange)
    return () => document.removeEventListener('selectionchange', handleSelectionChange)
  }, [syncMention])

  // Swaps the `@query` for an uneditable chip and parks the caret after a space
  const insertMention = (suggestion) => {
    const found = readMentionQuery()
    setMention(null)
    if (!found) return

    const { node, offset, query, selection } = found
    const tail = node.splitText(offset)
    node.data = node.data.slice(0, node.data.length - query.length - 1)

    const chip = document.createElement('span')
    chip.className = 'mention'
    chip.contentEditable = 'false'
    chip.dataset.mention = suggestion.address
    // The handle first: it is the one label that is unique and that its owner chose
    chip.textContent = `@${mentionLabel(suggestion.username || suggestion.name || suggestion.ensName, suggestion.address)}`
    tail.parentNode.insertBefore(chip, tail)

    if (!/^[\s\u00A0]/.test(tail.data)) tail.data = `\u00A0${tail.data}`
    const caret = document.createRange()
    caret.setStart(tail, 1)
    caret.collapse(true)
    selection.removeAllRanges()
    selection.addRange(caret)
    lastCaretRef.current = getCaretState(editorRef.current)

    handleEditorInput()
  }

  // Insert text where the author left the caret — the one path a pasted string and a picked emoji
  // both take. A selection that has drifted out of the editor falls back to the last one that was
  // inside it; with no caret history at all the text lands at the end.
  const insertTextAtCaret = (text) => {
    const editor = editorRef.current
    if (!editor) return

    const selection = window.getSelection()
    if (!selection) return

    // Read the selection BEFORE focusing: focusing a contenteditable whose selection was taken by
    // another field (the picker's search box) gives it a fresh caret at position zero, which looks
    // live enough to pass any check made afterwards — and every emoji would land at the start.
    const current = selection.rangeCount ? selection.getRangeAt(0) : null
    const hasLiveCaret = Boolean(current) && editor.contains(current.startContainer)

    editor.focus()
    if (!hasLiveCaret) restoreCaretState(editor, lastCaretRef.current)
    if (!selection.rangeCount) return

    const range = selection.getRangeAt(0)
    range.deleteContents()
    const textNode = document.createTextNode(text)
    range.insertNode(textNode)
    range.setStartAfter(textNode)
    range.setEndAfter(textNode)
    selection.removeAllRanges()
    selection.addRange(range)
    lastCaretRef.current = getCaretState(editor)

    handleEditorInput()
  }

  // Handle paste: upload clipboard images to IPFS or insert plain text
  const handlePaste = async (event) => {
    const items = Array.from(event.clipboardData?.items || [])
    const imageItem = items.find((item) => item.type.startsWith('image/'))

    if (imageItem) {
      event.preventDefault()
      if (activeMediaItems.length >= MAX_MEDIA_ITEMS) {
        toast(`Maximum ${MAX_MEDIA_ITEMS} media items reached`, 'error')
        return
      }
      const file = imageItem.getAsFile()
      if (!file) return
      const sizeInMB = file.size / (1024 * 1024)
      if (sizeInMB > MAX_MEDIA_SIZE_MB) {
        toast(`File size error. Maximum size is ${MAX_MEDIA_SIZE_MB}MB`, 'error')
        return
      }
      // Pinned before the probe: the image belongs to the part it was pasted into
      const partId = activePartRef.current
      const dimensions = await getMediaDimensions(file, 'image')
      attachFile(
        file,
        'image',
        {
          alt: `Hup asset image | ${activeText.slice(0, 30)}...`,
          width: dimensions.width,
          height: dimensions.height,
        },
        partId
      )
      return
    }

    // Force plain-text paste so clipboard HTML doesn't corrupt the editor
    const text = event.clipboardData.getData('text/plain')
    if (!text) return
    event.preventDefault()
    insertTextAtCaret(text)
  }

  // Toggle bold/italic using Selection + Range (no deprecated execCommand)
  const applyFormat = (tag) => {
    const editor = editorRef.current
    if (!editor) return

    const selection = window.getSelection()
    if (!selection || !selection.rangeCount) return

    const range = selection.getRangeAt(0)

    // Toggle off if the selection/cursor is already inside this tag
    let node = selection.anchorNode
    while (node && node !== editor) {
      if (node.nodeName.toLowerCase() === tag) {
        if (range.collapsed) {
          // Cursor only — insert a plain-text node after the tag so the browser
          // doesn't inherit its formatting for subsequent typing.
          const zws = document.createTextNode('​')
          node.parentNode.insertBefore(zws, node.nextSibling)
          const newRange = document.createRange()
          newRange.setStart(zws, 1)
          newRange.collapse(true)
          selection.removeAllRanges()
          selection.addRange(newRange)
          editor.focus()
          return
        }
        // Text is selected — unwrap to strip formatting from the selection
        const parent = node.parentNode
        while (node.firstChild) parent.insertBefore(node.firstChild, node)
        parent.removeChild(node)
        handleEditorInput()
        editor.focus()
        return
      }
      node = node.parentNode
    }

    // Wrap selection in the tag
    if (!range.collapsed) {
      const el = document.createElement(tag)
      try {
        range.surroundContents(el)
      } catch {
        // surroundContents throws when selection crosses element boundaries
        el.appendChild(range.extractContents())
        range.insertNode(el)
      }
      selection.removeAllRanges()
      const newRange = document.createRange()
      newRange.selectNodeContents(el)
      selection.addRange(newRange)
    }

    handleEditorInput()
    editor.focus()
  }

  // The loading card in the toast stack covers the metadata pin at submit — the sheet scrolls,
  // so an inline row is often off-screen exactly when it matters. Attachment transfers do not
  // use it: each reports on its own tile. Ref-counted so overlapping callers share one card.
  const uploadCountRef = useRef(0)
  const uploadToastRef = useRef(null)

  const beginUpload = (label = 'Uploading post...') => {
    uploadCountRef.current += 1
    if (uploadCountRef.current === 1) uploadToastRef.current = toast(label, 'loading')
  }

  const endUpload = () => {
    uploadCountRef.current = Math.max(0, uploadCountRef.current - 1)
    if (uploadCountRef.current > 0) return
    uploadToastRef.current?.dismiss()
    uploadToastRef.current = null
  }

  // A composer that closes mid-upload would otherwise leave the loading card up forever
  useEffect(
    () => () => {
      uploadToastRef.current?.dismiss()
      uploadToastRef.current = null
    },
    []
  )

  // Found by upload id wherever its tile sits, so a transfer keeps reporting to its own part
  // whichever part the author has moved on to. Parts without the tile keep their identity.
  const updateMediaItem = (uploadId, update) => {
    const apply = (content) =>
      content.elements[1].data.items.some((item) => item.uploadId === uploadId)
        ? withMediaItems(content, (items) => items.map((item) => (item.uploadId === uploadId ? update(item) : item)))
        : content
    setPostContent(apply)
    setThreadParts((parts) => {
      let changed = false
      const next = parts.map((part) => {
        const content = apply(part.content)
        if (content === part.content) return part
        changed = true
        return { ...part, content }
      })
      return changed ? next : parts
    })
  }

  // Moves one attachment's bytes behind its tile. Resolves with what the tile needs once the
  // transfer lands, null when it failed or was cancelled — submit awaits these and treats null
  // as a reason to stop. Progress only reaches state when the whole percent changes, so a fast
  // transfer does not re-render the composer a few hundred times.
  const startUpload = (uploadId, file, mediaType) => {
    const controller = new AbortController()
    /* A retry reuses the entry's optimised file rather than encoding the clip a second time */
    const entry = { file, mediaType, controller, optimized: uploadsRef.current.get(uploadId)?.optimized, promise: null }
    uploadsRef.current.set(uploadId, entry)

    let lastPercent = -1
    const reportProgress = (fraction) => {
      const percent = Math.floor(fraction * 100)
      if (percent === lastPercent) return
      lastPercent = percent
      updateMediaItem(uploadId, (item) => ({ ...item, progress: fraction }))
    }

    const promise = (async () => {
      try {
        /* The still is captured from the original while the rest runs — it only needs the local file */
        const posterCapture = mediaType === 'video' ? captureVideoPoster(file) : null

        /* Video is re-encoded for the web first (see lib/videoOptimizer): a fraction of the bytes,
           and H.264 plays where an iPhone's HEVC .mov does not. Falls back to the original whenever
           the browser can't do it, so the tile just skips straight to uploading. */
        let upload = file
        if (mediaType === 'video' && canOptimizeVideo()) {
          if (!entry.optimized) {
            updateMediaItem(uploadId, (item) => ({ ...item, status: 'optimizing', progress: 0 }))
            const result = await optimizeVideo(file, { signal: controller.signal, onProgress: reportProgress })
            entry.optimized = result ?? { file }
            lastPercent = -1
          }
          if (entry.optimized.file !== file) {
            upload = entry.optimized.file
            const { width, height } = entry.optimized
            updateMediaItem(uploadId, (item) => ({ ...item, mimeType: upload.type, width, height }))
          }
          updateMediaItem(uploadId, (item) => ({ ...item, status: 'uploading', progress: 0 }))
        }

        const storageMode = getPostStoragePreference()
        const cid = await uploadToIPFS(upload, { signal: controller.signal, onProgress: reportProgress, address, storageMode })

        /* A still, pinned separately, so feed cards render a thumbnail without pulling the video
           through a gateway, plus the inline preview that paints before the still arrives. Best-effort
           from the original; when the browser could not decode that (an iPhone HEVC .mov on Chrome)
           the H.264 rendition it just produced can be decoded, so try again on that one. */
        let poster
        let preview
        let captured = posterCapture ? await posterCapture : null
        if (!captured && upload !== file) captured = await captureVideoPoster(upload)
        if (captured) {
          preview = captured.preview
          poster = await uploadToIPFS(captured.file, { signal: controller.signal, storageMode }).catch(() => undefined)
        }

        updateMediaItem(uploadId, ({ status, progress, error, ...item }) => ({ ...item, cid, poster, preview }))
        return { uploadId, cid, poster, preview }
      } catch (error) {
        if (error?.name === 'AbortError') return null
        console.error('Trouble uploading file:', error)
        const message = shortUploadError(error, 'Error uploading file')
        toast(message, 'error')
        updateMediaItem(uploadId, (item) => ({ ...item, status: 'failed', progress: 0, error: message }))
        return null
      }
    })()

    entry.promise = promise
    return promise
  }

  // Every attachment starts as a tile with a blob-URL preview and no cid, and the upload runs
  // behind it — nothing in the composer waits for the bytes
  const attachFile = (file, mediaType, meta, partId = activePartRef.current) => {
    const uploadId = newUploadId()
    const item = {
      uploadId,
      type: mediaType,
      alt: meta.alt,
      storage: 'IPFS',
      mimeType: file.type,
      localUrl: URL.createObjectURL(file),
      width: meta.width,
      height: meta.height,
      duration: meta.duration,
      // Only ever set, never false — older posts stay indistinguishable from ones with no credential
      aiGenerated: meta.aiGenerated || undefined,
      spoiler: false,
      status: 'uploading',
      progress: 0,
    }
    setPartContent(partId, (prevContent) => withMediaItems(prevContent, (items) => [...items, item]))
    startUpload(uploadId, file, mediaType)
  }

  const retryUpload = (uploadId) => {
    const upload = uploadsRef.current.get(uploadId)
    if (!upload) return
    updateMediaItem(uploadId, ({ error, ...item }) => ({ ...item, status: 'uploading', progress: 0 }))
    startUpload(uploadId, upload.file, upload.mediaType)
  }

  const uploadObjectToIPFS = async (json) => {
    beginUpload('Uploading post...')
    try {
      const uploadRequest = await fetch(getPostStoragePreference() === 'hosted' ? '/api/post-storage' : '/api/ipfs/object', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(json),
      })
      if (!uploadRequest.ok) {
        const errorData = await uploadRequest.json().catch(() => ({}))
        throw new Error(errorData.error || `Upload failed with status ${uploadRequest.status}`)
      }
      return uploadRequest.json()
    } catch (error) {
      console.error('Trouble uploading post metadata:', error)
      toast(shortUploadError(error, 'Error uploading post metadata'), 'error')
      throw error
    } finally {
      endUpload()
    }
  }

  const triggerFileInput = (type) => {
    if (activeMediaItems.length >= MAX_MEDIA_ITEMS) {
      toast(`Maximum ${MAX_MEDIA_ITEMS} media items reached`, 'error')
      return
    }
    setSelectedMediaType(type)
    if (fileInputRef.current) {
      fileInputRef.current.accept = type === 'image' ? 'image/*' : type === 'video' ? 'video/*' : 'audio/*'
      fileInputRef.current.multiple = type === 'image'
      fileInputRef.current.click()
    }
  }

  const readMediaDimensions = (file, type) => {
    return new Promise((resolve) => {
      const localUrl = URL.createObjectURL(file)
      if (type === 'image') {
        const img = new Image()
        img.onload = () => { URL.revokeObjectURL(localUrl); resolve({ width: img.naturalWidth, height: img.naturalHeight }) }
        img.onerror = () => { URL.revokeObjectURL(localUrl); resolve({ width: undefined, height: undefined }) }
        img.src = localUrl
      } else if (type === 'video') {
        const video = document.createElement('video')
        video.preload = 'metadata'
        video.onloadedmetadata = () => { URL.revokeObjectURL(localUrl); resolve({ width: video.videoWidth, height: video.videoHeight, duration: video.duration }) }
        video.onerror = () => { URL.revokeObjectURL(localUrl); resolve({ width: undefined, height: undefined, duration: 0 }) }
        video.src = localUrl
      } else if (type === 'audio') {
        const audio = document.createElement('audio')
        audio.preload = 'metadata'
        audio.onloadedmetadata = () => { URL.revokeObjectURL(localUrl); resolve({ duration: audio.duration }) }
        audio.onerror = () => { URL.revokeObjectURL(localUrl); resolve({ duration: 0 }) }
        audio.src = localUrl
      } else {
        resolve({ width: undefined, height: undefined })
      }
    })
  }

  const getMediaDimensions = (file, type) =>
    Promise.race([
      readMediaDimensions(file, type),
      new Promise((resolve) =>
        setTimeout(() => resolve({ width: undefined, height: undefined, duration: 0 }), MEDIA_PROBE_TIMEOUT_MS)
      ),
    ])

  // The one ingest path for attachments, whether the author picked them or the OS share
  // sheet handed them over. `expectedType` holds the picker to the kind it asked for; a
  // share passes null, so each file is classified by its own MIME type instead.
  const ingestFiles = async (files, expectedType) => {
    if (!files.length) return
    setShowVideoLimit(false)

    // Pinned up front: the probes below await, and the files belong to the part that asked for them
    const partId = activePartRef.current
    const remainingSlots = MAX_MEDIA_ITEMS - activeMediaItems.length
    if (remainingSlots <= 0) {
      toast(`Maximum ${MAX_MEDIA_ITEMS} media items reached`, 'error')
      return
    }

    const filesToProcess = files.slice(0, remainingSlots)
    if (files.length > remainingSlots) {
      toast(`Only ${remainingSlots} slot(s) remaining — processing first ${remainingSlots} file(s)`, 'info')
    }

    for (const file of filesToProcess) {
      const mediaType = getMediaType(file)
      if (!mediaType) {
        toast(`"${file.name}" isn't an image, video, or audio file`, 'error')
        continue
      }
      if (expectedType && mediaType !== expectedType) {
        toast(`Please select a ${expectedType} file`, 'error')
        continue
      }

      // Classified first: video carries a much larger ceiling than an image does
      const maxSizeMb = getMaxSizeMb(mediaType, isPremium)
      const sizeInMB = file.size / (1024 * 1024)
      if (sizeInMB > maxSizeMb) {
        if (mediaType === 'video' && !isPremium && premiumLive && sizeInMB <= PREMIUM_VIDEO_MB) {
          setShowVideoLimit(true)
          continue
        }
        toast(`"${file.name}" exceeds the ${maxSizeMb}MB limit`, 'error')
        continue
      }

      // Provenance is scanned on the original file: the video path re-encodes, which strips metadata
      const [dimensions, provenance] = await Promise.all([
        getMediaDimensions(file, mediaType),
        detectAiProvenance(file),
      ])
      attachFile(
        file,
        mediaType,
        {
          alt: `Hup asset ${mediaType} | ${activeText.slice(0, 30)}...`,
          width: dimensions.width,
          height: dimensions.height,
          duration: mediaType !== 'image' ? (dimensions.duration || 0) : undefined,
          aiGenerated: provenance.aiGenerated,
        },
        partId
      )
    }
  }

  const handleFileSelect = async (event) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    await ingestFiles(files, selectedMediaType)
  }

  const openGifPicker = () => {
    if (activeMediaItems.length >= MAX_MEDIA_ITEMS) {
      toast(`Maximum ${MAX_MEDIA_ITEMS} media items reached`, 'error')
      return
    }
    gifPickerRef.current?.open()
  }

  // A picked GIF flows through the same IPFS pipeline as uploaded files, so the
  // feed renders it like any other image and the post never depends on Giphy's CDN
  const handleGifSelect = async (gif) => {
    if (activeMediaItems.length >= MAX_MEDIA_ITEMS) {
      toast(`Maximum ${MAX_MEDIA_ITEMS} media items reached`, 'error')
      return
    }

    // The picker took focus but left the active part alone; pin it before the download awaits
    const partId = activePartRef.current
    try {
      const response = await fetch(gif.full.url)
      if (!response.ok) throw new Error('GIF download failed')
      const blob = await response.blob()
      const sizeInMB = blob.size / (1024 * 1024)
      if (sizeInMB > MAX_MEDIA_SIZE_MB) {
        toast(`GIF exceeds the ${MAX_MEDIA_SIZE_MB}MB limit`, 'error')
        return
      }

      const file = new File([blob], `giphy-${gif.id}.gif`, { type: 'image/gif' })
      attachFile(
        file,
        'image',
        {
          alt: gif.title || 'GIF',
          width: gif.full.width || undefined,
          height: gif.full.height || undefined,
        },
        partId
      )
    } catch (error) {
      console.error('Trouble adding GIF:', error)
      toast(shortUploadError(error, 'Error adding GIF'), 'error')
    }
  }

  // Lets go of a tile's preview and, mid-transfer, its upload — nobody will reference what it pins
  function releaseMediaItem(item) {
    if (item?.localUrl) URL.revokeObjectURL(item.localUrl)
    if (item?.uploadId) {
      uploadsRef.current.get(item.uploadId)?.controller.abort()
      uploadsRef.current.delete(item.uploadId)
    }
  }

  const handleRemoveMedia = (itemIndex, partId = null) => {
    const items = partId ? partMedia(threadParts.find((part) => part.id === partId)) : mediaItems
    releaseMediaItem(items[itemIndex])
    setPartContent(partId, (prevContent) => withMediaItems(prevContent, (current) => current.filter((_, index) => index !== itemIndex)))
  }

  const handleMoveMedia = (from, to, partId = null) => {
    setPartContent(partId, (prevContent) => withMediaItems(prevContent, (items) => moveVisualItem(items, from, to)))
  }

  const toggleSpoiler = (itemIndex, partId = null) => {
    setPartContent(partId, (prevContent) =>
      withMediaItems(prevContent, (items) => items.map((item, index) => (index === itemIndex ? { ...item, spoiler: !item.spoiler } : item)))
    )
  }

  // Alt text editor: which tile it's describing, and the draft. Saving an empty draft falls back
  // to the generated description so the post never ships an image with no alt at all.
  const [altEditor, setAltEditor] = useState(null)
  const altDialogRef = useRef(null)

  const openAltEditor = (itemIndex, partId, item) => {
    setAltEditor({ index: itemIndex, partId, draft: hasCustomAlt(item) ? item.alt : '', fallback: item.alt || '' })
    altDialogRef.current?.open()
  }

  const saveAltText = () => {
    if (!altEditor) return
    const { index: itemIndex, partId, draft, fallback } = altEditor
    const alt = draft.trim() || fallback
    setPartContent(partId, (prevContent) =>
      withMediaItems(prevContent, (items) => items.map((item, index) => (index === itemIndex ? { ...item, alt } : item)))
    )
    altDialogRef.current?.close()
  }

  useEffect(() => {
    if (moderationWarning) moderationDialogRef.current?.open()
  }, [moderationWarning])

  /**
   * Ends the composer the moment the submission is out of the author's hands — the wallet
   * returned a hash, the relayer took the request, or the cluster took the transaction. Waiting
   * for the chain to confirm kept people staring at a spinner for something they had already
   * done, so the wait now happens behind them, in the feed.
   *
   * @param {{txHash?: string, signature?: string}} [receipt] Whichever handle this path produced.
   */
  const finishSubmission = useCallback(
    ({ txHash = null, signature = null } = {}) => {
      // Same slot, same rule as the persist effects below: a recovered composer neither writes
      // the draft nor clears it, because by now it may belong to a different post
      if (canPersistDraft && !restoreState) {
        clearPostDrafts(draftScope)
      }

      // Handed to a module-scope tracker, not awaited here: the composer unmounts on the next
      // line, so the receipt watch, the loading toast and the indexer poll all have to live
      // outside it. Clearing the ref also makes a second call a no-op rather than a second toast.
      const pending = pendingPublishRef.current
      pendingPublishRef.current = null
      // onConfirmed travels with it instead of firing here: its callers bump a comment count or
      // reload a community feed, and neither should happen for a post that never landed.
      // A task post is funded once it exists: HupTasks keys the escrow by the indexed post id
      const terms = actionType === 'post' ? hupTask : null
      const onIndexed = terms
        ? (found) => {
            onConfirmed?.(found)
            if (found?.id) requestTaskFunding({ networkId: Number(pending?.networkId), postId: String(found.id), terms })
          }
        : onConfirmed
      // A thread's later parts are replies to this one, so they can only start once it has an id.
      // The whole thread shares one toast, and a new post's ghost card holds its place in the feed
      // until the last part lands — the feed shows the thread once, whole.
      // A backgrounded submission already opened both at the tap; the tracker takes them over.
      const thread = pending?.thread
      const threadCopy = thread ? threadPartCopy(thread.start, thread.total) : null
      const earlyGhostId = earlyGhostIdRef.current
      const handle = publishHandleRef.current ?? (thread ? toast(threadCopy.pending, 'loading') : null)
      const ghostId = pending?.kind === 'post' ? (earlyGhostId ?? `${pending.networkId}:${pending.metadata}`) : null
      const onFirstIndexed = thread
        ? (found) => {
            onIndexed?.(found)
            if (found?.id) continueThread({ ...thread, parent: found, handle, ghostId })
          }
        : onIndexed
      if (pending) {
        trackPostPublication({
          ...pending,
          copy: threadCopy,
          handle,
          ghostId: earlyGhostId,
          settles: !thread,
          txHash,
          signature,
          onIndexed: onFirstIndexed,
        })
      }

      if (!backgroundRef.current) handleClose()
    },
    [actionType, canPersistDraft, draftScope, handleClose, hupTask, onConfirmed, restoreState]
  )

  /**
   * Relays `create` or `update` through our forwarder so the author pays no gas. Returns the
   * relayed transaction hash, or null when the relay is unavailable for this wallet or network,
   * leaving the caller to send the transaction the usual way.
   */
  const tryGaslessHupAction = async (functionName, args) => {
    if (!isGaslessEnabled(targetChainId) || !targetChain || !targetPublicClient) return null

    try {
      const session = await isSessionActive({ userAddress: address, publicClient: targetPublicClient })

      // The hash is what lets the tracker tell a relayed post that reverted from one the indexer
      // is merely slow to see — without it, a failed relay could only ever time out
      return await relayHupAction({
        chain: targetChain,
        publicClient: targetPublicClient,
        owner: address,
        functionName,
        args,
        // The action, not the hook: this may resolve after the composer has closed
        signTypedDataAsync: (request) => signTypedData(config, request),
        useSessionKey: session.active,
      })
    } catch (err) {
      // A cooldown is an answer, not a failure — falling through would charge the author for
      // a post they were just told to retry in a moment
      if (err.code === 'RELAY_COOLDOWN') throw err

      // A relayer hiccup is never fatal — the wallet path still works, so this only
      // decides who pays for the post
      console.warn('Gasless post unavailable:', err.message)
      return null
    }
  }

  /**
   * The Solana counterpart of the four write branches below: one instruction, sponsored by the
   * relay where it serves the cluster (posts, comments, quotes), otherwise signed and paid by
   * the Solana wallet. Edits are sponsored too, as on EVM. Resolves as soon as the cluster has
   * taken the transaction — confirmation is the tracker's job, exactly as on EVM.
   * @param {string} metadata The pinned metadata CID.
   * @returns {Promise<string>} The base58 signature.
   */
  const submitSolana = async (metadata) => {
    const signer = solanaWallet.getSigner()
    if (!signer) throw new Error('Connect a Solana wallet before posting')

    const networkId = Number(targetChainId)
    const actor = signer.account.address

    if (actionType === 'edit') {
      const { signature } = await sendHupAction({
        networkId,
        signer,
        onCooldown: 'throw',
        confirm: false,
        instructions: [hupInstruction.update({ networkId, actor, id: existingPost.id, metadata, allowComments })],
      })
      return signature
    }

    // Comments carry their parent; quotes are plain posts whose target rides in the content JSON
    const { treasury } = await readHupConfig(networkId)
    const instruction = hupInstruction.create({
      networkId,
      creator: actor,
      treasury,
      kind: isComment ? HUP_SOLANA_KIND.COMMENT : HUP_SOLANA_KIND.POST,
      parentId: isComment ? replyTarget.id : 0,
      metadata,
      allowComments,
    })

    // A cooldown is an answer, not a failure — the author was just told to wait
    const { signature } = await sendHupAction({ networkId, signer, instructions: [instruction], onCooldown: 'throw', confirm: false })
    return signature
  }

  /**
   * The Schedule path. The metadata is pinned exactly as for a live post, then the author signs,
   * with their own wallet, the one request that publishes it at the chosen time. The relayer holds
   * that signature and sends it when due, so nobody has to be online (lib/scheduledPosts.js).
   * Declining the signature schedules nothing and leaves the composer as it was.
   */
  const scheduleForLater = async ({ metadata, content }) => {
    let signed
    try {
      signed = await signScheduledPost({
        chainId: targetChainId,
        publicClient: targetPublicClient,
        owner: address,
        metadata,
        allowComments,
        scheduledAt,
        nonce: randomNonce(),
        signTypedDataAsync,
        signMessageAsync,
      })
    } catch (error) {
      const declined = /rejected|denied|cancel/i.test(error?.shortMessage || error?.message || '') || error?.code === 4001
      toast(declined ? 'Not scheduled: the signature was declined' : error.shortMessage || error.message || 'Could not sign the scheduled post', 'error')
      return
    }

    await createScheduledPost({
      networkId: targetChainId,
      metadata,
      content,
      allowComments,
      quoteOf: isQuote ? String(quoteTarget.id) : null,
      scheduledAt,
      timeZone: scheduleTimeZone,
      ...signed,
    })

    // The post is out of the draft slot the moment it is recorded — same rule as finishSubmission
    if (canPersistDraft && !restoreState) {
      clearPostDrafts(draftScope)
    }

    toast(`Scheduled for ${formatWillSend(scheduledAt)}. It goes onchain then, even if you're offline.`, 'success')
    pokeScheduledRunner()
    handleClose()
  }

  const handleCreatePost = async (event) => {
    event.preventDefault()

    if (isSolanaTarget ? !solanaWallet.address : !isConnected || !address) {
      toast(isSolanaTarget ? 'Connect a Solana wallet before posting' : 'Connect your wallet before posting', 'error')
      return
    }

    // Bail before the IPFS upload — signing on the wrong network can only fail
    if (isWrongChain) {
      toast(`Switch your wallet to ${targetChain?.name || 'the right network'} first`, 'error')
      return
    }

    // Same reason: a sponsored post or edit still cooling down should not pin its media first.
    // A scheduled post never goes through the live relay, so its throttle does not apply.
    const cooldown = isScheduled ? 0 : gaslessCooldown(actionType === 'edit' ? 'update' : 'create', targetChainId, signerAddress)
    if (cooldown > 0) {
      toast(`Slow down — you can ${actionType === 'edit' ? 'edit' : 'post'} again in ${formatWait(cooldown)}.`, 'error')
      return
    }

    if (!hasPostBody) {
      placeCaretAtEnd(mainEditorRef.current)
      return
    }

    if (isTextOverLimit || isThreadOverLimit) {
      toast(`Post is too long. Maximum ${MAX_POST_LENGTH} characters`, 'error')
      return
    }

    // What comes back if anything after the tap stops the submission: the plaintext as written.
    // A tile still uploading has no cid to come back with yet, so only finished ones do until the
    // uploads settle (below, where this is replaced by the full payload).
    const startPart = restoreState?.threadStart ?? 1
    const totalParts = startPart + threadBodies.length
    let recoveryState = {
      content: getSerializablePostContent(postContent),
      allowComments,
      thread: threadBodies.map((part) => getSerializablePostContent(part.content)),
      threadStart: startPart,
      pickedCommunity: canPickCommunity ? pickedCommunity : null,
    }
    const recoveryProps = { actionType, existingPost, replyTarget, quoteTarget, communityTarget: communityTargetProp, onConfirmed }

    // Ends a submission that will not go out. In an open composer a toast says why; once the
    // composer has closed, the publishing toast turns into that message and the composer comes
    // back holding everything that was written. `message` null: the reason was already shown.
    const bail = (message, extraState = null) => {
      if (!backgroundRef.current) {
        if (message) toast(message, 'error')
        return
      }
      if (!message) publishHandleRef.current?.dismiss()
      else if (!publishHandleRef.current?.update(message, 'error')) toast(message, 'error')
      if (earlyGhostIdRef.current) removePendingPost(earlyGhostIdRef.current)
      useComposerStore.getState().restoreComposer({ props: recoveryProps, state: { ...recoveryState, ...extraState } })
    }

    // Everything left can take a while (uploads, moderation, the pin, the signature), and none of
    // it needs the composer open. A new post, thread, reply or quote closes now: its toast and,
    // for a post, its ghost card show it going out. An edit rewrites a card already on screen and
    // a schedule settles in here, so both keep the composer until they are done.
    if (actionType !== 'edit' && !isScheduled) {
      publishHandleRef.current = toast(
        totalParts > 1 ? threadPartCopy(startPart, totalParts).pending : isComment ? 'Publishing your reply…' : 'Publishing your post…',
        'loading'
      )
      if (!isComment) {
        earlyGhostIdRef.current = `draft:${newUploadId()}`
        addPendingPost({
          id: earlyGhostIdRef.current,
          networkId: Number(targetChainId),
          author: signerAddress,
          metadata: null,
          content: { ...recoveryState.content, thread: totalParts > 1 ? { part: 1, of: totalParts } : undefined },
          createdAt: nowSeconds(),
          status: 'publishing',
          resolvedKey: null,
          held: totalParts > 1,
        })
      }
      // Out of the draft slot now, not on the hash: a composer opened meanwhile must start empty
      // rather than offer the same words again. A failure brings them back through the recovery.
      if (canPersistDraft && !restoreState) {
        clearPostDrafts(draftScope)
      }
      backgroundRef.current = true
      handleClose()
    }

    setIsSubmitting(true)
    try {
      // Checked before anything is pinned: a schedule that cannot be taken should cost nothing
      if (isScheduled) {
        if (scheduledAt < nowSeconds() + SCHEDULE_MIN_LEAD_S) {
          toast('That time has passed, pick a new one', 'error')
          scheduleDialogRef.current?.open()
          return
        }
        if (!(await isSchedulingLive({ networkId: targetChainId, publicClient: targetPublicClient }))) {
          toast(`Scheduling isn't live on ${targetChain?.name || 'this network'} yet`, 'error')
          return
        }
      }

      // Tiles still uploading are collected here rather than gating the button: the author
      // finished writing while the bytes moved, and Post simply waits for the last of them
      const pendingIds = allMediaItems.filter(isTransferring).map((item) => item.uploadId)
      const uploaded = await Promise.all(pendingIds.map((uploadId) => uploadsRef.current.get(uploadId)?.promise ?? null))
      if (uploaded.some((result) => !result)) {
        bail(backgroundRef.current ? 'An attachment failed to upload — add it again' : 'An attachment failed to upload — retry or remove it')
        return
      }

      const serializableContent = getSerializablePostContent(withUploadResults(postContent, uploaded))

      // Sanitize at the last exit before publication: typed/pasted text can carry lone
      // surrogates the initial-state factory never sees
      if (serializableContent?.elements?.[0]?.data) {
        serializableContent.elements[0].data.text = stripLoneSurrogates(serializableContent.elements[0].data.text)
      }

      // Quotes are regular posts carrying a `quoteOf` key in their content JSON —
      // the contract rejects metadata on reposts and parent ids on posts, so the
      // reference can only travel inside the content payload (see isQuotePost in lib/content)
      if (isQuote) serializableContent.quoteOf = String(quoteTarget.id)

      // NFT listings travel the same way — the onchain listing already exists (created in
      // SellNftModal); the content JSON only carries the reference TradeCard resolves live
      if (nftListing) serializableContent.nftListing = nftListing

      // Prediction markets too — the market already exists onchain; PredictCard resolves
      // the reference from the indexed API
      if (predictMarket) serializableContent.predictMarket = predictMarket

      // NFT drops as well — the drop already exists onchain (created at /drops/create);
      // DropCard resolves supply and phase state live so the post never carries stale numbers
      if (nftDrop) serializableContent.nftDrop = nftDrop

      // Mini apps as well — MiniAppEmbed resolves the frame URL at render time, so an app
      // that later loses its embeddable grant stops rendering without touching stored posts
      if (miniApp) serializableContent.miniApp = miniApp
      if (song) serializableContent.song = song

      // Tokens to trade carry no onchain object at all — just which tokens and the author's
      // rate. TokenTradeCard resolves decimals, balances and price live, and pays the fee to
      // the post's signed author rather than to anything named in here.
      if (tokenTrade) serializableContent.tokenTrade = tokenTrade

      // Community proposals the same: only the reference — ProposalEmbed reads the tally live
      if (proposal) serializableContent.proposal = proposal

      // Articles the same way — the body is already pinned under its own CID by the editor, and
      // only the card travels here. ArticleCard renders from these fields alone; the reader page
      // is the only thing that ever fetches the body.
      if (article) serializableContent.article = article

      // Polls as well — the poll already exists onchain (opened in CreatePollDialog); PollCard
      // resolves the tally live, so a post never carries a count that has since moved
      if (poll) serializableContent.poll = poll
      if (hupFund) serializableContent.hupFund = hupFund
      if (hupTask) serializableContent.hupTask = hupTask

      // Edits rebuild the payload from the composer's text/media state, so reference keys
      // that only exist in the stored JSON must be carried over or the edit erases them
      if (actionType === 'edit') {
        const existingContent = getContentPayload(existingPost)
        if (existingContent?.quoteOf) serializableContent.quoteOf = existingContent.quoteOf
        if (existingContent?.communityId) serializableContent.communityId = existingContent.communityId
        if (existingContent?.thread) serializableContent.thread = existingContent.thread
      }

      // Every part of a thread says where it sits — { part, of } — which is how the post page
      // tells the author's thread apart from a later reply to themselves and draws it as one
      // piece. Ids can't go in: none exist yet when the parts are pinned. Set (or cleared) on
      // every new submission, so a recovered composer whose parts were removed loses the marker.
      // A part that failed mid-thread comes back as its own composer (lib/threadPublication), and
      // numbers on from where the thread broke rather than starting over at 1
      const threadStart = restoreState?.threadStart ?? 1
      const threadTotal = threadStart + threadBodies.length
      if (actionType !== 'edit') serializableContent.thread = threadTotal > 1 ? { part: threadStart, of: threadTotal } : undefined

      // The rest of a thread goes through the same checks as the first part, all of it before
      // anything is signed — a later part can't be stopped once part one is out. Built without
      // touching state: the text element is copied, not rewritten in place.
      const threadContents = threadBodies.map((part, partIndex) => {
        const content = getSerializablePostContent(withUploadResults(part.content, uploaded))
        return {
          ...content,
          elements: content.elements.map((element, index) =>
            index === 0 ? { ...element, data: { ...element.data, text: stripLoneSurrogates(element.data.text) } } : element
          ),
          thread: { part: threadStart + partIndex + 1, of: threadTotal },
        }
      })

      // From here a failure brings back the whole payload, attachments and uploaded media included
      recoveryState = { ...recoveryState, content: serializableContent, thread: threadContents }

      // A sealed envelope carries the marker in the clear as well: the server has to find the
      // parts without the community key. It says only "part 2 of 3", nothing of what was written.
      const withThreadMarker = (sealed, content) => (sealed?.encrypted && content.thread ? { ...sealed, thread: content.thread } : sealed)

      const verdicts = await Promise.all(
        [serializableContent, ...threadContents].map(async (content) => {
          const moderationRes = await fetch('/api/moderation/check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content }),
          })
          return moderationRes.json().catch(() => ({}))
        })
      )
      // Block tier (CSAM, explicit sexual imagery) has no override — pinning it to IPFS
      // would make the platform itself the host
      if (verdicts.some((moderation) => moderation?.blocked)) {
        bail('This content can’t be published on Hup.')
        return
      }
      // A composer that came back over a flag already carries the author's answer
      if (verdicts.some((moderation) => moderation?.flagged) && !restoreState?.moderationAccepted) {
        // Advisory, never a gate — the author always keeps the final say. Flagged posts are
        // still labeled by the indexer (moderation_flagged) so clients can blur or collapse them.
        const categories = [...new Set(verdicts.flatMap((moderation) => (moderation?.flagged ? moderation.categories || [] : [])))]
        // The warning lives in the composer, which has closed: it comes back to ask, and posting
        // from it again is the author saying yes
        if (backgroundRef.current) {
          bail(`Flagged as sensitive${categories.length ? ` (${categories.join(', ')})` : ''}. Post again to publish it anyway.`, { moderationAccepted: true })
          return
        }
        const proceed = await new Promise((resolve) => {
          moderationDecisionRef.current = false
          setModerationWarning({ categories, resolve })
        })
        setModerationWarning(null)
        if (!proceed) return
      }

      // Community submissions (posts, replies, quotes) are sealed/tagged after moderation
      // (moderation must see plaintext) and before upload. null = blocked (toast already shown).
      let contentForUpload = serializableContent
      if (communityContext && actionType !== 'edit') {
        contentForUpload = withThreadMarker(await sealForCommunity(serializableContent), serializableContent)
        if (contentForUpload === null) {
          bail(null)
          return
        }
      }

      if (sealsReply) {
        if (!taskSealKey) {
          bail('This sealed task is not funded yet, so your reply cannot be sealed. Try again once it is.')
          return
        }
        const envelope = await sealSubmission(stripAttachments(serializableContent), taskSealKey)
        contentForUpload = { ...createPostContent(SEALED_PLACEHOLDER), taskSubmission: envelope }
      }

      // Encrypted community posts are pinned without the author stamp: a rotated or leaked key
      // would otherwise attribute every message in the room
      if (!contentForUpload.encrypted) contentForUpload = withAuthor(contentForUpload, signerAddress)

      const resultIPFS = await uploadObjectToIPFS(contentForUpload)
      const metadata = resultIPFS.cid
      if (!metadata) throw new Error('CID not found')

      // Same pin, later transaction: the row is what the runner and the cron publish from
      if (isScheduled) {
        await scheduleForLater({ metadata, content: serializableContent })
        return
      }

      // Every later part is pinned now, sealed and stamped exactly like the first, so all that is
      // left once the composer closes is one transaction per part
      const threadPins = await Promise.all(
        threadContents.map(async (content) => {
          let partForUpload = communityContext ? withThreadMarker(await sealForCommunity(content), content) : content
          if (partForUpload === null) return null
          if (!partForUpload.encrypted) partForUpload = withAuthor(partForUpload, signerAddress)
          const { cid } = await uploadObjectToIPFS(partForUpload)
          if (!cid) throw new Error('CID not found')
          return { metadata: cid, content }
        })
      )
      if (threadPins.includes(null)) {
        bail(null)
        return
      }

      // The metadata URI is the one handle on this submission that works everywhere: it exists
      // before the transaction is sent (so the relayed path has it too), it is what the indexer
      // stores verbatim, and an edit rewrites it onto the row it already has.
      pendingPublishRef.current = {
        networkId: targetChainId,
        author: signerAddress,
        metadata,
        kind: actionType === 'edit' ? 'edit' : isComment ? 'reply' : 'post',
        parentId: isComment ? replyTarget?.id : null,
        // Everything needed to put this composer back if the chain rejects the transaction after
        // the author has already moved on. The content is the plaintext payload, never the sealed
        // one — a community post has to come back editable, not as ciphertext.
        recovery: {
          props: { actionType, existingPost, replyTarget, quoteTarget, communityTarget: communityTargetProp, onConfirmed },
          state: {
            content: serializableContent,
            allowComments,
            thread: threadContents,
            threadStart,
            pickedCommunity: canPickCommunity ? pickedCommunity : null,
          },
        },
        // What lib/threadPublication needs to send the later parts once this one is indexed. The
        // Solana signer is captured while the wallet is in hand; the composer is gone by then.
        thread: threadPins.length
          ? {
              parts: threadPins,
              start: threadStart,
              total: threadTotal,
              networkId: targetChainId,
              owner: signerAddress,
              chain: targetChain,
              publicClient: targetPublicClient,
              solanaSigner: isSolanaTarget ? solanaWallet.getSigner() : null,
              allowComments,
            }
          : null,
      }

      if (isSolanaTarget) {
        const signature = await submitSolana(metadata)
        finishSubmission({ signature })
        return
      }

      // The wallet handing back a hash is where the composer's job ends. Whether that transaction
      // succeeds is settled by lib/postPublication, long after this dialog has gone.
      // Awaited through the action, not a hook's onSuccess: the composer may be long gone by the
      // time the wallet answers, and a rejection has to reach the catch below
      const submitOnchain = async (request) => finishSubmission({ txHash: await writeContract(config, request) })

      if (actionType === 'edit') {
        // Edits must go back to the chain the post already lives on — the wallet's active chain
        // can be an entirely different network
        const postContractAddress = CONTRACTS[`chain${existingPost?.network_id}`]?.hup
        if (!postContractAddress) throw new Error('Contract configuration missing for network')
        const updateArgs = [address, existingPost.id, metadata, allowComments]
        const relayedHash = await tryGaslessHupAction('update', updateArgs)
        if (relayedHash) {
          finishSubmission({ txHash: relayedHash })
          return
        }
        await submitOnchain({
          abi,
          address: postContractAddress,
          functionName: 'update',
          args: updateArgs,
          chainId: targetChainId,
        })
      } else if (isComment) {
        // Replies must land on the same network as the post they target, not whatever chain the wallet happens to be on
        const targetContractAddress = CONTRACTS[`chain${replyTarget?.network_id}`]?.hup
        if (!targetContractAddress) throw new Error('Contract configuration missing for network')
        const createArgs = [address, ContentType.Comment, metadata, replyTarget.id, allowComments]
        const relayedHash = await tryGaslessHupAction('create', createArgs)
        if (relayedHash) {
          finishSubmission({ txHash: relayedHash })
          return
        }
        await submitOnchain({
          abi,
          address: targetContractAddress,
          functionName: 'create',
          args: createArgs,
          chainId: targetChainId,
        })
      } else if (isQuote) {
        // Quotes must land on the same network as the post they quote, so the id stays resolvable
        const targetContractAddress = CONTRACTS[`chain${quoteTarget?.network_id}`]?.hup
        if (!targetContractAddress) throw new Error('Contract configuration missing for network')
        const createArgs = [address, ContentType.Post, metadata, 0, allowComments]
        const relayedHash = await tryGaslessHupAction('create', createArgs)
        if (relayedHash) {
          finishSubmission({ txHash: relayedHash })
          return
        }
        await submitOnchain({
          abi,
          address: targetContractAddress,
          functionName: 'create',
          args: createArgs,
          chainId: targetChainId,
        })
      } else {
        // Community posts must land on the community's chain (like replies/quotes do), not
        // whatever chain the wallet happens to be on
        const postContractAddress = communityTarget
          ? CONTRACTS[`chain${communityTarget.networkId}`]?.hup
          : CONTRACTS[`chain${targetChainId}`]?.hup || process.env.NEXT_PUBLIC_CONTRACT_POST
        if (!postContractAddress) throw new Error('Contract configuration missing for network')
        const createArgs = [address, ContentType.Post, metadata, 0, allowComments]
        const relayedHash = await tryGaslessHupAction('create', createArgs)
        if (relayedHash) {
          finishSubmission({ txHash: relayedHash })
          return
        }
        await submitOnchain({
          abi,
          address: postContractAddress,
          functionName: 'create',
          args: createArgs,
          chainId: targetChainId,
        })
      }
    } catch (error) {
      console.error(error)
      // A declined signature, a relay that turned it down or a pin that failed all end the same
      // way: said in one sentence, and with the composer back if it had already closed
      bail(describeWalletError(error, { fallback: error?.shortMessage || error?.message || 'Unable to create post' }))
    } finally {
      setIsSubmitting(false)
    }
  }

  // Every part's tiles, so closing the composer revokes the previews of all of them
  useEffect(() => {
    mediaItemsRef.current = [...mediaItems, ...threadParts.flatMap(partMedia)]
  }, [mediaItems, threadParts])

  // Files handed over by the OS share sheet (app/share/page.jsx) attach themselves once the
  // composer mounts. Guarded by a ref, not the dependency list: ingesting uploads to IPFS,
  // and a second pass would pin every file twice.
  useEffect(() => {
    if (seededRef.current || !seedFiles?.length) return
    seededRef.current = true
    ingestFiles(Array.from(seedFiles), null)
  }, [seedFiles]) // eslint-disable-line react-hooks/exhaustive-deps

  // An entry point that already chose "GIF" (the post page's reply bar) lands in the picker
  // rather than making the user find the same button a second time. Waits for the composer's own
  // dialog (opened by the mount effect above, declared earlier so it runs first) — a picker shown
  // before it would sit under the composer in the top layer. Once only, like seedFiles.
  const gifStartedRef = useRef(false)
  useEffect(() => {
    if (!startWithGif || gifStartedRef.current || !dialogRef.current?.isOpen()) return
    gifStartedRef.current = true
    gifPickerRef.current?.open()
  }, [startWithGif, mounted, isWalletMissing])

  // A recovered composer never touches the draft keys. It is the second composer on screen
  // whenever the author started writing again while the transaction was in flight, and there is
  // only one draft slot — the post being written now owns it, not the one that already failed.
  const persistsDraft = mounted && canPersistDraft && !restoreState

  // Header Cancel asks before leaving anything behind: a post that keeps a draft offers to save
  // it (the autosave already did — "Don't save" is what clears it); one with no draft slot (edit,
  // quote, recovered) can only be discarded. An empty composer just closes.
  const closePromptRef = useRef(null)
  const closeChoiceRef = useRef(null)
  const hasAnyBody = hasPostBody || threadParts.some(partHasBody)
  const requestClose = () => {
    if (!hasAnyBody || isBusy) {
      handleClose()
      return
    }
    closeChoiceRef.current = null
    closePromptRef.current?.open()
  }
  const resolveClosePrompt = () => {
    const choice = closeChoiceRef.current
    closeChoiceRef.current = null
    if (!choice) return
    if (choice === 'discard' && persistsDraft) {
      try {
        clearPostDrafts(draftScope)
      } catch (error) {
        console.error('Failed to clear post draft:', error)
      }
    }
    handleClose()
  }

  // Persist the draft so an accidental refresh doesn't lose it — restored via loadDraftContent()
  useEffect(() => {
    if (!persistsDraft) return
    try {
      localStorage.setItem(getDraftStorageKey(draftScope), JSON.stringify(getSerializablePostContent(postContent)))
    } catch (error) {
      console.error('Failed to save post draft:', error)
    }
  }, [persistsDraft, postContent, draftScope])

  // And the thread's later parts. Empty parts are kept: "Add to thread" with nothing typed yet is
  // still where the author left off. No parts at all clears the slot.
  useEffect(() => {
    if (!persistsDraft) return
    try {
      if (threadParts.length) localStorage.setItem(getThreadDraftKey(draftScope), JSON.stringify(threadParts.map((part) => getSerializablePostContent(part.content))))
      else localStorage.removeItem(getThreadDraftKey(draftScope))
    } catch (error) {
      console.error('Failed to save thread draft:', error)
    }
  }, [persistsDraft, threadParts, draftScope])

  // Same idea for the attached poll, kept in its own key (see getAttachmentDraftKey)
  useEffect(() => {
    if (!persistsDraft) return
    try {
      if (poll || hupFund) localStorage.setItem(getAttachmentDraftKey(draftScope), JSON.stringify({ poll, hupFund }))
      else localStorage.removeItem(getAttachmentDraftKey(draftScope))
    } catch (error) {
      console.error('Failed to save post attachments:', error)
    }
  }, [persistsDraft, poll, hupFund, draftScope])

  useEffect(() => {
    const uploads = uploadsRef.current
    return () => {
      /* A closed composer has no tile to hand a cid to — stop the transfers with it. Unless the
         post went out with the composer's close: its submission is still waiting on them. */
      if (!backgroundRef.current) {
        uploads.forEach(({ controller }) => controller.abort())
        uploads.clear()
      }
      mediaItemsRef.current.forEach((item) => {
        if (item.localUrl) URL.revokeObjectURL(item.localUrl)
      })
    }
  }, [])

  // One part's tiles — the first part's or a later one's, so remove and spoiler know which
  const renderMedia = (items, partId) => {
    const visuals = items.filter((item) => item.type !== 'audio')
    const canReorder = visuals.length > 1
    return (
      <>
        {visuals.length > 0 && (
          <MediaStrip
            className={clsx(styles.mediaGrid, { [styles['mediaGrid--single']]: !canReorder })}
            disabled={isBusy}
            onMove={(from, to) => handleMoveMedia(from, to, partId)}
          >
            {items.map((item, index) => {
              if (item.type === 'audio') return null
              const mediaSrc = getMediaPreviewSrc(item)
              const isUploadingItem = isTransferring(item)
              const isFailedItem = item.status === 'failed'
              const percent = Math.floor((item.progress || 0) * 100)
              const aspectRatio = getTileRatio(item)
              const position = visuals.indexOf(item)
              return (
                <figure
                  key={`${item.uploadId || item.cid || item.localUrl || index}`}
                  className={clsx(styles.mediaItem, {
                    [styles['mediaItem--uploading']]: isUploadingItem,
                    [styles['mediaItem--failed']]: isFailedItem,
                    [styles['mediaItem--spoiler']]: item.spoiler,
                  })}
                  style={aspectRatio ? { aspectRatio } : undefined}
                >
                  {item.type === 'image' ? (
                    <img src={mediaSrc} alt={item.alt || ''} className={styles.mediaItem__media} draggable={false} data-drag-surface />
                  ) : (
                    <video src={mediaSrc} controls={!item.spoiler} className={styles.mediaItem__media} />
                  )}
                  {item.spoiler && (
                    <span className={styles.mediaItem__spoilerLabel}>
                      <EyeSlashIcon size={16} weight="bold" />
                      Spoiler
                    </span>
                  )}
                  {hasCustomAlt(item) && <span className={styles.mediaItem__altBadge}>ALT</span>}
                  {isUploadingItem && (
                    <span className={styles.mediaItem__badge}>
                      {item.status === 'optimizing' ? `Optimizing ${percent}%` : `${percent}%`}
                    </span>
                  )}
                  {isFailedItem && (
                    <span className={clsx(styles.mediaItem__badge, styles['mediaItem__badge--failed'])}>Upload failed</span>
                  )}
                  {isUploadingItem && (
                    <div
                      className={styles.mediaItem__progress}
                      role="progressbar"
                      aria-label="Upload progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                    >
                      <span className={styles.mediaItem__progressBar} style={{ width: `${percent}%` }} />
                    </div>
                  )}
                  {canReorder && (
                    <button
                      type="button"
                      className={styles.mediaItem__handle}
                      disabled={isBusy}
                      data-drag-handle
                      aria-label={`Reorder ${item.type} ${position + 1} of ${visuals.length}, use the left and right arrow keys`}
                      title="Drag to reorder"
                    >
                      <DotsSixVerticalIcon size={18} weight="bold" />
                    </button>
                  )}
                  {/* Controls float over the media and are always visible — there is no hover on a phone */}
                  <button
                    type="button"
                    className={styles.mediaItem__remove}
                    onClick={() => handleRemoveMedia(index, partId)}
                    aria-label={isUploadingItem ? 'Cancel upload' : 'Remove media'}
                    title={isUploadingItem ? 'Cancel upload' : 'Remove'}
                  >
                    <XIcon size={16} weight="bold" />
                  </button>
                  {isFailedItem ? (
                    <button
                      type="button"
                      className={clsx(styles.mediaItem__more, styles['mediaItem__more--retry'])}
                      onClick={() => retryUpload(item.uploadId)}
                      aria-label="Retry upload"
                      title="Retry upload"
                    >
                      <ArrowClockwiseIcon size={16} weight="bold" />
                    </button>
                  ) : (
                    <NativePopover
                      placement="top-start"
                      className={styles.mediaMenu}
                      trigger={
                        <button
                          type="button"
                          className={styles.mediaItem__more}
                          onMouseDown={(e) => e.preventDefault()}
                          aria-label="Media options"
                          title="Media options"
                        >
                          <DotsThreeIcon size={20} weight="bold" />
                        </button>
                      }
                    >
                      {({ close }) => (
                        <ul className={styles.mediaMenu__list}>
                          <li>
                            <button
                              type="button"
                              className={styles.mediaMenu__item}
                              onClick={() => {
                                close()
                                toggleSpoiler(index, partId)
                              }}
                            >
                              <span>{item.spoiler ? 'Remove spoiler' : 'Mark spoiler'}</span>
                              <EyeSlashIcon size={22} />
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              className={styles.mediaMenu__item}
                              onClick={() => {
                                close()
                                openAltEditor(index, partId, item)
                              }}
                            >
                              <span>{hasCustomAlt(item) ? 'Edit alt text' : 'Add alt text'}</span>
                              <TextAaIcon size={22} />
                            </button>
                          </li>
                          {canReorder && position > 0 && (
                            <li>
                              <button type="button" className={styles.mediaMenu__item} data-move={-1} disabled={isBusy} onClick={close}>
                                <span>Move earlier</span>
                                <ArrowLeftIcon size={22} />
                              </button>
                            </li>
                          )}
                          {canReorder && position < visuals.length - 1 && (
                            <li>
                              <button type="button" className={styles.mediaMenu__item} data-move={1} disabled={isBusy} onClick={close}>
                                <span>Move later</span>
                                <ArrowRightIcon size={22} />
                              </button>
                            </li>
                          )}
                        </ul>
                      )}
                    </NativePopover>
                  )}
                </figure>
              )
            })}
          </MediaStrip>
        )}

        {items.some((item) => item.type === 'audio') && (
          <div className={styles.audioList}>
            {items.map((item, index) => {
              if (item.type !== 'audio') return null
              const mediaSrc = getMediaPreviewSrc(item)
              return (
                <div
                  key={`${item.uploadId || item.cid || item.localUrl || index}`}
                  className={clsx(styles.audioListItem, {
                    [styles['audioListItem--uploading']]: item.status === 'uploading',
                    [styles['audioListItem--failed']]: item.status === 'failed',
                  })}
                >
                  <audio src={mediaSrc} controls />
                  {item.status === 'uploading' && (
                    <span className={styles.audioListItem__status}>{Math.floor((item.progress || 0) * 100)}%</span>
                  )}
                  {item.status === 'failed' && (
                    <button type="button" className={styles.audioRemoveButton} onClick={() => retryUpload(item.uploadId)} aria-label="Retry upload">
                      <ArrowClockwiseIcon size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.audioRemoveButton}
                    onClick={() => handleRemoveMedia(index, partId)}
                    aria-label={item.status === 'uploading' ? 'Cancel upload' : 'Remove audio'}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </>
    )
  }

  // The one tool row, drawn under whichever part has the cursor, as in Threads. A part removed
  // while active leaves activeContent on the first part, and the row with it.
  const toolbarPartId = activeContent === postContent ? null : activePartId
  const toolbar = (
    <div className={styles.toolbar} aria-label="Post tools">
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => triggerFileInput('image')} title="Image" aria-label="Add image" disabled={isBusy}>
        <ImageIcon size={20} />
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => triggerFileInput('video')} title="Video" aria-label="Add video" disabled={isBusy}>
        <MonitorPlayIcon size={20} />
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={openGifPicker} title="GIF" aria-label="Add GIF" disabled={isBusy}>
        <GifIcon size={20} />
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => triggerFileInput('audio')} title="Audio" aria-label="Add audio" disabled={isBusy}>
        <MicrophoneIcon size={20} />
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('strong')} title="Bold" aria-label="Bold" disabled={isBusy}>
        <TextBIcon size={20} />
      </button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('em')} title="Italic" aria-label="Italic" disabled={isBusy}>
        <TextItalicIcon size={20} />
      </button>
      <EmojiPicker onSelect={insertTextAtCaret} disabled={isBusy} />
      {/* Attachments are one-per-thread objects (a poll, a task, a listing): first part only */}
      {!toolbarPartId && attachOptions.length > 0 && (
        <NativePopover
          placement="top-start"
          className={styles.attachPanel}
          trigger={
            <button
              type="button"
              className={styles.attachTrigger}
              onMouseDown={(e) => e.preventDefault()}
              title="Attach"
              aria-label="Attach something to this post"
              disabled={isBusy}
            >
              <PlusIcon size={14} weight="bold" />
              <span>Attach</span>
            </button>
          }
        >
          {({ close }) => (
            <ul className={styles.attachMenu}>
              {attachOptions.map((option) => {
                const Icon = option.icon
                return (
                  <li key={option.key}>
                    <button
                      type="button"
                      className={styles.attachMenu__item}
                      disabled={isBusy || option.attached}
                      onClick={() => {
                        close()
                        openAttachment(option.key)
                      }}
                    >
                      <Icon size={20} />
                      <span className={styles.attachMenu__text}>
                        <span className={styles.attachMenu__label}>{option.label}</span>
                        <span className={styles.attachMenu__hint}>{option.hint}</span>
                      </span>
                      {option.attached && <CheckIcon size={16} weight="bold" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </NativePopover>
      )}
    </div>
  )

  if (!mounted) return null

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.newPost}
      appear="zoom"
      aria-label={isComment ? 'Reply composer' : isQuote ? 'Quote composer' : 'New thread composer'}
      onClick={(e) => e.stopPropagation()}
      onCancel={(e) => {
        // Esc must not discard the composer while media uploads or the transaction is in flight
        if (isBusy || hasPendingUploads) e.preventDefault()
      }}
      /* Synthetic close bubbles to any dialog this composer is nested in */
      onClose={(e) => e.stopPropagation()}
      onExited={finishClose}
      // Browser Back closes the composer (asking first over a draft) instead of leaving the feed
      onHistoryBack={requestClose}
    >
      <DialogHeader
        onCancel={requestClose}
        // A reply is a step away from the post under it, so it reads as going back, not cancelling
        back={isComment}
        // Where the post lands, top right — only while no edit, reply, quote or community has fixed it
        actions={isChainPinned ? null : <NetworkSelect placement="bottom-end" />}
        title={
          actionType === 'edit'
            ? 'Edit post'
            : isComment
              ? 'Reply'
              : isQuote
                ? 'Quote post'
                : 'New post'
        }
      />

      {isScheduled && (
        <button type="button" className={styles.scheduleLine} onClick={() => scheduleDialogRef.current?.open()} disabled={isBusy}>
          <CalendarDotsIcon size={18} />
          <span>Will send on {formatWillSend(scheduledAt)}</span>
        </button>
      )}

      {isSolanaTarget && !solanaWallet.address && (
        <div className={styles.chainWarning} role="alert">
          <WarningIcon size={16} />
          <span>{`This post lands on ${targetChain?.name || 'Solana'} — connect a Solana wallet to sign.`}</span>
          <SolanaConnectButton placement="bottom-end" />
        </div>
      )}

      {isWrongChain && (
        <div className={styles.chainWarning} role="alert">
          <WarningIcon size={16} />
          <span>
            {actionType === 'edit'
              ? `This post lives on ${targetChain?.name || 'another network'}`
              : isComment
                ? `This reply lands on ${targetChain?.name || 'another network'}`
                : isQuote
                  ? `This quote lands on ${targetChain?.name || 'another network'}`
                  : `This post lands on ${targetChain?.name || 'another network'}`}
            {' — switch your wallet to sign.'}
          </span>
          <button
            type="button"
            className={styles.chainWarning__switch}
            onClick={() => switchChain.mutate({ chainId: targetChainId })}
            disabled={switchChain.isPending}
          >
            {switchChain.isPending ? 'Switching...' : 'Switch'}
          </button>
        </div>
      )}

      <form className={styles.form} onSubmit={handleCreatePost}>
        <input ref={fileInputRef} type="file" onChange={handleFileSelect} className={styles.fileInput} />

        <div ref={composerRef} className={styles.composer} style={{ '--rail-avatar-size': `${RAIL_AVATAR_SIZE}px` }}>
          {previewTarget && (
            <div className={styles.replyContext}>
              <Profile variant="fullWithoutTime" creator={previewTarget.wallet_address} networkId={previewTarget.network_id} />
              {previewTargetText && (
                <div className={styles.replyContext__text} dangerouslySetInnerHTML={{ __html: renderMarkdown(previewTargetText) }} />
              )}
              {previewTargetMedia.length > 0 && (
                <div className={styles.replyContext__media}>
                  <MediaGallery data={previewTargetMedia} />
                </div>
              )}
              <p className={styles.replyContext__label}>
                {isQuote ? 'Quoting' : 'Replying to'} <b>{previewTargetHandle}</b>
              </p>
              {sealsReply && (
                <p className={styles.replyContext__label}>
                  <LockSimpleIcon size={12} /> {taskSealKey === '' ? 'This sealed task is not funded yet, so replies cannot be sealed.' : 'Your reply is sealed to the task owner until they approve it.'}
                </p>
              )}
            </div>
          )}

          <div className={styles.composerRow}>
            {/* The avatar column carries the thread's rail down to "Add to thread", as Threads does */}
            <div className={styles.rail}>
              <Profile variant="imageOnly" size={RAIL_AVATAR_SIZE} creator={signerAddress} fingerprint={false} className={styles.composerAvatar} />
              {canThread && <span className={styles.rail__line} aria-hidden="true" />}
            </div>

            <div className={styles.composerBody}>
              {/* Who is writing, then a community of theirs in the slot Threads gives "Community
                  or topic". The chain lives in the header. */}
              <div className={styles.byline}>
                {signerName && <span className={styles.byline__name}>{signerName}</span>}
                {signerName && (showCommunityPicker || communityTargetProp) && (
                  <CaretRightIcon size={14} className={styles.byline__caret} aria-hidden="true" />
                )}
                {showCommunityPicker && (
                  <NativePopover
                    placement="bottom-start"
                    className={styles.attachPanel}
                    trigger={
                      <button
                        type="button"
                        className={clsx(styles.community, pickedCommunity && styles['community--picked'])}
                        onMouseDown={(e) => e.preventDefault()}
                        disabled={isBusy || isCommunityPickLocked}
                        title={isCommunityPickLocked ? 'Scheduled and task posts go to your feed' : undefined}
                      >
                        <UsersThreeIcon size={16} weight={pickedCommunity ? 'fill' : 'regular'} aria-hidden="true" />
                        <span className={styles.community__name}>{pickedCommunity?.name || 'Community'}</span>
                        <CaretDownIcon size={12} aria-hidden="true" />
                      </button>
                    }
                  >
                    {({ close }) => (
                      <ul className={styles.attachMenu} aria-label="Post to a community">
                        <li>
                          <button
                            type="button"
                            className={styles.attachMenu__item}
                            onClick={() => {
                              setPickedCommunity(null)
                              close()
                            }}
                          >
                            <GlobeHemisphereWestIcon size={20} />
                            <span className={styles.attachMenu__text}>
                              <span className={styles.attachMenu__label}>No community</span>
                              <span className={styles.attachMenu__hint}>Post to your followers</span>
                            </span>
                            {!pickedCommunity && <CheckIcon size={16} weight="bold" />}
                          </button>
                        </li>
                        {myCommunities.map((row) => {
                          const isPicked =
                            pickedCommunity && Number(pickedCommunity.networkId) === Number(row.network_id) && String(pickedCommunity.communityId) === String(row.id)
                          const chainName = appChains.find((chain) => chain.id === Number(row.network_id))?.name
                          return (
                            <li key={`${row.network_id}:${row.id}`}>
                              <button
                                type="button"
                                className={styles.attachMenu__item}
                                onClick={() => {
                                  setPickedCommunity({ communityId: row.id, networkId: Number(row.network_id), name: row.name })
                                  close()
                                }}
                              >
                                <CommunityLogo src={row.logo_url} />
                                <span className={styles.attachMenu__text}>
                                  <span className={styles.attachMenu__label}>{row.name}</span>
                                  {chainName && <span className={styles.attachMenu__hint}>{chainName}</span>}
                                </span>
                                {isPicked && <CheckIcon size={16} weight="bold" />}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </NativePopover>
                )}
                {/* A community page's composer: fixed, so a label rather than a picker */}
                {!showCommunityPicker && communityTargetProp && (
                  <span className={clsx(styles.community, styles['community--picked'])}>
                    <UsersThreeIcon size={16} weight="fill" aria-hidden="true" />
                    <span className={styles.community__name}>{communityTargetProp.name || 'Community'}</span>
                  </span>
                )}
              </div>

              <div
                ref={mainEditorRef}
                contentEditable
                suppressContentEditableWarning
                className={clsx(styles.editor, { [styles.editor_comment]: isComment })}
                onFocus={() => activatePart(null)}
                onInput={handleEditorInput}
                onKeyDown={handleEditorKeyDown}
                onBlur={dismissMention}
                onPaste={handlePaste}
                data-placeholder={isComment ? 'Post your reply' : isQuote ? 'Add a comment' : "What's new?"}
              />

              <MentionPicker
                ref={mentionPickerRef}
                query={mention?.query ?? ''}
                caretRect={mention?.caretRect ?? null}
                viewer={address ?? null}
                onPick={insertMention}
                onDismiss={dismissMention}
              />

              {nftListing && (
                <div className={styles.nftAttachment}>
                  <StorefrontIcon size={16} />
                  <span>NFT for sale attached (listing #{nftListing.listingId})</span>
                  <button type="button" onClick={() => setNftListing(null)} aria-label="Detach NFT listing" disabled={isBusy}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {predictMarket && (
                <div className={styles.nftAttachment}>
                  <ChartLineUpIcon size={16} />
                  <span>Prediction market attached (market #{predictMarket.marketId})</span>
                  <button type="button" onClick={() => setPredictMarket(null)} aria-label="Detach prediction market" disabled={isBusy}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {nftDrop && (
                <div className={styles.dropPreview}>
                  <div className={styles.nftAttachment}>
                    <ImageIcon size={16} />
                    <span>NFT drop attached (drop #{nftDrop.dropId})</span>
                    <button type="button" onClick={() => setShowAttachDrop(true)} title="Choose what the card shows" aria-label="Choose what the drop card shows" disabled={isBusy}>
                      <SlidersHorizontalIcon size={14} />
                    </button>
                    <button type="button" onClick={() => setNftDrop(null)} aria-label="Detach NFT drop" disabled={isBusy}>
                      <XIcon size={14} />
                    </button>
                  </div>
                  {/* The card as the feed will show it — live supply and price, inert until posted */}
                  <DropCard drop={nftDrop} preview className={styles.dropPreview__card} />
                </div>
              )}

              {article && (
                <div className={styles.nftAttachment}>
                  <ArticleIcon size={16} />
                  <span>Article attached — {article.title}</span>
                  <button type="button" onClick={() => setArticle(null)} aria-label="Detach article" disabled={isBusy}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {miniApp && (
                <div className={styles.nftAttachment}>
                  <PuzzlePieceIcon size={16} />
                  <span>Mini app attached{attachedApp ? ` — ${attachedApp.name}` : ''}</span>
                  <button type="button" onClick={() => setMiniApp(null)} aria-label="Detach mini app" disabled={isBusy}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {song && (
                <div className={styles.nftAttachment}>
                  <MusicNotesIcon size={16} />
                  <span>{attachedSong ? `${attachedSong.title} by ${attachedSong.artist.name}` : 'Song attached'}</span>
                  <button type="button" onClick={() => setSong(null)} aria-label="Remove song" disabled={isBusy}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {tokenTrade?.tokens?.length > 0 && (
                <div className={styles.nftAttachment}>
                  <CoinsIcon size={16} />
                  <span>
                    {tokenTrade.tokens.length} {tokenTrade.tokens.length === 1 ? 'token' : 'tokens'} to trade
                    {tokenTrade.feeBps > 0 ? ` · ${tokenTrade.feeBps / 100}% to you` : ''}
                  </span>
                  <button type="button" onClick={() => setTokenTrade(null)} aria-label="Detach tokens" disabled={isBusy}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {proposal && (
                <div className={styles.dropPreview}>
                  <div className={styles.nftAttachment}>
                    <BankIcon size={16} />
                    <span>Proposal attached (#{proposal.proposalId})</span>
                    <button type="button" onClick={() => setProposal(null)} aria-label="Detach proposal" disabled={isBusy}>
                      <XIcon size={14} />
                    </button>
                  </div>
                  {/* The card as the feed will show it, with the live result */}
                  <ProposalEmbed proposalRef={proposal} preview />
                </div>
              )}

              {poll && (
                <div className={styles.nftAttachment}>
                  <ListChecksIcon size={16} />
                  <span>Poll attached (poll #{poll.pollId})</span>
                  <button type="button" onClick={() => setPoll(null)} aria-label="Detach poll" disabled={isBusy}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {hupFund && (
                <div className={styles.nftAttachment}>
                  <BagIcon size={16} />
                  <span>Fundraise attached (campaign #{hupFund.campaignId})</span>
                  <button type="button" onClick={() => setHupFund(null)} aria-label="Detach fundraise" disabled={isBusy}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {hupTask && (
                <div className={styles.nftAttachment}>
                  <ToolboxIcon size={16} />
                  <span>
                    {categoryLabel(hupTask.category)} task · {hupTask.reward} {hupTask.symbol} × {hupTask.slots}
                    {hupTask.sealed ? ' · sealed' : ''} · funded after posting
                  </span>
                  <button type="button" onClick={() => setHupTask(null)} aria-label="Remove task" disabled={isBusy || actionType === 'edit'}>
                    <XIcon size={14} />
                  </button>
                </div>
              )}

              {renderMedia(mediaItems, null)}

              {/* Under the text it acts on — the footer keeps only the settings and Post */}
              {!toolbarPartId && toolbar}
            </div>
          </div>

          {canThread &&
            threadParts.map((part, index) => (
              <div key={part.id} className={clsx(styles.composerRow, styles['composerRow--part'])}>
                <div className={styles.rail}>
                  <Profile variant="imageOnly" size={RAIL_AVATAR_SIZE} creator={signerAddress} fingerprint={false} className={styles.composerAvatar} />
                  <span className={styles.rail__line} aria-hidden="true" />
                </div>
                <div className={styles.composerBody}>
                  <div className={styles.byline}>
                    {signerName && <span className={styles.byline__name}>{signerName}</span>}
                    <button
                      type="button"
                      className={styles.part__remove}
                      onClick={() => removeThreadPart(part.id)}
                      aria-label={`Remove part ${index + 2} of the thread`}
                      disabled={isBusy}
                    >
                      <XIcon size={16} />
                    </button>
                  </div>
                  {/* The same editor as the first part — formatting, mentions, paste, undo — and
                      the same handlers, which follow focus through activatePart */}
                  <div
                    ref={registerPartEditor(part.id)}
                    contentEditable
                    suppressContentEditableWarning
                    dangerouslySetInnerHTML={{ __html: part.initialHtml }}
                    role="textbox"
                    aria-multiline="true"
                    aria-label={`Part ${index + 2} of the thread`}
                    className={clsx(styles.editor, styles['editor--part'])}
                    onFocus={() => activatePart(part.id)}
                    onInput={handleEditorInput}
                    onKeyDown={(e) => {
                      // Backspace in an empty part takes the part away, the way Threads does
                      if (e.key === 'Backspace' && !partHasBody(part)) {
                        e.preventDefault()
                        removeThreadPart(part.id)
                        return
                      }
                      handleEditorKeyDown(e)
                    }}
                    onBlur={dismissMention}
                    onPaste={handlePaste}
                    data-placeholder="Say more..."
                  />
                  {partText(part).length > MAX_POST_LENGTH && (
                    <span className={clsx(styles.charCount, styles['charCount--over'])}>
                      {partText(part).length}/{MAX_POST_LENGTH}
                    </span>
                  )}
                  {renderMedia(partMedia(part), part.id)}
                  {toolbarPartId === part.id && toolbar}
                </div>
              </div>
            ))}

          {canThread && (
            <button type="button" className={styles.addPart} onClick={addThreadPart} disabled={isBusy || !canAddPart}>
              <span className={styles.addPart__avatar}>
                {/* A placeholder, not a byline: no hover card, no fingerprint */}
                <Profile variant="imageOnly" size={ADD_PART_AVATAR_SIZE} creator={signerAddress} hoverCard={false} fingerprint={false} />
              </span>
              <span>Add to thread</span>
            </button>
          )}
        </div>

        {showVideoLimit && !isPremium && premiumLive && (
          <div className={styles['video-limit']}>
            <p role="status">
              This video exceeds the {FREE_VIDEO_MB} MB limit. Choose a smaller file or upload up to {PREMIUM_VIDEO_MB} MB with Premium.{' '}
              <Link href="/premium" target="_blank" rel="noopener" className={styles['video-limit__link']}>
                See plans in a new tab
              </Link>
            </p>
            <button type="button" className={styles['video-limit__dismiss']} aria-label="Dismiss video limit" onClick={() => setShowVideoLimit(false)}>
              <XIcon size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        <footer className={styles.footer}>
          {/* Settings that change how the post behaves rather than what it says */}
          {(!isComment || canSchedule) && (
            <NativePopover
              placement="top-start"
              className={styles.attachPanel}
              trigger={
                <button type="button" className={styles.optionsTrigger} onMouseDown={(e) => e.preventDefault()} disabled={isBusy}>
                  <SlidersHorizontalIcon size={20} />
                  <span>Post options</span>
                </button>
              }
            >
              {({ close }) => (
                <ul className={styles.attachMenu}>
                  {!isComment && (
                    <li>
                      {/* The one reply setting, worded as the scope it grants rather than as a switch */}
                      <button
                        type="button"
                        className={styles.attachMenu__item}
                        aria-pressed={allowComments}
                        onClick={() => setAllowComments((value) => !value)}
                      >
                        {allowComments ? <GlobeHemisphereWestIcon size={20} /> : <LockSimpleIcon size={20} />}
                        <span className={styles.attachMenu__text}>
                          <span className={styles.attachMenu__label}>{allowComments ? 'Everyone can reply' : 'Replies are turned off'}</span>
                          <span className={styles.attachMenu__hint}>Tap to {allowComments ? 'turn replies off' : 'let everyone reply'}</span>
                        </span>
                      </button>
                    </li>
                  )}
                  {canSchedule && (
                    <li>
                      <button
                        type="button"
                        className={styles.attachMenu__item}
                        onClick={() => {
                          close()
                          scheduleDialogRef.current?.open()
                        }}
                      >
                        <CalendarDotsIcon size={20} />
                        <span className={styles.attachMenu__text}>
                          <span className={styles.attachMenu__label}>Schedule</span>
                          <span className={styles.attachMenu__hint}>{isScheduled ? `Sends on ${formatWillSend(scheduledAt)}` : 'Pick when it goes out'}</span>
                        </span>
                        {isScheduled && <CheckIcon size={16} weight="bold" />}
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </NativePopover>
          )}

          <div className={styles.footerActions}>
            {/* Hidden while busy: the freed width keeps "Signing..." from wrapping the toolbar.
                Hidden on an empty composer too — a 0/5000 nobody needs costs the tool row width */}
            {/* Counts the part being written, the same one the tool row sits under */}
            {!isBusy && activeText.length > 0 && (
              <span className={clsx(styles.charCount, { [styles['charCount--over']]: activeText.length > MAX_POST_LENGTH })}>
                {activeText.length}/{MAX_POST_LENGTH}
              </span>
            )}
            <button type="submit" className={styles.postButton} disabled={isBusy || !hasPostBody || isTextOverLimit || isThreadOverLimit || isWrongChain || hasFailedUploads}>
              {/* Only an edit or a schedule waits in here — anything new closes at the tap and
                  finishes behind the composer — so these are the only busy labels left */}
              {isSubmitting && hasPendingUploads
                ? 'Uploading...'
                : isSubmitting && isScheduled
                  ? 'Scheduling...'
                  : isSubmitting
                    ? 'Signing...'
                    : actionType === 'edit' ? 'Update' : isComment ? 'Reply' : isScheduled ? 'Schedule' : 'Post'}
            </button>
          </div>
        </footer>
      </form>

      {/* Outside the <form>: the picker's search input must never submit the post */}
      <GifPicker ref={gifPickerRef} onSelect={handleGifSelect} />

      {canSchedule && (
        <SchedulePostDialog
          ref={scheduleDialogRef}
          value={scheduledAt}
          onConfirm={(unixSeconds, zone) => {
            setScheduledAt(unixSeconds)
            setScheduleTimeZone(zone)
          }}
          onClear={() => setScheduledAt(null)}
        />
      )}

      {showSellNftModal && (
        <SellNftModal
          chainId={targetChainId}
          onAttached={(listing) => {
            setNftListing(listing)
            setShowSellNftModal(false)
          }}
          onClose={() => setShowSellNftModal(false)}
        />
      )}

      <NativeDialog
        ref={closePromptRef}
        className={styles.closePrompt}
        aria-label={persistsDraft ? 'Save to drafts?' : 'Discard post?'}
        lightDismiss
        onClick={(e) => e.stopPropagation()}
        onCancel={(e) => e.stopPropagation()}
        onClose={(e) => {
          // Nested dialog: without this, closing the prompt also closes the composer
          e.stopPropagation()
          resolveClosePrompt()
        }}
      >
        <div className={styles.closePrompt__head}>
          <h3 className={styles.closePrompt__title}>{persistsDraft ? 'Save to drafts?' : 'Discard post?'}</h3>
          <p className={styles.closePrompt__body}>
            {persistsDraft ? 'Save to drafts to edit and post at a later time.' : "What you've written will be lost."}
          </p>
        </div>
        {persistsDraft && (
          <button
            type="button"
            className={clsx(styles.closePrompt__action, styles['closePrompt__action--primary'])}
            onClick={() => {
              closeChoiceRef.current = 'save'
              closePromptRef.current?.close()
            }}
          >
            Save
          </button>
        )}
        <button
          type="button"
          className={clsx(styles.closePrompt__action, styles['closePrompt__action--danger'])}
          onClick={() => {
            closeChoiceRef.current = 'discard'
            closePromptRef.current?.close()
          }}
        >
          {persistsDraft ? "Don't save" : 'Discard'}
        </button>
        <button type="button" className={styles.closePrompt__action} onClick={() => closePromptRef.current?.close()}>
          Cancel
        </button>
      </NativeDialog>

      <NativeDialog
        ref={altDialogRef}
        className={styles.altEditor}
        aria-label="Alt text"
        onClick={(e) => e.stopPropagation()}
        onCancel={(e) => e.stopPropagation()}
        onClose={(e) => {
          // Nested dialog: without this, closing the alt editor also closes the composer
          e.stopPropagation()
        }}
        onExited={() => setAltEditor(null)}
      >
        <h3 className={styles.altEditor__title}>Alt text</h3>
        <p className={styles.altEditor__body}>Describe this media for people who use screen readers.</p>
        <textarea
          className={styles.altEditor__input}
          value={altEditor?.draft ?? ''}
          onChange={(e) => setAltEditor((prev) => (prev ? { ...prev, draft: e.target.value } : prev))}
          maxLength={1000}
          rows={4}
          placeholder="Describe what's in the image"
          autoFocus
        />
        <div className={styles.altEditor__actions}>
          <button type="button" className={styles.altEditor__cancel} onClick={() => altDialogRef.current?.close()}>
            Cancel
          </button>
          <button type="button" className={styles.altEditor__save} onClick={saveAltText}>
            Save
          </button>
        </div>
      </NativeDialog>

      {moderationWarning && (
        <NativeDialog
          ref={moderationDialogRef}
          className={styles.moderationWarning}
          aria-label="Content sensitivity warning"
          onClick={(e) => e.stopPropagation()}
          onCancel={(e) => e.stopPropagation()}
          onClose={(e) => {
            // Nested dialog: without this, closing the warning also closes the composer
            e.stopPropagation()
            moderationWarning.resolve(moderationDecisionRef.current)
          }}
        >
          <h3 className={styles.moderationWarning__title}>Sensitive content warning</h3>
          <p className={styles.moderationWarning__body}>
            This may be seen as sensitive
            {moderationWarning.categories.length > 0 && <> ({moderationWarning.categories.join(', ')})</>}. Nothing stops you
            from posting it — Hup doesn’t censor — but it may be labeled so other users can choose not to see it.
          </p>
          <div className={styles.moderationWarning__actions}>
            <button type="button" className={styles.moderationWarning__revise} onClick={() => moderationDialogRef.current?.close()}>
              Go back
            </button>
            <button
              type="button"
              className={styles.moderationWarning__confirm}
              onClick={() => {
                moderationDecisionRef.current = true
                moderationDialogRef.current?.close()
              }}
            >
              Post anyway
            </button>
          </div>
        </NativeDialog>
      )}

      {showAttachMarket && (
        <AttachMarketModal
          chainId={targetChainId}
          onAttached={(marketRef) => {
            setPredictMarket(marketRef)
            setShowAttachMarket(false)
          }}
          onClose={() => setShowAttachMarket(false)}
        />
      )}

      {showAttachDrop && (
        <AttachDropModal
          chainId={targetChainId}
          initial={nftDrop}
          onAttached={(dropReference) => {
            setNftDrop(dropReference)
            setShowAttachDrop(false)
          }}
          onClose={() => setShowAttachDrop(false)}
        />
      )}

      <AttachMiniAppDialog ref={attachMiniAppRef} onAttached={(reference) => setMiniApp(reference)} />

      <AttachSongDialog ref={attachSongRef} onAttached={({ id }) => setSong({ id })} />

      <AttachPollDialog
        ref={attachPollRef}
        chainId={targetChainId}
        onAttach={(reference) => reference && setPoll(reference)}
        onCreateNew={() => createPollRef.current?.open()}
      />
      <CreatePollDialog ref={createPollRef} fixedChainId={targetChainId} onCreated={(reference) => reference && setPoll(reference)} />

      <AttachFundDialog
        ref={attachFundRef}
        chainId={targetChainId}
        onAttach={(reference) => reference && setHupFund(reference)}
        onCreateNew={() => createFundRef.current?.open()}
      />
      <CreateFundDialog ref={createFundRef} fixedChainId={targetChainId} onCreated={(reference) => reference && setHupFund(reference)} />
      <AttachTaskDialog ref={attachTaskRef} chainId={targetChainId} onAttach={(terms) => terms && setHupTask(terms)} />

      {/* Null is a real answer here — the dialog owns "remove from post" as well as the pick */}
      <AttachTokenTradeDialog ref={attachTokenTradeRef} value={tokenTrade} onAttach={(payload) => setTokenTrade(payload)} />

      {canCreateProposal && (
        <CreateProposalDialog
          ref={createProposalRef}
          chainId={Number(communityTarget.networkId)}
          communityId={communityTarget.communityId}
          onCreated={(reference) => setProposal(reference)}
        />
      )}
    </NativeDialog>
  )
}
