'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Rise } from 'cube-motion/react'
import { isStaleBuildError } from '@/lib/staleBuild'
import styles from './AppUpdate.module.scss'

// A tab coming back to the foreground asks at most this often
const CHECK_INTERVAL_MS = 5 * 60_000

/**
 * "New version" pill for tabs and installed PWAs left open across a deploy.
 *
 * Next's skew protection (deploymentId) only acts on the next navigation, and an installed PWA
 * resumed from the background may not make one for a long time. So when the app becomes visible
 * or regains focus, it compares its own build with /api/version and offers a reload. The reload
 * is offered, not forced: the user may be halfway through a post.
 *
 * A stale-build error outside rendering (a chunk loaded from an event handler, a Server Action
 * call) also shows the pill, for the same reason. Errors during render go to error.jsx instead,
 * which reloads on its own because that page is already broken.
 *
 * `buildId` is the deployment id this page was built with; without one (local dev) only the
 * error path is active.
 */
export default function AppUpdate({ buildId }) {
  const [isReady, setIsReady] = useState(false)
  const [isDismissed, setIsDismissed] = useState(false)
  const lastCheckRef = useRef(Date.now())

  const checkForUpdate = useCallback(async () => {
    if (!buildId || document.visibilityState !== 'visible') return
    if (Date.now() - lastCheckRef.current < CHECK_INTERVAL_MS) return
    lastCheckRef.current = Date.now()

    try {
      const response = await fetch('/api/version', { cache: 'no-store' })
      if (!response.ok) return
      const { deploymentId } = await response.json()
      if (deploymentId && deploymentId !== buildId) setIsReady(true)
    } catch {
      // Offline or the server is mid-restart: ask again on the next return to the app
    }
  }, [buildId])

  // Once a newer build is known there is nothing left to ask the server
  useEffect(() => {
    if (isReady) return

    document.addEventListener('visibilitychange', checkForUpdate)
    window.addEventListener('focus', checkForUpdate)
    return () => {
      document.removeEventListener('visibilitychange', checkForUpdate)
      window.removeEventListener('focus', checkForUpdate)
    }
  }, [checkForUpdate, isReady])

  // Stays on after the pill shows, so a stale-build error can bring back one dismissed earlier
  useEffect(() => {
    const handleStaleBuild = (error) => {
      if (!isStaleBuildError(error)) return
      setIsReady(true)
      setIsDismissed(false)
    }
    const handleRejection = (event) => handleStaleBuild(event.reason)
    const handleError = (event) => handleStaleBuild(event.error)

    window.addEventListener('unhandledrejection', handleRejection)
    window.addEventListener('error', handleError)
    return () => {
      window.removeEventListener('unhandledrejection', handleRejection)
      window.removeEventListener('error', handleError)
    }
  }, [])

  return (
    <Rise show={isReady && !isDismissed} className={styles['app-update']} role="status" aria-live="polite">
      <span className={styles['app-update__text']}>A new version of Hup is ready</span>
      <button type="button" className={styles['app-update__reload']} onClick={() => window.location.reload()}>
        Reload
      </button>
      <button
        type="button"
        className={styles['app-update__dismiss']}
        onClick={() => setIsDismissed(true)}
        aria-label="Not now"
      >
        ×
      </button>
    </Rise>
  )
}
