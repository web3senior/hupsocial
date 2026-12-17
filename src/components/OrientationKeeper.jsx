'use client'

import { useEffect } from 'react'
import { applyOrientation, useOrientationPreference } from '@/lib/orientation'

/**
 * Holds the reader's screen orientation choice (Settings → Orientation) for the whole app. It
 * applies the choice on launch and whenever it changes, and again when the app comes back to the
 * foreground or leaves fullscreen, because browsers drop a lock in both cases. While something is
 * fullscreen (the Island's "Play in landscape") that screen owns the lock, so this stays out of it.
 * Renders nothing.
 */
export default function OrientationKeeper() {
  const choice = useOrientationPreference()

  useEffect(() => {
    if (!document.fullscreenElement) applyOrientation(choice)

    const reapply = () => {
      if (document.visibilityState === 'visible' && !document.fullscreenElement) applyOrientation(choice)
    }

    document.addEventListener('visibilitychange', reapply)
    document.addEventListener('fullscreenchange', reapply)
    return () => {
      document.removeEventListener('visibilitychange', reapply)
      document.removeEventListener('fullscreenchange', reapply)
    }
  }, [choice])

  return null
}
