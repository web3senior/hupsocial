'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { FeedSpinner } from '@/components/Loading'
import Post from '@/components/Post'
import ReplyContext from '@/components/ReplyContext'
import FeedError from '@/components/ui/FeedError'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { postKey } from '@/db/posts'
import { isTextSelectionDrag, rememberCardPointerDown } from '@/lib/cardClick'
import { openPost } from '@/stores/usePostOverlayStore'
import styles from '../page.module.scss'

const ACTIONS = ['like', 'comment', 'share', 'repost', 'tip', 'view', 'quote', 'bookmark']

const SORTS = [
  { value: 'latest', label: 'Latest' },
  { value: 'top', label: 'Top', title: 'Most liked and replied to' },
]

// The first card is on the first screen, where its picture is worth hurrying
const PRIORITY_MEDIA_CARDS = 1
// Cards from here on skip rendering while offscreen; see .post--deferred
const DEFERRED_RENDER_FROM_INDEX = 3
// Far enough ahead that the next page is usually in before the reader is
const LOAD_AHEAD = '800px'

/**
 * The posts a search found, with their order and the pages after the first. Cards come without the
 * reply preview the feeds have: a reply that matches is a result of its own.
 * @param {Object} props
 * @param {Object} props.posts What usePostSearch returns.
 * @param {string} props.title
 * @param {'latest'|'top'} props.sort
 * @param {Function} props.onSort
 * @param {Function} props.cardStyle From useFeedScrollRestore.
 * @param {boolean} props.isRestored Repainted in place from an earlier visit, so nothing fades in.
 */
export default function PostResults({ posts, title, sort, onSort, cardStyle, isRestored }) {
  const router = useRouter()
  const loaderRef = useRef(null)
  const { rows, page, hasMore, isLoadingMore, hasMoreFailed, loadMore } = posts

  const loadAhead = useEffectEvent(() => loadMore())

  useEffect(() => {
    const loader = loaderRef.current
    if (!loader || !hasMore) return

    // A busy page hands over several sightings at once, oldest first; only the last one is now
    const observer = new IntersectionObserver((sightings) => sightings.at(-1).isIntersecting && loadAhead(), { rootMargin: LOAD_AHEAD })
    observer.observe(loader)
    return () => observer.disconnect()
    // Anew for every page: one that still leaves the end of the list in view has to ask again
  }, [hasMore, page])

  return (
    <section className={styles.posts} aria-label="Posts" aria-busy={posts.isLoading}>
      <header className={styles.section__header}>
        <h2 className={styles.section__title}>{title}</h2>
        {rows.length > 1 && <SegmentedControl label="Order" size="sm" options={SORTS} value={sort} onChange={onSort} />}
      </header>

      {rows.map((item, index) => {
        const key = postKey(item)
        return (
          <section
            key={key}
            // What the scroll restore anchors to and measures; see useFeedScrollRestore
            data-post-key={key}
            style={cardStyle(key)}
            className={clsx(styles.post, index >= DEFERRED_RENDER_FROM_INDEX && styles['post--deferred'], !isRestored && ['animate', 'fade'])}
            onPointerDown={rememberCardPointerDown}
            onClick={(event) => {
              event.stopPropagation()
              if (!isTextSelectionDrag(event)) openPost(item, router)
            }}
            onMouseEnter={() => router.prefetch(`/networks/${item.network_id}/${item.id}`)}
            onTouchStart={() => router.prefetch(`/networks/${item.network_id}/${item.id}`)}
          >
            <ReplyContext parent={item.reply_parent} />
            <Post item={item} actions={ACTIONS} mediaPriority={index < PRIORITY_MEDIA_CARDS} />
          </section>
        )
      })}

      {hasMore &&
        (hasMoreFailed ? (
          // In the loader's place, so a page that failed waits for the button instead of asking on and on
          <FeedError message="More posts didn’t load." onRetry={loadMore} />
        ) : (
          <div ref={loaderRef} className={styles.posts__more}>
            {isLoadingMore ? (
              <FeedSpinner label="Loading more posts" />
            ) : (
              <button type="button" className={styles.section__action} onClick={loadMore}>
                Load more
              </button>
            )}
          </div>
        ))}
    </section>
  )
}
