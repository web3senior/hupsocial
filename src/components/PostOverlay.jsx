'use client'

import { useEffect } from 'react'
import PostDetails from '@/app/networks/[networkId]/[postId]/_components/PostDetails'
import pageStyles from '@/app/networks/[networkId]/[postId]/page.module.scss'
import { usePageTitleStore } from '@/stores/usePageTitleStore'

/**
 * The post page's body, rendered client-side for a post opened in place (PostOverlayHost).
 * Mirrors app/networks/[networkId]/[postId]/page.jsx — same wrapper and PostDetails —
 * so an in-place open and a direct visit to the URL look identical.
 * @param {{ entry: { path: string, networkId: string, postId: string, post: Object } }} props
 */
export default function PostOverlay({ entry }) {
  // Set here rather than through PageTitle, whose cleanup resets to the bare site name: the page
  // underneath never remounted, so it would not set its own title back on close
  useEffect(() => {
    const previous = document.title
    document.title = `${process.env.NEXT_PUBLIC_NAME} | Post`
    return () => {
      document.title = previous
    }
  }, [])

  // Same reason for the fixed header: the hidden page's PageTitle stays mounted, so its title
  // ("Profile"…) sat over the post. A direct visit shows no header title — the post carries its
  // own title row — so the overlay clears it and hands the page's back on close.
  useEffect(() => {
    const { title, subtitle, back, width } = usePageTitleStore.getState()
    usePageTitleStore.getState().clearTitle()
    return () => {
      // Only a return to the page underneath gets its title back; a navigation the overlay made
      // elsewhere is titled by that route's own PageTitle
      if (window.location.pathname !== entry.fromPath) return
      usePageTitleStore.getState().setTitle(title, { subtitle, back, width })
    }
    // Once per open: the entry is fixed for the overlay's lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div className={pageStyles.page}>
        <PostDetails key={entry.path} networkId={entry.networkId} postId={entry.postId} initialPost={entry.post} />
      </div>
    </>
  )
}
