'use client'

import Image from 'next/image'
import { sameAddress } from '@/lib/address'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { useProfile } from '@/hooks/useProfile'
import { profilePath } from '@/lib/username'
import { getPostById } from '@/lib/api'
import { rememberCardPointerDown, isTextSelectionDrag } from '@/lib/cardClick'
import { openPost } from '@/stores/usePostOverlayStore'
import { toRelativeTime } from '@/lib/dateHelper'
import { resolveIPFSImageUrl } from '@/lib/storageHelper'
import { mentionsAsText } from '@/lib/mentions'
import Avatar from '@/components/ui/Avatar'
import { useLaunch } from '@/hooks/launchpad/useLaunches'
import Post from '@/components/Post'
import { amountOf, hrefOf, previewPostIdOf, quotedSubjectOf } from './notificationModel'
import styles from './NotificationRow.module.scss'

const MAX_AVATARS = 10
const READ_DELAY_MS = 1500
const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

// The viewer's address rides along so the preview knows whether you already liked, reposted or
// bookmarked the post — without it every heart renders empty.
const postFetcher = ([, networkId, postId, viewerAddress]) =>
  getPostById(networkId, postId, viewerAddress || null).then((response) => (Array.isArray(response?.data) ? response.data[0] : response?.data) || null)

/**
 * @param {Object} props
 * @param {boolean} [props.deferRender] Skip rendering while offscreen (rows past the first screen).
 * @param {boolean} [props.mediaPriority] Passed to a post preview's gallery; see MediaGallery.
 */
