import {
  ArrowsCounterClockwiseIcon,
  AtIcon,
  BellIcon,
  CalendarCheckIcon,
  CalendarDotsIcon,
  CalendarXIcon,
  ChartLineUpIcon,
  ChatCircleIcon,
  GiftIcon,
  HandCoinsIcon,
  HandshakeIcon,
  HeartIcon,
  LockKeyOpenIcon,
  MusicNotesIcon,
  PencilSimpleIcon,
  PlusCircleIcon,
  QuotesIcon,
  RepeatIcon,
  ScalesIcon,
  ShoppingBagOpenIcon,
  StorefrontIcon,
  TrashIcon,
  TrophyIcon,
  UserPlusIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react'
import { formatUnits } from 'viem'
import { offerHref } from '@/lib/nftLinks'

export const FILTERS = [
  { id: 'inbox', label: 'All', icon: BellIcon, empty: 'No notifications yet', detail: 'New followers, likes and replies will appear here.' },
  { id: 'unread', label: 'Unread', icon: BellIcon, empty: 'You’re all caught up', detail: 'You can revisit read notifications in All.' },
  { id: 'mentions', label: 'Mentions', icon: AtIcon, empty: 'No mentions yet', detail: 'Replies, quotes, reposts and mentions will appear here.' },
  { id: 'likes', label: 'Likes', icon: HeartIcon, empty: 'No likes yet', detail: 'Likes on your posts and reposts will appear here.' },
]

const DEFAULT_META = { icon: BellIcon, tone: 'neutral', group: 'none' }

// A null selection is the wallet's confirmed "Mark all as read" action.
export function applyReadState(rows, ids) {
  if (ids?.size === 0) return rows
  return rows.map((row) => row.is_read || (ids && !ids.has(row.id)) ? row : { ...row, is_read: true })
}

// One entry per action_type the indexer writes.
//   group      — 'entity' collapses rows sharing a post/market, 'action' collapses every row of
//                the type together (follows), 'none' never collapses (amounts must stay distinct).
//   verb       — completes "<Actor> and 2 others <verb>"; without one the stored title is used.
//   previewFrom— 'entity' previews the post the notification points at, 'child' previews the reply
//                or quote that caused it.
//   bubble     — the preview is someone else's words (a reply, a quote, a mention), so it sits in a
//                speech bubble with Reply and Like under it; without it the preview is the row's
//                bold subject line (your own post that was liked, the market that was bet on).
export const ACTION_META = {
  achievement_earned: { icon: TrophyIcon, tone: 'neutral', weight: 'fill', group: 'none' },
  launchpad_creator_update: { icon: PencilSimpleIcon, tone: 'reply', group: 'none', bubble: true },
  launchpad_milestone: { icon: ChartLineUpIcon, tone: 'neutral', group: 'none' },
  post_received_like: { icon: HeartIcon, tone: 'like', weight: 'fill', group: 'entity', verb: 'liked your post', previewFrom: 'entity' },
  content_liked: { icon: HeartIcon, tone: 'like', weight: 'fill', group: 'entity', verb: 'liked your post', previewFrom: 'entity' },
  // Likes always target the original post, so a reposter is credited through their own row keyed
  // by that post — entity grouping still collapses a burst into one line.
  repost_received_like: { icon: HeartIcon, tone: 'like', weight: 'fill', group: 'entity', verb: 'liked a post you reposted', previewFrom: 'entity' },
  post_received_repost: { icon: RepeatIcon, tone: 'repost', weight: 'bold', group: 'entity', verb: 'reposted your post', previewFrom: 'entity' },
  post_received_comment: { icon: ChatCircleIcon, tone: 'reply', weight: 'fill', group: 'none', verb: 'replied to your post', previewFrom: 'child', bubble: true },
  post_received_quote: { icon: QuotesIcon, tone: 'reply', weight: 'fill', group: 'none', verb: 'quoted your post', previewFrom: 'child', bubble: true },
  post_mentioned: { icon: AtIcon, tone: 'reply', weight: 'bold', group: 'none', verb: 'mentioned you', previewFrom: 'entity', bubble: true },
  // A reply under a post that mentioned you: the entity is that post, the preview is the reply
  post_mention_received_comment: { icon: ChatCircleIcon, tone: 'reply', weight: 'fill', group: 'none', verb: 'replied to a post you were mentioned in', previewFrom: 'child', bubble: true },
  user_received_follow: { icon: UserPlusIcon, tone: 'follow', weight: 'fill', group: 'action', verb: 'followed you' },
  post_received_tip: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', group: 'none', verb: 'tipped your post', previewFrom: 'entity' },
  // An islander's LYX tip on Hup Island (lib/islandTips.js): no post behind it, so no preview
  island_tip_received: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', group: 'none', verb: 'tipped you on Hup Island' },
  // A Closet item someone bought you on Hup Island (lib/islandWardrobe.js's notifyGift)
  island_gift_received: { icon: GiftIcon, tone: 'money', weight: 'fill', group: 'none', verb: 'sent you a gift on Hup Island' },
  // Island events (lib/islandEvents.js): an invite from its host, "starting soon", and called off
  island_event_invite: { icon: CalendarDotsIcon, tone: 'follow', weight: 'fill', group: 'none', verb: 'invited you to an event on Hup Island' },
  island_event_soon: { icon: CalendarCheckIcon, tone: 'neutral', weight: 'fill', group: 'none' },
  island_event_cancelled: { icon: CalendarXIcon, tone: 'neutral', weight: 'fill', group: 'none', verb: 'called off an event on Hup Island' },
  // A tip for your artist (lib/music/tips.js), whose name is quoted under it
  artist_tip: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', group: 'none', verb: 'tipped your artist' },
  // Your AI artist has sung (lib/music/server.js), or could not
  song_ready: { icon: MusicNotesIcon, tone: 'like', weight: 'fill', group: 'none' },
  song_failed: { icon: MusicNotesIcon, tone: 'neutral', weight: 'fill', group: 'none' },
  nft_sold: { icon: StorefrontIcon, tone: 'money', weight: 'fill', group: 'none', verb: 'bought your NFT' },
  // Offers carry no verb on purpose: the indexer's own sentence names the asset and the bid
  // ("0x1234…5678 offered 5 MON for Burnt Pix #7"), and a verb would replace all of that with
  // "made an offer" — which is exactly the row nobody could act on.
  nft_offer_received: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', group: 'none' },
  nft_offer_filled: { icon: HandshakeIcon, tone: 'money', weight: 'fill', group: 'none' },
  market_received_bet: { icon: ChartLineUpIcon, tone: 'market', weight: 'fill', group: 'none', verb: 'placed a bet on your market' },
  market_resolved: { icon: ChartLineUpIcon, tone: 'market', weight: 'fill', group: 'none', verb: 'resolved a market you are in' },
  market_refunds_available: { icon: ArrowsCounterClockwiseIcon, tone: 'market', group: 'none' },
  market_judge_invited: { icon: ScalesIcon, tone: 'market', group: 'none', verb: 'invited you to judge a market' },
  market_judge_accepted: { icon: ScalesIcon, tone: 'market', group: 'none', verb: 'accepted your judge invitation' },
  community_member_joined: { icon: UsersThreeIcon, tone: 'follow', weight: 'fill', group: 'entity', verb: 'joined your community' },
  community_join_requested: { icon: UsersThreeIcon, tone: 'follow', weight: 'fill', group: 'entity', verb: 'requested to join your community' },
  followed_user_created_community: { icon: UsersThreeIcon, tone: 'follow', weight: 'fill', group: 'none', verb: 'created a community' },

  // Your own activity — the message is already written in the first person, so no verb.
  post_created: { icon: PlusCircleIcon, tone: 'neutral', group: 'none', previewFrom: 'entity' },
  post_updated: { icon: PencilSimpleIcon, tone: 'neutral', group: 'none', previewFrom: 'entity' },
  post_deleted: { icon: TrashIcon, tone: 'neutral', group: 'none' },
  post_liked: { icon: HeartIcon, tone: 'like', weight: 'fill', group: 'none', previewFrom: 'entity' },
  comment_created: { icon: ChatCircleIcon, tone: 'reply', weight: 'fill', group: 'none', previewFrom: 'entity' },
  repost_created: { icon: RepeatIcon, tone: 'repost', weight: 'bold', group: 'none', previewFrom: 'entity' },
  post_sent_tip: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', group: 'none', previewFrom: 'entity' },
  sell_received_purchase: { icon: ShoppingBagOpenIcon, tone: 'money', weight: 'fill', group: 'none', verb: 'bought your gated content', previewFrom: 'entity' },
  sell_access_released: { icon: LockKeyOpenIcon, tone: 'money', weight: 'fill', group: 'none', verb: 'released your key', previewFrom: 'entity' },
  sell_sent_purchase: { icon: ShoppingBagOpenIcon, tone: 'money', weight: 'fill', group: 'none', previewFrom: 'entity' },
  sell_purchase_refunded: { icon: ArrowsCounterClockwiseIcon, tone: 'money', weight: 'fill', group: 'none', previewFrom: 'entity' },
  task_paid: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', group: 'none', verb: 'paid you for your task reply', previewFrom: 'entity' },
  nft_purchased: { icon: StorefrontIcon, tone: 'money', weight: 'fill', group: 'none' },
  nft_offer_made: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', group: 'none' },
  nft_offer_accepted: { icon: HandshakeIcon, tone: 'money', weight: 'fill', group: 'none' },
  market_earned_fee: { icon: HandCoinsIcon, tone: 'money', weight: 'fill', group: 'none' },
  community_created: { icon: UsersThreeIcon, tone: 'follow', weight: 'fill', group: 'none' },
  community_joined: { icon: UsersThreeIcon, tone: 'follow', weight: 'fill', group: 'none' },
}

export function getActionMeta(actionType) {
  return ACTION_META[actionType] || DEFAULT_META
}

const networkIdOf = (notification) => notification.network_id ?? notification.data?.network_id ?? null

// Follows carry the follower's address as entity_id, so keying them by entity would produce one
// group per follower — collapse the whole type instead.
function groupKeyOf(notification, meta) {
  if (meta.group === 'action') return `action:${notification.action_type}`
  if (meta.group === 'entity') {
    return `entity:${notification.action_type}:${networkIdOf(notification)}:${notification.entity_id}`
  }
  return `single:${notification.id}`
}

/**
 * Collapses a chronologically sorted notification list into X-style rows. Groups keep the position
 * of their newest member, so the feed stays ordered by recency.
 */
export function buildGroups(notifications) {
  const groups = []
  const byKey = new Map()

  notifications.forEach((notification) => {
    const meta = getActionMeta(notification.action_type)
    const key = groupKeyOf(notification, meta)
    let group = byKey.get(key)

    if (!group) {
      group = {
        key,
        meta,
        latest: notification,
        actionType: notification.action_type,
        entityType: notification.entity_type || 'post',
        entityId: notification.entity_id ?? null,
        networkId: networkIdOf(notification),
        createdAt: notification.created_at,
        actors: [],
        total: 0,
        unreadIds: [],
      }
      byKey.set(key, group)
      groups.push(group)
    }

    group.total += 1
    if (!notification.is_read) group.unreadIds.push(notification.id)

    const actor = notification.actor_wallet_address
    if (actor && !group.actors.some((existing) => existing.toLowerCase() === actor.toLowerCase())) {
      group.actors.push(actor)
    }
  })

  return groups
}

const DAY_MS = 24 * 60 * 60 * 1000
const relativeDay = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1)

