import { txExplorerUrl } from '@/lib/explorer'
import { offerHref } from '@/lib/nftLinks'
import {
  ArrowsDownUpIcon,
  ChartLineUpIcon,
  ChatCircleIcon,
  HandCoinsIcon,
  HandshakeIcon,
  HeartIcon,
  ListChecksIcon,
  LockKeyOpenIcon,
  NotePencilIcon,
  PulseIcon,
  RepeatIcon,
  ShoppingBagOpenIcon,
  SparkleIcon,
  StampIcon,
  TagIcon,
  ToolboxIcon,
  UserPlusIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react'
import { formatUnits } from 'viem'

// Tabs are pure kind filters — the endpoint takes the same list, so a tab can never show a verb
// its label does not promise. `kinds: null` asks for everything the API serves.
export const TABS = [
  { id: 'all', label: 'All', kinds: null, empty: 'Nothing has happened on Hup yet.' },
  {
    id: 'social',
    label: 'Social',
    kinds: ['post', 'comment', 'repost', 'like', 'follow', 'community_created', 'community_joined', 'poll_created', 'poll_vote'],
    empty: 'No posts, likes, follows, communities or polls yet.',
  },
  {
    id: 'nfts',
    label: 'NFTs',
    kinds: ['nft_sale', 'offer_made', 'offer_filled', 'mint', 'drop_created'],
    empty: 'No sales, offers or mints yet.',
  },
  { id: 'money', label: 'Money', kinds: ['tip', 'bet', 'swap'], empty: 'No tips, bets or swaps yet.' },
  { id: 'tasks', label: 'Tasks', kinds: ['task_posted', 'task_paid'], empty: 'No tasks have been posted or paid yet.' },
]

const DEFAULT_META = { icon: PulseIcon, tone: 'neutral' }

// One entry per kind the activity endpoint emits. Each icon names the act, not the feature it came
// from: a purchase is a shopping bag rather than a storefront, a filled offer is a handshake rather
// than a checkmark. Where the app already has a glyph for the destination (Predict, Swap), the row
// reuses it so a verb reads the same in the feed and in the sidebar.
//   label    — the verb the tape prints beside the actor, so it always describes what that wallet
//              did: a trade is "Bought", never "Sale", which reads as the actor having sold.
//   tone     — drives the icon colour, the amount pill and the hover tint (see the SCSS module).
//   previews — the row fetches and shows the post this line points at.
export const KIND_META = {
  post: { icon: NotePencilIcon, tone: 'neutral', previews: true, label: 'Post' },
  comment: { icon: ChatCircleIcon, tone: 'reply', weight: 'fill', previews: true, label: 'Reply' },
  repost: { icon: RepeatIcon, tone: 'repost', weight: 'bold', previews: true, label: 'Repost' },
  like: { icon: HeartIcon, tone: 'like', weight: 'fill', previews: true, label: 'Like' },
  follow: { icon: UserPlusIcon, tone: 'follow', weight: 'fill', label: 'Follow' },
  tip: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', previews: true, label: 'Tip' },
  nft_sale: { icon: ShoppingBagOpenIcon, tone: 'money', weight: 'fill', label: 'Bought' },
  offer_made: { icon: TagIcon, tone: 'offer', weight: 'fill', label: 'Offer' },
  offer_filled: { icon: HandshakeIcon, tone: 'offer', weight: 'fill', label: 'Offer filled' },
  mint: { icon: StampIcon, tone: 'drop', weight: 'fill', label: 'Mint' },
  drop_created: { icon: SparkleIcon, tone: 'drop', weight: 'fill', label: 'Drop opened' },
  bet: { icon: ChartLineUpIcon, tone: 'market', weight: 'bold', label: 'Bet' },
  swap: { icon: ArrowsDownUpIcon, tone: 'trade', weight: 'bold', label: 'Swap' },
  community_created: { icon: UsersThreeIcon, tone: 'community', weight: 'fill', label: 'Community created' },
  community_joined: { icon: UsersThreeIcon, tone: 'community', label: 'Joined a community' },
  sell_purchase: { icon: ShoppingBagOpenIcon, tone: 'money', weight: 'fill', previews: true, label: 'Unlock bought' },
  sell_unlock: { icon: LockKeyOpenIcon, tone: 'money', weight: 'fill', previews: true, label: 'Key released' },
  task_posted: { icon: ToolboxIcon, tone: 'money', weight: 'fill', previews: true, label: 'Task posted' },
  task_paid: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', previews: true, label: 'Task paid' },
  poll_created: { icon: ListChecksIcon, tone: 'market', weight: 'bold', label: 'Poll opened' },
  poll_vote: { icon: ListChecksIcon, tone: 'market', label: 'Vote' },
}

export function getKindMeta(kind) {
  return KIND_META[kind] || DEFAULT_META
}

// HupOffers bids for more than NFTs: 0/1/2 are ERC721/LSP8/ERC1155, 3/4 are LSP7/ERC20 token
// amounts and 5 is the chain's native coin. Mirrors cidex's OFFER_STANDARD_* constants.
const OFFER_STANDARD = { ERC721: 0, LSP8: 1, ERC1155: 2, LSP7: 3, ERC20: 4, NATIVE: 5 }
const NFT_STANDARDS = [OFFER_STANDARD.ERC721, OFFER_STANDARD.LSP8, OFFER_STANDARD.ERC1155]

// Which payload key holds the value of the action. Offers carry both `price` (what was bid) and
// `amount` (how much of the asset was asked for), so the two must never be confused.
const AMOUNT_KEY = {
  tip: 'amount',
  sell_purchase: 'amount',
  nft_sale: 'price',
  offer_made: 'price',
  offer_filled: 'payout',
  bet: 'amount',
  mint: 'amount',
  task_posted: 'reward',
  task_paid: 'amount',
}

const amountFormatter = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })

