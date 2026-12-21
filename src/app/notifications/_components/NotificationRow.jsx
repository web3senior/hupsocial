'use client'

import Image from 'next/image'
import { sameAddress } from '@/lib/address'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { ArrowBendUpLeftIcon } from '@phosphor-icons/react'
import { useProfile } from '@/hooks/useProfile'
import { profilePath } from '@/lib/username'
import { getPostById } from '@/lib/api'
import { rememberCardPointerDown, isTextSelectionDrag } from '@/lib/cardClick'
import { openPost } from '@/stores/usePostOverlayStore'
import { toRelativeTime } from '@/lib/dateHelper'
import { resolveIPFSImageUrl } from '@/lib/storageHelper'
import { internalPathOf, renderMarkdown } from '@/lib/markdown'
import Avatar from '@/components/ui/Avatar'
import Like from '@/components/ui/Like'
import NewPost from '@/components/NewPost'
import { useLaunch } from '@/hooks/launchpad/useLaunches'
import { amountOf, hrefOf, previewPostIdOf, quotedSubjectOf } from './notificationModel'
import styles from './NotificationRow.module.scss'

// The lead avatar shows the first actor; the strip under the sentence shows who else joined in
const MAX_STACKED_ACTORS = 5
const LEAD_AVATAR_SIZE = 44
const STACK_AVATAR_SIZE = 24
const READ_DELAY_MS = 1500
const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

// The viewer's address rides along so the preview knows whether you already liked the post —
// without it the bubble's heart always renders empty.
const postFetcher = ([, networkId, postId, viewerAddress]) =>
  getPostById(networkId, postId, viewerAddress || null).then((response) => (Array.isArray(response?.data) ? response.data[0] : response?.data) || null)

/**
 * One activity row: the actor's avatar wearing a badge for what they did, the sentence and time,
 * then either a bold subject line (your post, the market, the community) or — when the row quotes
 * someone else's words — a speech bubble with Reply and Like under it.
 *
 * @param {Object} props
 * @param {boolean} [props.deferRender] Skip rendering while offscreen (rows past the first screen).
 * @param {boolean} [props.mediaPriority] Load the row's thumbnail eagerly (top of the list).
 */
