'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { usePremium } from '@/hooks/usePremium'
import { profilePath } from '@/lib/username'
import PremiumPreview from '@/components/ui/PremiumPreview'
import styles from './PremiumNudge.module.scss'

const DISMISSED_KEY_PREFIX = 'hup:premium-nudge:'
// Dismissed cards come back after two weeks, not never — a closed nudge is "not now".
const DISMISSED_FOR_MS = 14 * 24 * 60 * 60 * 1000

const dismissedKey = (address) => `${DISMISSED_KEY_PREFIX}${String(address).toLowerCase()}`

const readDismissed = (address) => {
  try {
    const raw = window.localStorage.getItem(dismissedKey(address))
    return raw ? Date.now() - Number(raw) < DISMISSED_FOR_MS : false
  } catch {
    return false
  }
}

// Only mounted on the viewer’s own profile. Dismissal is per wallet.
export default function PremiumNudge({ address, profile }) {
  const { isPremium, isLoading, live, spotlight } = usePremium()
  // Read once on mount: the parent only renders this after the wallet reconnects, which is
  // client-side, so localStorage is there — and it keys on the address, so a switch remounts.
  const [dismissed, setDismissed] = useState(() => (address ? readDismissed(address) : true))

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(dismissedKey(address), String(Date.now()))
    } catch {
      /* Private mode — the card closes for this page view and that is enough. */
    }
    setDismissed(true)
  }, [address])

  if (!address || !live || isLoading || isPremium || dismissed) return null

  const spotlightHandle = spotlight?.username ? `@${spotlight.username}` : spotlight?.name

  return (
    <section className={styles.nudge}>
      <h2 className={styles.nudge__title}>Try your Premium look</h2>
      <p className={styles.nudge__body}>
        Preview the blue checkmark and pick an accent colour.
        {spotlightHandle && spotlight?.address && (
          <>
            {' See how '}
            <Link href={profilePath(spotlight.address, spotlight.username)} className={styles.nudge__spotlight}>
              {spotlightHandle}
            </Link>
            {' uses Premium.'}
          </>
        )}
      </p>
      <PremiumPreview profile={profile} />
      <div className={styles.nudge__actions}>
        <Link href="/premium" className={styles.nudge__cta}>Explore Premium</Link>
        <button type="button" className={styles.nudge__dismiss} onClick={dismiss}>Not now</button>
      </div>
    </section>
  )
}
