'use client'

import clsx from 'clsx'
import { useParams } from 'next/navigation'
import useSWR from 'swr'
import PageTitle from '@/components/PageTitle'
import PostSkeletonGrid from '@/components/ui/PostSkeleton'
import { isWalletAddress, shortAddress } from '@/lib/address'
import { lookupHandle } from '@/lib/handleDirectory'
import { readHandleSegment } from '@/lib/username'
import UserProfile from './_components/UserProfile'
import styles from './loading.module.scss'

const TAB_COUNT = 3

/**
 * The wallet a profile URL points at, when the browser can tell without asking the server: the
 * segment is an address, or a handle this session has already seen resolved.
 * @param {string} segment The raw `[wallet]` route parameter.
 * @returns {string|null}
 */
function resolveLocally(segment) {
  let raw = String(segment ?? '')
  try {
    raw = decodeURIComponent(raw)
  } catch {
    // A malformed escape is not an address or a handle; let the server answer it
    return null
  }
  if (isWalletAddress(raw)) return raw
  return lookupHandle(readHandleSegment(raw)?.key)
}

/**
 * Route-level fallback for the profile page, shown for the length of the server roundtrip.
 *
 * X-style: when the browser already knows whose page this is, it renders the real profile here
 * rather than a stand-in. UserProfile is a client component that reads its own data, and the
 * profile, its feeds and the tab the reader left it on all come from session caches, so the page
 * is complete on the first frame and the server render that replaces it changes nothing visible.
 * Only an unseen handle — which genuinely needs the server to say who holds it — falls back to the
 * skeleton.
 */
export default function Loading() {
  const params = useParams()
  const address = resolveLocally(params?.wallet)
  // Read-only peek at the cache useProfile fills; no fetch of its own (UserProfile makes that one)
  const { data: profile } = useSWR(address ? `profile-${address}` : null, null, { revalidateOnMount: false })

  if (!address) return <ProfileSkeleton />

  return (
    <>
      <PageTitle name={profile?.username || shortAddress(address)} changeDocumentTitle={false} backHref="/" backLabel="Home" />
      <UserProfile address={address} provisional />
    </>
  )
}

/**
 * The stand-in for a profile nobody has resolved yet. Shaped like the page it stands in for: the
 * identity block, the tab strip, then the same post skeleton the home feed uses, long enough to
 * fill a tall screen.
 */
function ProfileSkeleton() {
  return (
    <div className={styles.loading} aria-busy="true">
      <div className={clsx('__container', styles.loading__container)} data-width="small" aria-hidden="true">
        <div className={styles.loading__profile}>
          <div className={styles.loading__identity}>
            <div className={styles.loading__lines}>
              <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--name'])} />
              <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--handle'])} />
              <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--wallet'])} />
            </div>
            <span className={clsx('shimmer', styles.loading__avatar)} />
          </div>

          <div className={styles.loading__lines}>
            <span className={clsx('shimmer', styles.loading__bar)} />
            <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--short'])} />
          </div>

          <div className={styles.loading__stats}>
            <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--stat'])} />
            <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--stat'])} />
          </div>

          <div className={styles.loading__actions}>
            <span className={clsx('shimmer', styles.loading__button)} />
            <span className={clsx('shimmer', styles.loading__button)} />
          </div>
        </div>

        <div className={styles.loading__tabs}>
          {Array.from({ length: TAB_COUNT }).map((_, index) => (
            <span key={index} className={clsx('shimmer', styles.loading__bar, styles['loading__bar--tab'])} />
          ))}
        </div>

        <PostSkeletonGrid />
      </div>
    </div>
  )
}