export default function NotificationRow({ group, viewerAddress, onRead, deferRender = false, mediaPriority = false }) {
  const router = useRouter()
  const rowRef = useRef(null)
  const [replyTarget, setReplyTarget] = useState(null)

  const { meta, latest, actors, unreadIds } = group
  const Icon = meta.icon
  const href = useMemo(() => hrefOf(group), [group])
  const isUnread = unreadIds.length > 0

  // Your own activity and Hup's own notices have no one to picture — the row then leads with its
  // icon instead, and a strip of your own face down the feed would read as noise.
  const isSelfOnly = actors.length <= 1 && (!actors[0] || sameAddress(actors[0], viewerAddress))
  // A followed coin's update or milestone is about the coin, not about whoever launched it
  const coinToken = coinTokenOf(latest)
  const leadActor = !coinToken && !isSelfOnly ? actors[0] : null
  const stackedActors = leadActor ? actors.slice(1, 1 + MAX_STACKED_ACTORS) : []
  const hiddenActors = leadActor ? Math.max(0, actors.length - 1 - MAX_STACKED_ACTORS) : 0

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
        text: elements?.length ? elements[0]?.data?.text || '' : typeof post.content === 'string' ? post.content : '',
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
    return subject ? { text: subject, media: null } : null
  }, [post, latest.message, latest.action_type, meta.verb, coinToken])

  const hasPreview = Boolean(preview?.text || preview?.media)
  const isBubble = Boolean(meta.bubble) && hasPreview
  // Reply and Like act on the quoted post itself, so they wait until it has loaded
  const showActions = isBubble && Boolean(post)

  // "You bought an NFT for 0.00001 MON" needs no 0.00001 MON pill beside it.
  const amount = useMemo(() => (meta.verb ? amountOf(latest) : null), [latest, meta.verb])

  useEffect(() => {
    if (!isUnread || !onRead) return

    const element = rowRef.current
    if (!element) return

    // A group can gain more unread IDs when an older page lands. Observe the current set
    // each time, and only count uninterrupted viewing time in a visible tab.
    let readTimer
    let inView = false
    const updateTimer = () => {
      clearTimeout(readTimer)
      if (!inView || document.hidden) return
      readTimer = setTimeout(() => {
        observer.disconnect()
        document.removeEventListener('visibilitychange', updateTimer)
        onRead(unreadIds)
      }, READ_DELAY_MS)
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        inView = entry.intersectionRatio >= 0.5
        updateTimer()
      },
      { threshold: 0.5 },
    )

    observer.observe(element)
    document.addEventListener('visibilitychange', updateTimer)
    return () => {
      document.removeEventListener('visibilitychange', updateTimer)
      observer.disconnect()
      clearTimeout(readTimer)
    }
  }, [isUnread, onRead, unreadIds])

  // The whole row opens its target, but it cannot be one <a>: avatars, names and the action
  // buttons are interactive too, and those can never nest inside an anchor. The timestamp is the
  // row's own link instead — the keyboard and screen-reader route in, with new-tab for free.
  // A loaded post opens in place over the feed, the way every feed card opens.
  const openTarget = (event) => {
    if (isTextSelectionDrag(event) || !href) return
    if (post && href === `/networks/${post.network_id}/${post.id}`) openPost(post, router)
    else router.push(href)
  }

  const createdAt = latest.created_at ? new Date(String(latest.created_at).replace(' ', 'T')) : null
  const hasDate = Boolean(createdAt) && !Number.isNaN(createdAt.getTime())
  const time = (
    <time
      dateTime={hasDate ? createdAt.toISOString() : undefined}
      title={hasDate ? createdAt.toLocaleString() : undefined}
      suppressHydrationWarning
    >
      {toRelativeTime(latest.created_at)}
    </time>
  )

  const thumb = preview?.media && (
    <span className={styles.row__thumb}>
      <Image src={preview.media} alt="Post attachment" width={96} height={96} unoptimized priority={mediaPriority} />
    </span>
  )

  return (
    <>
      <article
        ref={rowRef}
        className={clsx(styles.row, isUnread && styles['row--unread'], href && styles['row--clickable'], deferRender && styles['row--deferred'])}
        data-tone={meta.tone}
        onPointerDown={rememberCardPointerDown}
        onClick={openTarget}
        onMouseEnter={() => href && router.prefetch(href)}
      >
        <div className={styles.row__lead}>
          {coinToken && <CoinAvatar token={coinToken} />}
          {leadActor && <ActorAvatar address={leadActor} size={LEAD_AVATAR_SIZE} />}
          {!coinToken && !leadActor && (
            <span className={styles.row__glyph} aria-hidden="true">
              <Icon size={22} weight={meta.weight || 'regular'} />
            </span>
          )}
          {(coinToken || leadActor) && (
            <span className={styles.row__badge} aria-hidden="true">
              <Icon size={12} weight="fill" />
            </span>
          )}
        </div>

        <div className={styles.row__body}>
          <div className={styles.row__head}>
            <p className={styles.row__sentence}>
              {/* The dot is drawn for the eye only; this is what a screen reader hears, first */}
              {isUnread && <span className={styles.row__hidden}>Unread: </span>}
              <Sentence group={group} />
            </p>

            <span className={styles.row__time}>
              {isUnread && <span className={styles.row__dot} aria-hidden="true" />}
              {href ? (
                <Link href={href} className={styles.row__timeLink} onClick={(event) => event.stopPropagation()}>
                  <span className={styles.row__hidden}>Open, </span>
                  {time}
                </Link>
              ) : (
                time
              )}
            </span>
          </div>

          {hasPreview && !isBubble && (
            <div className={styles.row__subject}>
              {preview.text && <PreviewText text={preview.text} className={styles.row__subjectText} />}
              {thumb}
            </div>
          )}

          {stackedActors.length > 0 && (
            <div className={styles.row__stack}>
              {stackedActors.map((actor) => (
                <ActorAvatar key={actor} address={actor} size={STACK_AVATAR_SIZE} stacked />
              ))}
              {hiddenActors > 0 && <span className={styles.row__stackMore}>+{compactNumber.format(hiddenActors)}</span>}
            </div>
          )}

          {isBubble && (
            <div className={styles.row__bubble}>
              {preview.text && <PreviewText text={preview.text} className={styles.row__bubbleText} />}
              {thumb}
            </div>
          )}

          {amount && <span className={styles.row__amount}>{amount}</span>}

          {showActions && (
            <div className={styles.row__actions}>
              {post.allow_comment !== false && (
                <button
                  type="button"
                  className={styles.row__action}
                  onClick={(event) => {
                    event.stopPropagation()
                    setReplyTarget(post)
                  }}
                >
                  <ArrowBendUpLeftIcon size={16} weight="bold" aria-hidden="true" />
                  Reply
                </button>
              )}
              {/* Like stops its own click; the wrapper only gives it the pill */}
              <span className={clsx(styles.row__action, styles['row__action--like'])}>
                <Like post={post} />
              </span>
            </div>
          )}
        </div>
      </article>

      {/* Outside the article: React events bubble through the component tree, so a click inside
          the composer would otherwise reach the row and navigate away mid-reply */}
      {replyTarget && <NewPost actionType="comment" replyTarget={replyTarget} onClose={() => setReplyTarget(null)} />}
    </>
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
      {others > 0 && (
        <>
          <span className={styles.row__verb}> and </span>
          <span className={styles.row__others}>
            {compactNumber.format(others)} {others === 1 ? 'other' : 'others'}
          </span>
        </>
      )}
      <span className={styles.row__verb}> {meta.verb}</span>
    </>
  )
}