// Indexer timestamps arrive as "YYYY-MM-DD HH:MM:SS" as often as ISO, and Safari rejects the space.
const timeOf = (value) => (value ? new Date(String(value).replace(' ', 'T')).getTime() : Number.NaN)

/** Section a group falls under, counted in calendar days on the viewer's clock. */
function sectionOf(createdAt, todayStart) {
  const time = timeOf(createdAt)
  if (!Number.isFinite(time)) return { id: 'earlier', label: 'Earlier' }

  const daysAgo = Math.max(0, Math.ceil((todayStart - time) / DAY_MS))
  if (daysAgo <= 1) return { id: `day-${daysAgo}`, label: capitalize(relativeDay.format(-daysAgo, 'day')) }
  if (daysAgo < 7) return { id: 'week', label: 'This week' }
  return { id: 'earlier', label: 'Earlier' }
}

/**
 * Splits recency-ordered groups into Today / Yesterday / This week / Earlier sections. Groups are
 * already sorted, so a section only ever opens once and the order never changes.
 */
export function buildSections(groups, now = Date.now()) {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const todayStart = today.getTime()

  const sections = []
  groups.forEach((group) => {
    const { id, label } = sectionOf(group.createdAt, todayStart)
    const current = sections[sections.length - 1]
    if (current?.id === id) current.groups.push(group)
    else sections.push({ id, label, groups: [group] })
  })

  return sections
}

