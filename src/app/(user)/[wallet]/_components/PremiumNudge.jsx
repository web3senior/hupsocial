'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { usePremium } from '@/hooks/usePremium'
import { profilePath } from '@/lib/username'
import { shortAddress } from '@/lib/address'
import blueCheckMark from '@/../public/icons/blue-checkmark.svg'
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

/**
 * Premium Nudge
 * The card a signed-in visitor sees on their own profile while they do not hold Premium:
 * "you aren't Premium yet — get it like @someone". Shown only on the self view, only once the
 * standing has loaded, and hidden for two weeks after it is closed. It never appears while a
 * subscriber is browsing, and never on someone else's profile.
 *
 * @param {string} props.address The viewer's wallet, which is also this profile's.
 * @param {object} props.profile This profile's payload, for the handle in the greeting.
 */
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

  const handle = profile?.username ? `@${profile.username}` : profile?.name || shortAddress(address)
  const spotlightHandle = spotlight?.username ? `@${spotlight.username}` : spotlight?.name || null

  return (
    <section className={styles.nudge} aria-labelledby="premium-nudge-title">
      <img
        className={styles.nudge__banner}
        src="/premium.webp"
        alt=""
        width={1344}
        height={756}
        loading="lazy"
        decoding="async"
        aria-hidden="true"
      />

      <div className={styles.nudge__content}>
        <h2 id="premium-nudge-title" className={styles.nudge__title}>
          {`${handle}, get your blue checkmark`}
          <img className={styles.nudge__mark} src={blueCheckMark.src || blueCheckMark} alt="" width={20} height={20} aria-hidden="true" />
        </h2>

        <p className={styles.nudge__body}>
          {'Stand out with the mark beside your name, your own profile colour, longer video and going live'}
          {spotlightHandle ? (
            <>
              {' — like '}
              <Link href={profilePath(spotlight.address, spotlight.username)} className={styles.nudge__spotlight}>
                {spotlightHandle}
              </Link>
              {'.'}
            </>
          ) : (
            '.'
          )}
        </p>

        <div className={styles.nudge__actions}>
          <Link href="/premium" className={styles.nudge__cta}>
            Get Premium
          </Link>
          <button type="button" className={styles.nudge__dismiss} onClick={dismiss}>
            Not now
          </button>
        </div>
      </div>
    </section>
  )
}
