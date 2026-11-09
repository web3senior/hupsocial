'use client'

import { useCallback, useRef, useState } from 'react'

/**
 * Tracks which way a horizontal rail can still scroll, so a pair of arrow buttons can disable
 * at either end and hide entirely when everything already fits. A scrollbar is easy to miss on
 * a trackpad and absent on touch, so without the arrows a rail of twenty cards reads as a rail
 * of five.
 *
 * The rail attaches through the callback ref returned here rather than a ref object: the list
 * it measures mounts after its own loading and empty states and refills on every poll, so the
 * listeners follow the element and a child added or removed re-measures.
 * @returns {{railRef: Function, canScrollLeft: boolean, canScrollRight: boolean, scrollByPage: Function}}
 */
export default function useRailScroll() {
  const elementRef = useRef(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const measure = useCallback(() => {
    const rail = elementRef.current
    // A pixel of slack: subpixel layout can leave scrollWidth a fraction over clientWidth on a
    // rail that does not actually move
    setCanScrollLeft(Boolean(rail) && rail.scrollLeft > 1)
    setCanScrollRight(Boolean(rail) && rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 1)
  }, [])

  const railRef = useCallback(
    (node) => {
      elementRef.current = node
      measure()
      if (!node) return undefined

      node.addEventListener('scroll', measure, { passive: true })
      // The rail resizes with the viewport, and its content with every poll
      const resize = new ResizeObserver(measure)
      resize.observe(node)
      const children = new MutationObserver(measure)
      children.observe(node, { childList: true })

      return () => {
        node.removeEventListener('scroll', measure)
        resize.disconnect()
        children.disconnect()
        elementRef.current = null
        measure()
      }
    },
    [measure],
  )

  // One viewport's worth minus a sliver, so the last card seen stays on screen as the first of
  // the next set and the eye keeps its place
  const scrollByPage = useCallback((direction) => {
    const rail = elementRef.current
    if (!rail) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    rail.scrollBy({ left: direction * rail.clientWidth * 0.85, behavior: reduceMotion ? 'instant' : 'smooth' })
  }, [])

  return { railRef, canScrollLeft, canScrollRight, scrollByPage }
}
