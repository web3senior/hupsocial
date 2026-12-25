'use client'

import clsx from 'clsx'
import { useParams } from 'next/navigation'
import { useConnection } from 'wagmi'
import Post from '@/components/Post'
import Comments from '@/components/Comments'
import { usePost } from '@/db/posts'
import pageStyles from './page.module.scss'
import detailStyles from './_components/PostDetails.module.scss'
import PostTitleRow from './_components/PostTitleRow'
import PostDetailsSkeleton from './_components/PostDetailsSkeleton'

// Every navigation into this dynamic route pays a server roundtrip, and this
// boundary is what the user sees during it. Any post this session has already
// shown — in a feed, a thread, a quote — is in the post store, so paint the real
// post here — the markup mirrors PostDetails exactly, making the Suspense swap
// invisible.
export default function Loading() {
  const params = useParams()
  const { address } = useConnection()
  const targetId = params?.postId
  // Looked up by the route's own network and id, so it is always the post being navigated to
  const currentPost = usePost(params?.networkId, targetId)
  // A post deleted in this session is still in the store, emptied (lib/postDeletion)
  const cachedMatchesTarget = Boolean(currentPost) && !currentPost.is_deleted

  return (
    <>
      {/* Same as page.jsx: no PageTitle, PostTitleRow is the title and clears the header */}
      <div className={pageStyles.page}>
        {cachedMatchesTarget ? (
          <div className={detailStyles.post}>
            <div className={clsx('__container', detailStyles.title)} data-width={`small`}>
              <PostTitleRow post={currentPost} networkId={params?.networkId} />
            </div>
            <div className={clsx('__container', detailStyles.page__container)} data-width={`small`}>
              <div className={clsx(detailStyles.grid, 'flex flex-column')}>
                {/* No entry animation: PostDetails renders this same article without one
                    after the Suspense swap, and a restarted `animate fade` (backwards
                    fill + delay) blanks the already-visible post — a visible flash. */}
                <article className={detailStyles.post}>
                  <Post
                    item={currentPost}
                    showContent={true}
                    chainId={currentPost.network_id || params?.networkId}
                    actions={['like', 'comment', 'repost', 'tip', 'view', 'share', 'bookmark']}
                  />
                </article>
              </div>
              {/* Same cache-first component PostDetails mounts: a thread this session
                  already loaded repaints here instead of shimmering for the whole
                  roundtrip, and a cold one shares its request with PostDetails'.
                  The route params come first in both places so the two mounts
                  derive an identical cache key. */}
              <Comments
                networkId={params?.networkId || currentPost.network_id}
                postId={currentPost.is_repost > 0 ? currentPost.is_repost : targetId ?? currentPost.id}
                viewerAddress={address}
              />
            </div>
          </div>
        ) : (
          <Skeleton networkId={params?.networkId} />
        )}
      </div>
    </>
  )
}

// Fallback for entries without a cached post (direct URL, refresh, expired cache)
function Skeleton({ networkId }) {
  return (
    <div className={detailStyles.post}>
      <div className={clsx('__container', detailStyles.title)} data-width={`small`}>
        <PostTitleRow post={null} networkId={networkId} />
      </div>
      <div className={clsx('__container', detailStyles.page__container)} data-width={`small`}>
        <PostDetailsSkeleton />
      </div>
    </div>
  )
}
