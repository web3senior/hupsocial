'use client'

import { Spinner } from '@/components/Loading'
import Link from 'next/link'
import { useMemo } from 'react'
import useSWR from 'swr'
import useSWRInfinite from 'swr/infinite'
import { seedPost, usePost } from '@/db/posts'
import { ArrowSquareOutIcon, ArrowsCounterClockwiseIcon, ClockIcon, HeartIcon, PulseIcon, UserIcon } from '@phosphor-icons/react'
import { useConnection } from 'wagmi'
import Profile from '@/components/Profile'
import { toRelativeTime } from '@/lib/dateHelper'
import { getPostById } from '@/lib/api'
import styles from './LikedPosts.module.scss'

const PAGE_SIZE = 20

/**
 * One page of the viewer's likes. Throws on a failed read so SWR keeps the pages it already has
 * on screen rather than replacing them with nothing.
 * @param {string} url
 */
const likedFetcher = async (url) => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok || !payload.success) throw new Error(payload.error || 'Failed to fetch liked posts')
  return payload
}

export default function LikedPosts() {
  const { address, isConnected } = useConnection()

  // SWR's cache outlives the route, so coming back to Liked paints the pages already read and
  // refreshes the first one behind them, instead of starting over on a spinner
  const getKey = (index, previous) => {
    if (!isConnected || !address) return null
    if (index > 0 && !previous?.nextPage) return null
    const params = new URLSearchParams({
      wallet_address: address,
      page: String(index === 0 ? 1 : previous.nextPage),
      limit: String(PAGE_SIZE),
    })
    return `/api/v1/networks/posts/liked?${params}`
  }
  const { data: pages, error: fetchError, isValidating, size, setSize, mutate } = useSWRInfinite(getKey, likedFetcher, {
    revalidateOnFocus: false,
  })

  const items = useMemo(() => (pages ?? []).flatMap((page) => page.data ?? []), [pages])
  const lastPage = pages?.[pages.length - 1]
  const nextPage = lastPage?.nextPage ?? null
  const totalCount = pages?.[0]?.meta?.total_count || 0
  const isLoading = isValidating || (size > 0 && pages?.length !== size && !fetchError)
  const error = fetchError ? 'Could not load liked posts.' : null

  const loadLikedPosts = ({ append = false } = {}) => (append ? setSize(size + 1) : mutate())

  const visibleItems = useMemo(
    () =>
      isConnected && address
        ? items.filter(
            (item) => item.actor_wallet_address?.toLowerCase() === address.toLowerCase(),
          )
        : [],
    [address, isConnected, items],
  )

  const hasItems = visibleItems.length > 0
  const activeNextPage = hasItems ? nextPage : null

  const headerLabel = useMemo(() => {
    if (!hasItems) return 'Liked Posts'
    return `${totalCount} liked posts`
  }, [hasItems, totalCount])

  if (!isConnected) {
    return (
      <div className={styles.container}>
        <div className={styles.status}>
          <UserIcon size={20} />
          Please connect your wallet to view liked posts.
        </div>
      </div>
    )
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h4>
          <HeartIcon size={18} weight="fill" />
          {headerLabel}
        </h4>
        <button
          type="button"
          onClick={() => loadLikedPosts()}
          className={styles.refreshButton}
          disabled={isLoading}
          aria-label="Refresh liked posts"
          title="Refresh liked posts"
        >
          {isLoading ? <Spinner size={16} color="currentColor" label="Refreshing" /> : <ArrowsCounterClockwiseIcon size={16} />}
        </button>
      </div>

      <div className={styles.feed}>
        {!hasItems && isLoading ? (
          <div className={styles.status}>
            <Spinner color="currentColor" size={16} />
            Loading liked items...
          </div>
        ) : null}

        {!hasItems && !isLoading ? (
          <div className={styles.status}>
            <HeartIcon size={18} />
            No liked posts found.
          </div>
        ) : null}

        {visibleItems.map((item) => (
          <LikedPostRow 
            key={item.id} 
            item={item} 
            currentAddress={address} 
          />
        ))}
      </div>

      <div className={styles.footer}>
        {activeNextPage ? (
          <button
            type="button"
            onClick={() => loadLikedPosts({ page: activeNextPage, append: true })}
            disabled={isLoading}
            className={styles.loadMore}
          >
            {isLoading ? (
              <>
                <Spinner color="currentColor" size={16} />
                Loading...
              </>
            ) : (
              'Load more'
            )}
          </button>
        ) : (
          hasItems && (
            <div className={styles.status}>
              <ClockIcon size={14} />
              End of list
            </div>
          )
        )}
      </div>

      {error && <p className={styles.error}>{error}</p>}
    </div>
  )
}