export default function NotificationRow({ group, viewerAddress, onRead, deferRender = false, mediaPriority }) {
  const router = useRouter()
  const rowRef = useRef(null)
  const hasMarkedRead = useRef(false)

  const { meta, latest, actors, unreadIds } = group
  const Icon = meta.icon
  const href = useMemo(() => hrefOf(group), [group])
  const isUnread = unreadIds.length > 0

  // Your own activity needs no avatar — the row already says "You …", and a strip of your own
  // profile picture down the feed reads as noise.
  const isSelfOnly =
    actors.length <= 1 && (!actors[0] || sameAddress(actors[0], viewerAddress))
  // A followed coin's update or milestone is about the coin, not about whoever launched it
  const coinToken = coinTokenOf(latest)

  // One fetch per group — SWR dedupes rows that point at the same post, so a burst of likes on the
  // same post costs a single request instead of one per notification.
  const previewPostId = previewPostIdOf(group)
  const { data: post } = useSWR(
    previewPostId && group.networkId ? ['notification-post', group.networkId, previewPostId, viewerAddress] : null,
    postFetcher,
    // Deleted posts answer 404 forever — retrying them would burn requests for no preview.
    { revalidateOnFocus: false, shouldRetryOnError: false, keepPreviousData: true },
  )

  const preview = useMemo(() => {
    if (post) {
      const elements = post.content?.elements
      return {
        text: mentionsAsText(elements?.length ? elements[0]?.data?.text || '' : typeof post.content === 'string' ? post.content : ''),
        media: elements?.length > 1 ? firstImageUrl(elements[1]?.data?.items) : null,
      }
    }

    // A creator update quotes what the creator wrote; a milestone's sentence already says it all
    if (coinToken) {
      return latest.action_type === 'launchpad_creator_update' && latest.message ? { text: latest.message, media: null } : null
    }

    // Rows that fall back to the stored message already contain their subject — quoting it again
    // underneath would just repeat the line.
    const subject = meta.verb ? quotedSubjectOf(latest.message) : null
    return subject ? { text: mentionsAsText(subject), media: null } : null
  }, [post, latest.message, latest.action_type, meta.verb, coinToken])

  // Same reasoning: "You bought an NFT for 0.00001 MON" needs no 0.00001 MON pill beside it.
  const amount = useMemo(() => (meta.verb ? amountOf(latest) : null), [latest, meta.verb])

  useEffect(() => {
    if (!isUnread || !onRead) return

    const element = rowRef.current
    if (!element) return

    let readTimer = null
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasMarkedRead.current) {
          readTimer = setTimeout(() => {
            hasMarkedRead.current = true
            onRead(unreadIds)
            observer.disconnect()
          }, READ_DELAY_MS)
          return
        }

        clearTimeout(readTimer)
        readTimer = null
      },
      { threshold: 0.5 },
    )

    observer.observe(element)
    return () => {
      observer.disconnect()
      clearTimeout(readTimer)
    }
  }, [isUnread, onRead, unreadIds, post])

  // The whole row opens its target on click, but it cannot be one <a>: actor avatars and names are
  // real anchors, and an <a> can never nest inside another. The timestamp is the row's own link
  // instead — the keyboard and screen-reader route in, with new-tab and copy-link for free.
  const openTarget = () => href && router.push(href)
  const createdAt = latest.created_at ? new Date(latest.created_at) : null
  const hasDate = Boolean(createdAt) && !Number.isNaN(createdAt.getTime())

  if (meta.previewFrom === 'child' && post) {
    return (
      // <Post> never opens itself — feeds wrap it in the click target, and so must this row
      <div
        ref={rowRef}
        className={clsx(styles.row__post, deferRender && styles['row--deferred'])}
        onPointerDown={rememberCardPointerDown}
        onClick={(event) => {
          if (isTextSelectionDrag(event) || !href) return
          openPost(post, router)
        }}
        onMouseEnter={() => href && router.prefetch(href)}
      >
        <Post item={post} actions={['comment', 'repost', 'like', 'view', 'bookmark', 'share']} mediaPriority={mediaPriority} />
      </div>
    )
  }

  return (
    <article
      ref={rowRef}
      className={clsx(styles.row, isUnread && styles['row--unread'], href && styles['row--clickable'], deferRender && styles['row--deferred'])}
      data-tone={meta.tone}
      onClick={openTarget}
    >
      <span className={styles.row__icon}>
        <Icon size={30} weight={meta.weight || 'regular'} />
      </span>

      <div className={styles.row__body}>
        {coinToken && (
          <div className={styles.row__actors}>
            <CoinAvatar token={coinToken} />
          </div>
        )}
        {!coinToken && actors.length > 0 && !isSelfOnly && (
          <div className={styles.row__actors}>
            {actors.slice(0, MAX_AVATARS).map((actor) => (
              <ActorAvatar key={actor} address={actor} />
            ))}
          </div>
        )}

        <p className={styles.row__sentence}>
          {/* The dot is drawn for the eye only; this is what a screen reader hears, first */}
          {isUnread && <span className={styles.row__hidden}>Unread: </span>}
          <Sentence group={group} />
          <span className={styles.row__time}>
            {' · '}
            {href ? (
              <Link href={href} className={styles.row__timeLink} onClick={(event) => event.stopPropagation()}>
                <span className={styles.row__hidden}>Open, </span>
                <time dateTime={hasDate ? createdAt.toISOString() : undefined} title={hasDate ? createdAt.toLocaleString() : undefined} suppressHydrationWarning>
                  {toRelativeTime(latest.created_at)}
                </time>
              </Link>
            ) : (
              <time dateTime={hasDate ? createdAt.toISOString() : undefined} suppressHydrationWarning>
                {toRelativeTime(latest.created_at)}
              </time>
            )}
          </span>
        </p>

        {(preview?.text || preview?.media) && (
          <div className={styles.row__preview}>
            {preview.text && <p className={styles.row__previewText}>{preview.text}</p>}

          </div>
        )}

        {amount && <span className={styles.row__amount}>{amount}</span>}
      </div>

      {preview?.media && (
        <span className={styles.row__thumb}>
          <Image src={preview.media} alt="Post attachment" width={96} height={96} unoptimized />
        </span>
      )}
      {isUnread && <span className={styles.row__dot} aria-hidden="true" />}
    </article>
  )
}

/**
 * "<Alice> and 2 others liked your post". Without a verb for the action type — your own activity,
 * or a type the app does not know yet — the indexer's own sentence is shown instead.
 */