/**
 * The quoted post text, rendered as the feed renders it — bold, links and mentions instead of
 * raw `**` markers. A link inside the snippet opens its own target, not the row's: internal
 * paths go through the client router, offsite ones keep their new tab.
 */
function PreviewText({ text, className }) {
  const router = useRouter()
  const html = useMemo(() => renderMarkdown(text), [text])

  const handleClick = (event) => {
    const anchor = event.target.closest?.('a[href]')
    if (!anchor) return

    event.stopPropagation()
    const path = internalPathOf(anchor.getAttribute('href'))
    if (!path || event.metaKey || event.ctrlKey || event.shiftKey) return

    event.preventDefault()
    router.push(path)
  }

  return <div className={className} dir="auto" onClick={handleClick} dangerouslySetInnerHTML={{ __html: html }} />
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
    <Link
      href={`/launchpad/${token}`}
      className={clsx(styles.row__avatar, styles['row__avatar--coin'])}
      onClick={(event) => event.stopPropagation()}
      title={launch ? `${launch.name} ($${launch.symbol})` : undefined}
    >
      {launch?.imageUrl ? (
        <Avatar src={launch.imageUrl} alt={launch.name} size={LEAD_AVATAR_SIZE} />
      ) : (
        <span className={styles.row__coinInitials}>{(launch?.symbol || '?').slice(0, 2)}</span>
      )}
    </Link>
  )
}

function ActorAvatar({ address, size, stacked = false }) {
  const { profile } = useProfile(address)
  const className = clsx(styles.row__avatar, stacked && styles['row__avatar--stacked'])

  if (!profile) return <span className={clsx(className, styles['row__avatar--pending'])} />

  return (
    <Link href={profilePath(address, profile.username)} className={className} onClick={(event) => event.stopPropagation()} title={profile.fullName || profile.name}>
      <Avatar src={profile.profileImage} alt={profile.name} size={size} />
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
