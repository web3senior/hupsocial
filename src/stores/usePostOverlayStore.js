import { create } from 'zustand'
import { seedPost } from '@/db/posts'

/**
 * Opening a post in place, X-style: the feed stays mounted (hidden) and the post renders over
 * its slot in <main>, with the URL moved by history.pushState so no server roundtrip happens.
 * Next 16 syncs usePathname with pushState, which is what PostOverlayHost keys off: the overlay
 * shows while the pathname is this entry's path, so back, forward and any real navigation away
 * open and close it with no extra bookkeeping. A refresh or a shared link still lands on the real
 * route (app/networks/[networkId]/[postId]/page.jsx).
 *
 * The entry is kept after the overlay closes on purpose: forward, or back from a page the
 * overlay navigated to, returns to the same path and must find the post still here.
 */
export const usePostOverlayStore = create((set) => ({
  // { path, fromPath, networkId, postId, post, scrollY } | null
  entry: null,

  open: (item) => {
    const networkId = String(item.network_id)
    const postId = String(item.id)
    const path = `/networks/${networkId}/${postId}`

    // PostDetails paints from the same cached row the route version reads
    seedPost(item)
    set({
      entry: { path, fromPath: window.location.pathname, networkId, postId, post: item, scrollY: window.scrollY },
    })
    window.history.pushState(null, '', path)
  },
}))

/** Whether a PostOverlayHost is mounted to show it; set by the host itself. */
let hostMounted = false
export const setPostOverlayHostMounted = (value) => {
  hostMounted = value
}

/**
 * Whether a post is showing in place right now, with the page it opened from hidden under it.
 * That page stays mounted, so anything it binds to the document (touch gestures, the window's
 * scroll) must check this before acting: the reader is on the post, not on it.
 */
export const isPostOverlayOpen = () =>
  typeof window !== 'undefined' && usePostOverlayStore.getState().entry?.path === window.location.pathname

/**
 * Opens a post in place when the shell can show it, else falls back to a real navigation.
 * @param {Object} item Post row with id and network_id.
 * @param {{ push: Function }} router Next's router, for the fallback.
 */
export function openPost(item, router) {
  // One overlay at a time: replacing an open entry would leave back on the old post's path with
  // nothing to show but the hidden page, so a post opened from inside the overlay navigates
  if (hostMounted && !isPostOverlayOpen() && typeof window !== 'undefined') {
    usePostOverlayStore.getState().open(item)
    return
  }
  seedPost(item)
  router.push(`/networks/${item.network_id}/${item.id}`)
}
