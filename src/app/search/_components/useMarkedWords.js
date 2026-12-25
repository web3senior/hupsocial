'use client'

import { useEffect } from 'react'
import { markPattern } from '@/lib/searchText'
import styles from '../page.module.scss'

// CSS Modules rename a ::highlight() the way they rename a class, so its name comes from there too
const HIGHLIGHT = styles['search-match'] ?? 'search-match'

// Where a result's own words are: names in the rows, and a card's body, never its hidden menus
const TEXT_ROOTS = '[data-marks="on"], [data-post-key] main'
// Controls and their labels inside those, and what no search looks at
const NOT_TEXT = 'button, time, dialog, [popover], [aria-hidden="true"], [data-marks="off"]'

const skipControls = (node) => {
  if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
  return node.matches(NOT_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
}

const findMarks = (container, pattern) => {
  const highlight = new Highlight()
  for (const root of container.querySelectorAll(TEXT_ROOTS)) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, skipControls)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const match of node.data.matchAll(pattern)) {
        const range = new Range()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        highlight.add(range)
      }
    }
  }
  return highlight
}

/**
 * Marks a search's words wherever they show inside a container, through the CSS Custom Highlight
 * API: it paints over the text and leaves every card's markup alone. A browser without it shows
 * the same results, unmarked.
 * @param {import('react').RefObject<HTMLElement>} containerRef
 * @param {string} query
 */
export default function useMarkedWords(containerRef, query) {
  useEffect(() => {
    const container = containerRef.current
    const pattern = markPattern(query)
    if (!container || !pattern || !CSS.highlights) return

    let frame = 0
    const paint = () => {
      frame = 0
      CSS.highlights.set(HIGHLIGHT, findMarks(container, pattern))
    }
    paint()

    // Cards arrive with every page, and their names, link previews and translations after that
    const observer = new MutationObserver(() => {
      frame ||= requestAnimationFrame(paint)
    })
    observer.observe(container, { childList: true, characterData: true, subtree: true })

    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      CSS.highlights.delete(HIGHLIGHT)
    }
  }, [containerRef, query])
}