/** "0.001 MON" for the value moved by this row, or null when the row moved nothing. */
export function amountOf(row) {
  const key = AMOUNT_KEY[row.kind]
  if (!key) return null

  return formatTokenAmount(row.meta?.[key], row.meta?.decimals, row.meta?.symbol)
}

export function formatTokenAmount(raw, decimals, symbol) {
  if (raw === undefined || raw === null || raw === '') return null

  try {
    const value = Number(formatUnits(BigInt(raw), Number(decimals ?? 18)))
    if (!Number.isFinite(value)) return null
    return `${amountFormatter.format(value)} ${symbol || ''}`.trim()
  } catch {
    return null
  }
}

/**
 * What an NFT sale or offer is actually for. NFT standards resolve to a token the row can look
 * up and thumbnail; a native-coin bid resolves to an amount; a plain token bid has no decimals
 * anywhere in the payload, so it stays deliberately unquantified rather than guessing 18.
 */
export function assetOf(row) {
  const meta = row.meta
  if (!meta) return null

  // Sales come from a listing and are always a single NFT; offers declare their standard.
  const standard = row.kind === 'nft_sale' ? (meta.is_lsp8 ? OFFER_STANDARD.LSP8 : OFFER_STANDARD.ERC721) : Number(meta.standard)
  // How much of the asset the row is about: an open offer states it as `amount`, a fill reports
  // the part that actually changed hands as `quantity`.
  const quantity = row.kind === 'offer_filled' ? meta.quantity : meta.amount

  if (standard === OFFER_STANDARD.NATIVE) {
    return { type: 'native', label: formatTokenAmount(quantity, 18, row.currency_symbol) }
  }

  if (standard === OFFER_STANDARD.LSP7 || standard === OFFER_STANDARD.ERC20) {
    // Neither the payload nor this row carries the asset token's decimals, so the size stays
    // unstated rather than guessed at 18.
    return { type: 'token', label: null }
  }

  if (!NFT_STANDARDS.includes(standard) || !meta.collection) return null

  return {
    type: 'nft',
    collection: meta.collection,
    tokenId: meta.token_id,
    isLsp8: standard === OFFER_STANDARD.LSP8,
    // ERC1155 offers can ask for several copies of the same edition.
    quantity: standard === OFFER_STANDARD.ERC1155 ? quantity : null,
  }
}

