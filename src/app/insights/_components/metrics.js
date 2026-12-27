import { ArrowsClockwiseIcon, ChartBarIcon, ChatCircleIcon, EyeIcon, HeartIcon, UsersIcon } from '@phosphor-icons/react'

/**
 * The six numbers the page is built around, in the order their tiles sit. The one that is picked
 * decides what the chart, the top posts, the kinds of post and the networks are about.
 *
 * The colours were checked as one set, next to each other in this order, against the card and
 * panel surfaces of both themes and for colour blindness, so none of them needs a dark variant.
 * `gradient` is the tile's little line from left to right, and starts on the metric's own hue.
 */
export const METRICS = [
  {
    key: 'views',
    label: 'Post views',
    one: 'view',
    many: 'views',
    Icon: ChartBarIcon,
    color: '#8b5cf6',
    gradient: ['#6366f1', '#a855f7'],
    hint: 'How many people saw your posts. Each person counts once per post, and your own views are left out.',
  },
  {
    key: 'likes',
    label: 'Likes',
    one: 'like',
    many: 'likes',
    Icon: HeartIcon,
    color: '#ff007a',
    gradient: ['#ff007a', '#ea580c'],
    hint: 'Likes from other people on your posts. A like that was taken back is not counted.',
  },
  {
    key: 'comments',
    label: 'Comments',
    one: 'comment',
    many: 'comments',
    Icon: ChatCircleIcon,
    color: '#4f7df3',
    gradient: ['#4f7df3', '#0891b2'],
    hint: 'Comments other people left on your posts.',
  },
  {
    key: 'reposts',
    label: 'Reposts',
    one: 'repost',
    many: 'reposts',
    Icon: ArrowsClockwiseIcon,
    color: '#0f9d76',
    gradient: ['#0f9d76', '#0891b2'],
    hint: 'How often other people reposted or quoted your posts.',
  },
  {
    key: 'profile_views',
    label: 'Profile views',
    one: 'view',
    many: 'views',
    Icon: EyeIcon,
    color: '#d9660f',
    gradient: ['#d9660f', '#e11d74'],
    hint: 'How many people opened your profile. Each person counts once, the first time they visit.',
  },
  {
    key: 'followers',
    label: 'Followers',
    one: 'follower',
    many: 'followers',
    Icon: UsersIcon,
    color: '#0b93b8',
    gradient: ['#3b82f6', '#0891b2'],
    hint: 'People who follow you now. Somebody who follows you on two networks counts once.',
  },
]

export const METRIC_KEYS = METRICS.map((metric) => metric.key)

/** The four that a post collects, for listing next to one. */
export const POST_METRIC_DETAILS = METRICS.slice(0, 4)

/**
 * What the lists under the chart rank by. A post has no followers or profile views of its own,
 * so for those two they fall back to every reaction it got.
 */
export const listMetricOf = (metric) =>
  POST_METRIC_DETAILS.includes(metric)
    ? metric
    : { key: 'reactions', label: 'Reactions', one: 'reaction', many: 'reactions', Icon: HeartIcon, color: 'var(--app-accent, #1d9bf0)' }
