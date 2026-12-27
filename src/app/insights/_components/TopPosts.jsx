'use client'

import { useState } from 'react'
import Link from 'next/link'
import EmptyState from '@/components/ui/EmptyState'
import { measureBy, rankPosts } from '@/lib/insights/insightsMath'
import { POST_FORMAT_LABELS } from '@/lib/insights/postFormats'
import { resolveIPFSImageUrl } from '@/lib/storageHelper'
import { formatNumber, formatPostDate, formatShort } from './format'
import { FORMAT_ICONS } from './formatIcons'
import { POST_METRIC_DETAILS } from './metrics'
import Panel from './Panel'
import styles from './TopPosts.module.scss'

const SHOWN = 5
const THUMBNAIL_PIXELS = 160

/** The post's picture, or the sign of its kind when it has none or it will not load. */
function PostPicture({ post }) {
  const [isBroken, setIsBroken] = useState(false)
  const src = post.image && !isBroken ? resolveIPFSImageUrl(post.image, { width: THUMBNAIL_PIXELS, still: true }) : null
  const Icon = FORMAT_ICONS[post.format]

  return (
    <span className={styles.top__picture} aria-hidden="true">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setIsBroken(true)} />
      ) : (
        <Icon size={22} />
      )}
    </span>
  )
}

/**
 * The posts that got the most of the picked number in the period, whenever they were published.
 * @param {Object} props
 * @param {Array} props.posts The API's leading posts, with their counts for the period.
 * @param {Object} props.metric What to rank by, from listMetricOf.
 */
export default function TopPosts({ posts, metric }) {
  const ranked = rankPosts(posts, metric.key, SHOWN)

  return (
    <Panel title="Top posts" intro={`By ${metric.many} in this period.`}>
      {ranked.length === 0 ? (
        <EmptyState>No post got any {metric.many} in this period.</EmptyState>
      ) : (
        <ol className={styles.top__list}>
          {ranked.map((post) => {
            const score = measureBy(post, metric.key)
            return (
              <li key={`${post.network_id}-${post.id}`}>
                <Link href={`/networks/${post.network_id}/${post.id}`} className={styles.top__post}>
                  <PostPicture post={post} />
                  <span className={styles.top__body}>
                    {post.text && (
                      <span className={styles.top__text} dir="auto">
                        {post.text}
                      </span>
                    )}
                    <span className={styles.top__meta}>
                      <span>
                        {POST_FORMAT_LABELS[post.format]} · {formatPostDate(post.at)}
                      </span>
                      {POST_METRIC_DETAILS.filter((detail) => detail.key !== metric.key && post[detail.key] > 0).map((detail) => (
                        <span key={detail.key} className={styles.top__count} role="img" aria-label={`${formatNumber(post[detail.key])} ${post[detail.key] === 1 ? detail.one : detail.many}`}>
                          <detail.Icon size={14} />
                          {formatShort(post[detail.key])}
                        </span>
                      ))}
                    </span>
                  </span>
                  <span className={styles.top__score}>
                    <strong>{formatShort(score)}</strong>
                    {score === 1 ? metric.one : metric.many}
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
      )}
    </Panel>
  )
}