/** Post this group should preview: the reply/quote itself for mentions, otherwise your own post. */
export function previewPostIdOf(group) {
  if (group.entityType !== 'post') return null

  const { data } = group.latest
  if (group.meta.previewFrom === 'child') {
    return data?.comment_post_id || data?.post_id || group.entityId
  }

  return group.meta.previewFrom === 'entity' ? group.entityId : null
}

export function hrefOf(group) {
  const { latest, networkId } = group
  const postId = previewPostIdOf(group) || (group.entityType === 'post' ? group.entityId : null)

  if (networkId && postId) return `/networks/${networkId}/${postId}`

  // Market rows are built here rather than trusted to action_url, because the rows that already
  // exist were written without one — an offer said someone had bid on your NFT and left you to
  // find it yourself. The payload names the asset, so the link is derivable either way.
  if (group.entityType === 'nft_offer') {
    const offerPath = offerHref(latest.data)
    if (offerPath) return offerPath
  }
  // A sale points at the listing it settled, the same door the activity feed opens.
  if (group.entityType === 'nft_listing' && networkId && group.entityId) return `/nfts/${networkId}/${group.entityId}`

  if (!latest.action_url) return null

  // Legacy rows still point at /posts/<id>?network_id=<n>
  if (latest.action_url.startsWith('/posts/')) {
    const [path, queryString] = latest.action_url.split('?')
    const legacyNetworkId = new URLSearchParams(queryString || '').get('network_id') || networkId
    const legacyPostId = path.replace('/posts/', '')
    if (legacyNetworkId && legacyPostId) return `/networks/${legacyNetworkId}/${legacyPostId}`
  }

  return latest.action_url
}

const amountFormatter = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })

/** "0.001 MON" for tips and sales, null when the payload carries no value. */
export function amountOf(notification) {
  const data = notification.data
  const raw = data?.amount ?? data?.price
  if (raw === undefined || raw === null) return null

  try {
    const value = Number(formatUnits(BigInt(raw), Number(data.decimals ?? 18)))
    if (!Number.isFinite(value)) return null
    return `${amountFormatter.format(value)} ${data.symbol || ''}`.trim()
  } catch {
    return null
  }
}

/**
 * Non-post notifications carry their subject quoted inside the message — the market question, the
 * community name. Pull it out so the row can show it the way a post preview is shown.
 */
export function quotedSubjectOf(message) {
  const match = message?.match(/["“]([^"”]+)["”]/)
  return match ? match[1] : null
}
