'use client'

import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { createClashView, VIEW_H, VIEW_W } from '@/lib/clash/render'
import styles from './ClashCanvas.module.scss'

/**
 * The fight on a canvas. `source.frame(now, view)` supplies what to draw each screen frame (a tape
 * player or a live game); `onView` hands the renderer to the parent for banners and the HUD.
 * The canvas keeps a 16:9 shape and redraws at the screen's own rate.
 */
export default function ClashCanvas({ looks, source, onView, audio = null, paused = false, className, label = 'Hup Clash fight' }) {
  const canvasRef = useRef(null)
  const frameRef = useRef(null)
  const pauseRef = useRef(null)
  const sourceRef = useRef(source)
  const onViewRef = useRef(onView)

  useEffect(() => {
    sourceRef.current = source
  }, [source])
  useEffect(() => {
    onViewRef.current = onView
  }, [onView])

  useEffect(() => {
    const canvas = canvasRef.current
    const frame = frameRef.current
    if (!canvas || !frame || !looks) return undefined
    const view = createClashView(canvas, looks, { audio })
    onViewRef.current?.(view)

    let previous = null
    let lastFrame = 0
    let raf = 0
    let pausedAt = null
    let pauseDuration = 0
    const fit = () => {
      const width = frame.clientWidth
      view.resize(width, (width * VIEW_H) / VIEW_W, Math.min(window.devicePixelRatio || 1, 2))
      if (previous) view.render(previous.a, previous.b, previous.alpha, lastFrame)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(frame)

    const loop = (timestamp) => {
      const now = timestamp - pauseDuration
      lastFrame = now
      const next = sourceRef.current?.frame(now, view)
      if (next?.a) previous = next
      if (previous) view.render(previous.a, previous.b, previous.alpha, now)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    pauseRef.current = (freeze) => {
      if (freeze && pausedAt === null) {
        pausedAt = performance.now()
        cancelAnimationFrame(raf)
      } else if (!freeze && pausedAt !== null) {
        pauseDuration += performance.now() - pausedAt
        pausedAt = null
        raf = requestAnimationFrame(loop)
      }
    }
    return () => {
      pauseRef.current = null
      cancelAnimationFrame(raf)
      observer.disconnect()
      onViewRef.current?.(null)
    }
  }, [looks, audio])

  useEffect(() => {
    pauseRef.current?.(paused)
  }, [paused, looks, audio])

  return (
    <div ref={frameRef} className={clsx(styles.canvas, className)}>
      <canvas ref={canvasRef} className={styles.canvas__surface} role="img" aria-label={label} />
    </div>
  )
}