function Sentence({ group }) {
  const { meta, actors, latest } = group
  const [firstActor] = actors
  const { profile } = useProfile(meta.verb ? firstActor : null)

  const coinToken = coinTokenOf(latest)
  if (coinToken) return <CoinSentence notification={latest} token={coinToken} />

  if (!meta.verb || !firstActor) {
    if (latest.action_type === 'achievement_earned') {
      return <span className={styles.row__title}>{latest.title}{latest.message ? ` · ${latest.message}` : ''}</span>
    }
    return <span className={styles.row__title}>{latest.message || latest.title}</span>
  }

  const others = actors.length - 1
  const name = profile?.fullName || profile?.name || `${firstActor.slice(0, 6)}…${firstActor.slice(-4)}`

  return (
    <>
      <Link href={profilePath(firstActor, profile?.username)} className={styles.row__actorName} onClick={(event) => event.stopPropagation()}>
        {name}
      </Link>
      {others > 0 && <span className={styles.row__others}> and {compactNumber.format(others)} {others === 1 ? 'other' : 'others'}</span>}
      <span className={styles.row__verb}> {meta.verb}</span>
    </>
  )
}

/** The coin a launchpad notification is about, or null for every other kind. */
function coinTokenOf(notification) {
  if (!notification.action_type?.startsWith('launchpad_')) return null
  return notification.data?.token || notification.entity_id || null
}

const symbolFromTitle = (title = '') => title.match(/^\$([^:\s]+)/)?.[1] ?? null

/**
 * "$NYAN creator posted an update" or "$NYAN reached a sustained $100k market cap": the coin
 * leads, linked to its page. The stored title carries the milestone ("$NYAN: sustained …").
 */
function CoinSentence({ notification, token }) {
  const { data: launch } = useLaunch(token)
  const symbol = launch?.symbol || symbolFromTitle(notification.title) || 'coin'
  const coin = (
    <Link href={`/launchpad/${token}`} className={styles.row__actorName} onClick={(event) => event.stopPropagation()}>
      ${symbol}
    </Link>
  )
  if (notification.action_type === 'launchpad_creator_update') {
    return <>{coin}<span className={styles.row__verb}> creator posted an update</span></>
  }
  const milestone = notification.title?.split('sustained ')[1]
  if (milestone === 'graduation') return <>{coin}<span className={styles.row__verb}> graduated</span></>
  return <>{coin}<span className={styles.row__verb}>{milestone ? ` reached a sustained ${milestone}` : ' hit a milestone'}</span></>
}

/** The coin's picture, linked to its page; its initials until the launch loads or without one. */
function CoinAvatar({ token }) {
  const { data: launch } = useLaunch(token)
  return (
    <Link href={`/launchpad/${token}`} className={clsx(styles.row__avatar, styles['row__avatar--coin'])} onClick={(event) => event.stopPropagation()} title={launch ? `${launch.name} ($${launch.symbol})` : undefined}>
      {launch?.imageUrl ? <Avatar src={launch.imageUrl} alt={launch.name} size={40} /> : <span className={styles.row__coinInitials}>{(launch?.symbol || '?').slice(0, 2)}</span>}
    </Link>
  )
}

function ActorAvatar({ address }) {
  const { profile } = useProfile(address)

  if (!profile) return <span className={clsx(styles.row__avatar, styles['row__avatar--pending'])} />

  return (
    <Link href={profilePath(address, profile.username)} className={styles.row__avatar} onClick={(event) => event.stopPropagation()} title={profile.fullName || profile.name}>
      <Avatar src={profile.profileImage} alt={profile.name} size={40} />
    </Link>
  )
}

// Mirrors Gallery's resolver, narrowed to the single still image a preview can show.
function firstImageUrl(items) {
  const item = items?.find((candidate) => candidate?.type !== 'video' && candidate?.type !== 'audio')
  if (!item?.cid) return null
  if (item.cid.startsWith('http')) return item.cid

  return resolveIPFSImageUrl(item.cid, { width: 192 })
}
