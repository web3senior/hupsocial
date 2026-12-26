'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { usePost } from '@/db/posts'
import NewPost from './NewPost'
import QuoteComposer from './QuoteComposer'
import Bookmark from './ui/Bookmark'
import CommentAction from './ui/CommentAction'
import Like from './ui/Like'
import Repost from './ui/Repost'
import Share from './ui/Share'
import postStyles from './Post.module.scss'
import styles from './MediaPostActions.module.scss'

/**
 * A post's actions over its video in the media viewer, so liking or replying does not mean
 * leaving it. The row is the post card's own, restyled for a dark picture.
 * @param {Object} props
 * @param {Object} props.post The post whose media is open: the original, never a repost row.
 */
export default function MediaPostActions({ post }) {
  // The store's copy wins when there is one: it follows edits and carries the viewer's flags
  const live = usePost(String(post.network_id), post.id) ?? post
  const [composer, setComposer] = useState(null)
  const closeComposer = () => setComposer(null)

  return (
    <>
      <div className={clsx(postStyles.post__actions, styles['media-post-actions'])}>
        <div className={clsx(postStyles.post__actions__group, 'flex flex-row align-items-center justify-content-center')}>
          <Like post={live} />
          <CommentAction post={live} onComment={() => setComposer('reply')} />
          <Repost post={live} onQuote={() => setComposer('quote')} />
          <Share item={live} />
          <Bookmark post={live} />
        </div>
      </div>

      {/* On <body>, out of reach of the player's white-on-dark styles */}
      {composer &&
        createPortal(
          composer === 'reply' ? (
            <NewPost actionType="comment" replyTarget={live} onClose={closeComposer} />
          ) : (
            <QuoteComposer post={live} onClose={closeComposer} />
          ),
          document.body
        )}
    </>
  )
}
