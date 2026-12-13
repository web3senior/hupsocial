'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { isPostOverlayOpen } from '@/stores/usePostOverlayStore'

// How far the finger has to drag (after resistance) before letting go refreshes
export const PULL_THRESHOLD = 72
// Where the indicator rests while the refresh runs
const REFRESH_REST = 64
const MAX_PULL = 120
// The finger travels twice as far as the content, so the pull feels like stretching, not scrolling
const RESISTANCE = 0.5
// A fast refresh still shows the loader long enough to read as "it did something"
const MIN_REFRESH_MS = 700

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Pull down at the top of the page to refresh, the way native apps do. Touch only: a mouse never
 * fires touch events, so desktop keeps its ordinary scrolling. The gesture only engages when the
 * page sits at the very top and the drag is downward and mostly vertical; a horizontal swipe, a
 * drag that starts mid-page or one under an open modal passes straight through.
 *
 * @param {Object} options
 * @param {() => Promise<unknown>} options.onRefresh Runs on release past the threshold.
 * @param {boolean} [options.enabled]
 * @returns {{ pull: number, progress: number, isDragging: boolean, isRefreshing: boolean }}
 *   `pull` is the indicator's offset in px, `progress` the share of the threshold reached (0–1).
 */
export function usePullToRefresh({ onRefresh, enabled = true }) {
  const [pull, setPull] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)

  // Read from the listeners, which are bound once per `enabled` flip rather than per render
  const onRefreshRef = useRef(onRefresh)
  const refreshingRef = useRef(false)
  useEffect(() => {
    onRefreshRef.current = onRefresh
  }, [onRefresh])

  const runRefresh = useCallback(async () => {
    refreshingRef.current = true
    setIsRefreshing(true)
    setPull(REFRESH_REST)

    try {
      await Promise.all([onRefreshRef.current?.(), wait(MIN_REFRESH_MS)])
    } catch (err) {
      console.error('Pull to refresh failed:', err)
    } finally {
      refreshingRef.current = false
      setIsRefreshing(false)
      setPull(0)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return

    let startX = 0
    let startY = 0
    let distance = 0
    let tracking = false
    let frame = 0

    const paint = (value) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setPull(value))
    }

    const reset = () => {
      tracking = false
      distance = 0
      setIsDragging(false)
    }

    const handleStart = (event) => {
      if (refreshingRef.current || event.touches.length !== 1 || window.scrollY > 0) return
      // A modal owns the gesture: dragging inside a sheet must not refresh the page behind it
      if (document.querySelector('dialog[open]')) return
      // A post opened in place sits over this page, which stays mounted with these listeners
      // bound. Pulling the top of that post refetched page 1 of the hidden feed and scrolled it
      // to the top, so back from the post landed on a reloaded feed instead of the reader's place
      if (isPostOverlayOpen()) return

      startX = event.touches[0].clientX
      startY = event.touches[0].clientY
      distance = 0
      tracking = true
    }

    const handleMove = (event) => {
      if (!tracking) return

      const dx = event.touches[0].clientX - startX
      const dy = event.touches[0].clientY - startY

      // Before the pull has begun, a sideways or upward drag is somebody else's gesture
      if (distance === 0 && (dy <= 0 || Math.abs(dx) > dy || window.scrollY > 0)) {
        tracking = false
        return
      }

      // Holding the page still is what stops the browser's own pull-to-reload and the iOS bounce
      if (event.cancelable) event.preventDefault()

      distance = Math.min(MAX_PULL, Math.max(0, dy) * RESISTANCE)
      setIsDragging(true)
      paint(distance)
    }

    const handleEnd = () => {
      if (!tracking) return
      const released = distance
      reset()
      cancelAnimationFrame(frame)

      if (released >= PULL_THRESHOLD) runRefresh()
      else setPull(0)
    }

    const handleCancel = () => {
      if (!tracking) return
      reset()
      cancelAnimationFrame(frame)
      setPull(0)
    }

    document.addEventListener('touchstart', handleStart, { passive: true })
    // Not passive: the move handler has to be able to cancel the native scroll
    document.addEventListener('touchmove', handleMove, { passive: false })
    document.addEventListener('touchend', handleEnd)
    document.addEventListener('touchcancel', handleCancel)

    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('touchstart', handleStart)
      document.removeEventListener('touchmove', handleMove)
      document.removeEventListener('touchend', handleEnd)
      document.removeEventListener('touchcancel', handleCancel)
    }
  }, [enabled, runRefresh])

  return {
    pull,
    progress: Math.min(1, pull / PULL_THRESHOLD),
    isDragging,
    isRefreshing,
  }
}
