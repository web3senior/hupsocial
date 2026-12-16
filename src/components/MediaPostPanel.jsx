'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useConnection } from 'wagmi'
import Post from '@/components/Post'
import Comments from '@/components/Comments'
import ThreadBar from '@/app/networks/[networkId]/[postId]/_components/ThreadBar'
import ReplyBar from '@/app/networks/[networkId]/[postId]/_components/ReplyBar'
import { DEFAULT_COMMENTS_SORT } from '@/lib/commentsRequest'
import { usePost } from '@/db/posts'
import styles from './MediaPostPanel.module.scss'

const POST_ACTIONS = ['like', 'comment', 'repost', 'tip', 'view', 'share', 'bookmark']

/**
 * The post beside its media in the lightbox, the way Threads lays out its media viewer: the post
 * without its gallery (the media already fills the rest of the screen), then the same sort row,
 * reply bar and replies the post page shows under it.
 * @param {Object} props
 * @param {Object} props.post The row whose media is open: the original, never a repost row.
 * @param {Function} props.onNavigate Called once anything in here takes the page to another URL
 *   (a reply, a profile, the post's time), so the viewer gets out of the way of where it went.
 */
export default function MediaPostPanel({ post, onNavigate }) {
  // The same viewer key PostDetails reads the thread with, so the two share one cached list
  const { address } = useConnection()
  const networkId = String(post.network_id)
  // The store's copy wins when there is one: it follows edits and carries the viewer's flags
  const live = usePost(networkId, post.id) ?? post
  // Replies open on Top, as on the post page; the choice lasts while the viewer is open
  const [sort, setSort] = useState(DEFAULT_COMMENTS_SORT)

  // Every way out of here is a link or openPost, and both move the pathname (openPost through
  // pushState, which Next syncs). The viewer is a modal over the page that was left; when a post
  // opens in place that page is hidden, and the modal would sit there unseen with the whole
  // document inert behind it.
  const pathname = usePathname()
  const openedOnRef = useRef(pathname)
  const onNavigateRef = useRef(onNavigate)
  useEffect(() => {
    onNavigateRef.current = onNavigate
  })
  useEffect(() => {
    if (pathname !== openedOnRef.current) onNavigateRef.current?.()
  }, [pathname])

  return (
    <div className={styles['media-post-panel']}>
      <Post item={live} chainId={networkId} actions={POST_ACTIONS} hideMedia />
      <ThreadBar post={live} networkId={networkId} sort={sort} onSortChange={setSort} />
      <ReplyBar post={live} networkId={networkId} />
      <Comments networkId={networkId} postId={live.id} viewerAddress={address} sort={sort} threadAuthor={live.wallet_address} />
    </div>
  )
}
