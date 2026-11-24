'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

/**
 * A `<Link>` that preloads its route only when the reader shows intent: a hover, keyboard focus,
 * or the finger landing on it. Use it for links that repeat by the dozen (bylines, mentions, chat
 * names), where viewport prefetching would fire a request per row and re-fire on every router
 * cache invalidation.
 *
 * `touchstart` matters most: phones have no hover, and the gap between the finger landing and the
 * click firing is enough to have the route's loading shell in hand before the tap resolves.
 * Next dedupes repeat prefetches of the same href, so calling it on every event is cheap.
 */
export default function IntentLink({ href, onMouseEnter, onFocus, onTouchStart, children, ...props }) {
  const router = useRouter()
  const prefetch = () => {
    if (typeof href === 'string' && href.startsWith('/')) router.prefetch(href)
  }

  return (
    <Link
      href={href}
      prefetch={false}
      onMouseEnter={(event) => {
        prefetch()
        onMouseEnter?.(event)
      }}
      onFocus={(event) => {
        prefetch()
        onFocus?.(event)
      }}
      onTouchStart={(event) => {
        prefetch()
        onTouchStart?.(event)
      }}
      {...props}
    >
      {children}
    </Link>
  )
}