function LikedPostRow({ item, currentAddress }) {
  const targetAuthor = item.recipient_wallet_address
  const href = getPostHref(item)

  const entityId = item.data?.parent_post_id || item.entity_id || item.data?.post_id
  const networkId = item.network_id || item.data?.network_id

  // A post this session has already shown anywhere (feed, profile, thread) paints from the post
  // store at once; only one it has never seen is fetched, and that fetch fills the store too
  const stored = usePost(networkId, entityId)
  const { data: fetched, isLoading } = useSWR(
    networkId && entityId && !stored ? ['liked-post', networkId, entityId, currentAddress ?? null] : null,
    async () => {
      const res = await getPostById(networkId, entityId, currentAddress)
      const row = (Array.isArray(res?.data) ? res.data[0] : res?.data) || null
      if (row) seedPost(row)
      return row
    },
    { revalidateOnFocus: false, onError: (err) => console.error('Error fetching liked post raw content:', err) },
  )
  const post = stored ?? fetched ?? null
  const isLoadingPost = !post && isLoading

  const postTextPreview = useMemo(() => {
    if (!post) return null

    if (post.content?.elements?.length > 0) {
      return post.content.elements[0]?.data?.text || ''
    }

    return typeof post.content === 'string' ? post.content : null
  }, [post])

  return (
    <article className={styles.activityRow}>
      <div className={`${styles.iconBox} ${styles.likedIcon}`}>
        <HeartIcon size={18} weight="fill" style={{color: `var(--liked-color)`}} />
      </div>

      <div className={styles.rowBody}>
        <div className={styles.profileWrapper}>
          <Profile creator={targetAuthor} networkId={item.network_id} />
        </div>

        <div className={styles.messageGroup}>
          <strong>Liked Post by {targetAuthor?.slice(0, 6)}...{targetAuthor?.slice(-4)}</strong>
          
          {isLoadingPost && (
            <div className={styles.postPreviewLoader}>
              <Spinner color="currentColor" size={12} />
              <span>Loading content...</span>
            </div>
          )}

          {postTextPreview && (
            <div className={styles.postPreview}>
              {postTextPreview}
            </div>
          )}

          <div className={styles.meta}>
            {item.entity_id && <span>Post #{item.entity_id}</span>}
            {item.created_at && <time>{toRelativeTime(item.created_at)}</time>}
          </div>
        </div>
      </div>

      {href && (
        <Link href={href} className={styles.openLink} aria-label="View original post">
          <ArrowSquareOutIcon size={16} />
        </Link>
      )}
    </article>
  )
}

function getPostHref(item) {
  const networkId = item.network_id || item.data?.network_id
  const entityId = item.entity_id || item.data?.parent_post_id || item.data?.post_id

  if (networkId && item.entity_type === 'post' && entityId) {
    return `/networks/${networkId}/${entityId}`
  }

  if (!item.action_url) return null

  if (item.action_url.startsWith('/posts/')) {
    const [path, queryString] = item.action_url.split('?')
    const postId = path.replace('/posts/', '')
    const params = new URLSearchParams(queryString || '')
    const legacyNetworkId = params.get('network_id') || networkId

    if (legacyNetworkId && postId) {
      return `/networks/${legacyNetworkId}/${postId}`
    }
  }

  return item.action_url
}