/** Where clicking the row goes, or null when the action has no page of its own. */
export function hrefOf(row) {
  const { kind, network_id: networkId, entity_id: entityId, subject } = row

  if (row.entity_type === 'post' && networkId && entityId) return `/networks/${networkId}/${entityId}`
  if (kind === 'follow' && subject) return `/${subject}`
  if (kind === 'nft_sale' && networkId && entityId) return `/nfts/${networkId}/${entityId}`
  if (row.entity_type === 'updown_market' && entityId) return `/predict/updown/${entityId}`
  if (kind === 'bet' && networkId && entityId) return `/predict/${networkId}/${entityId}`
  if (row.entity_type === 'poll' && networkId && entityId) return `/polls/${networkId}/${entityId}`
  if (row.entity_type === 'drop' && networkId && entityId) return `/drops/${networkId}/${entityId}`
  if (row.entity_type === 'community' && networkId && entityId) return `/communities/${networkId}/${entityId}`

  // An NFT offer lands on the asset's own page, anchored at the offer's row in its book;
  // a fungible one is an OTC deal and lands on the P2P directory that fills it.
  if (kind === 'offer_made' || kind === 'offer_filled') {
    return offerHref(row.meta ? { network_id: networkId, ...row.meta } : null)
  }

  return null
}

export function shortAddress(address) {
  if (!address) return ''
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

// Below this many skipped heights a gap is noise rather than history, and printing it between
// every card turns the marker into wallpaper.
export const BLOCK_GAP_MIN = 250

// Rows younger than this keep the pulsing icon that marks a just-landed action.
const FRESH_WINDOW_SECONDS = 600

export function isFresh(ts) {
  return Number.isFinite(ts) && Date.now() / 1000 - ts < FRESH_WINDOW_SECONDS
}

/**
 * Collapses the flat feed into the blocks that produced it: consecutive rows sharing a chain and a
 * height become one card. Rows with no height — swaps, which the browser reports at confirmation
 * instead of the indexer reading them from a log — each stand alone and are marked `loose`, never
 * merged into a neighbouring block they were not part of.
 */
export function groupIntoBlocks(rows) {
  const blocks = []

  rows.forEach((row) => {
    const previous = blocks[blocks.length - 1]
    const height = row.block_number ?? null

    if (previous && height !== null && previous.blockNumber === height && previous.networkId === row.network_id) {
      previous.rows.push(row)
      return
    }

    blocks.push({
      key: row.uid,
      networkId: row.network_id,
      networkName: row.network_name,
      blockNumber: height,
      loose: height === null,
      ts: row.ts,
      rows: [row],
    })
  })

  return blocks
}

const relativeDayFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const weekdayFormat = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'short', day: 'numeric' })
const fullDayFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })
const DAY_MS = 24 * 60 * 60 * 1000

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** "Today", "Yesterday", "Monday, Nov 10" within the week, "Oct 2, 2026" past it. */
export function dayLabel(ts, now = new Date()) {
  const date = new Date(ts * 1000)
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS)

  if (daysAgo === 0 || daysAgo === 1) {
    const label = relativeDayFormat.format(-daysAgo, 'day')
    return label.charAt(0).toUpperCase() + label.slice(1)
  }
  if (daysAgo > 1 && daysAgo < 7) return weekdayFormat.format(date)
  return fullDayFormat.format(date)
}

/**
 * The Feed view's grouping: the people-first reading of the stream, cut by the reader's own
 * calendar days instead of chain heights, so a newcomer never meets a block number unasked.
 */
export function groupIntoDays(rows) {
  const days = []
  const now = new Date()

  rows.forEach((row) => {
    const key = Number.isFinite(row.ts) ? startOfDay(new Date(row.ts * 1000)) : 'unknown'
    const previous = days[days.length - 1]

    if (previous && previous.key === key) {
      previous.rows.push(row)
      return
    }

    days.push({ key, label: Number.isFinite(row.ts) ? dayLabel(row.ts, now) : 'Earlier', rows: [row] })
  })

  return days
}

/** Heights skipped between two cards of the same chain, or 0 when the marker does not apply. */
export function skippedBlocksBetween(previous, block) {
  if (!previous || !block) return 0
  if (previous.networkId !== block.networkId) return 0
  if (previous.blockNumber === null || block.blockNumber === null) return 0

  const skipped = previous.blockNumber - block.blockNumber - 1
  return skipped > BLOCK_GAP_MIN ? skipped : 0
}

/** The row's transaction on its chain's explorer, or null when the chain has none on file. */
export function explorerTxUrl(row) {
  return txExplorerUrl(row)
}
