'use client'

import { useEffect, useRef } from 'react'
import { rise } from 'cube-motion'
import Tooltip from './Tooltip'
import { useConnection } from 'wagmi'
import { useClientMounted } from '@/hooks/useClientMount'
import { usePostStats } from '@/hooks/usePostStats'
import { toast } from '@/components/NextToast'
import { HandCoinsIcon, CoinsIcon } from '@phosphor-icons/react'
import { openConnect } from '@/lib/connectDialog'
import Counter from './Counter'
import styles from './Tip.module.scss'

const compactUsd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
const plainUsd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Earned dollars for the badge: always two decimals, compact past 1k. */
const formatEarned = (usd) => usd < 0.01 ? '<$0.01' : (usd >= 1000 ? compactUsd : plainUsd).format(usd)

// Animate a single wave of digits on arrival or a changed rounded amount. Keeping the
// actual text in place reserves its final width, even before it scrolls into view.
function animateAmount(element) {
  if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  rise(element, { targets: 'children', stagger: 48 })
}

function EarnedAmount({ label }) {
  const amountRef = useRef(null)
  useEffect(() => {
    const element = amountRef.current
    if (!element || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      animateAmount(element)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [label])

  return (
    <span
      className={styles.tipEarned}
      data-counter
      aria-hidden="true"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') animateAmount(amountRef.current)
      }}
    >
      <CoinsIcon size={16} weight="fill" />
      <span ref={amountRef} className={styles.tipEarned__amount}>
        {Array.from(label, (digit, index) => <span key={index}>{digit}</span>)}
      </span>
    </span>
  )
}

const compactCount = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/**
 * Tip Interaction Component
 * The badge shows what the post earned (tips_usd, summed per token by the API from the
 * cidex-indexed tips table and priced at read time). Prices are best effort — on a chain
 * with no market price the badge falls back to the tip count, which is what it always was.
 * The TipModal mutates the same stats key after a confirmed tip.
 * @param {Object} props
 * @param {Object} props.post Core content model with network metadata.
 * @param {Function} props.onTip Opens the tip modal for this post.
 */
export const Tip = ({ post, onTip }) => {
  const isMounted = useClientMounted()
  const { isConnected } = useConnection()
  const { stats } = usePostStats(post)

  const tipCount = Number(stats?.total_tips) || 0
  const earnedUsd = Number(stats?.tips_usd) || 0
  const hasEarned = earnedUsd > 0
  // A server-rendered post row carries the count but has not been priced yet (the page skips
  // the price lookup; the client's refresh brings it). Hold the counter until then rather than
  // paint a count that turns into money a beat later — every other row arrives priced.
  const unpriced = tipCount > 0 && stats?.tips_usd === undefined

  const handleTip = (e) => {
    e.stopPropagation()

    if (!isConnected) {
      if (!openConnect()) toast(`Please connect wallet`, `error`)
      return
    }

    onTip?.(post)
  }

  if (!isMounted) return null

  const title = hasEarned ? `Earned ${formatEarned(earnedUsd)} from ${tipCount} ${tipCount === 1 ? 'tip' : 'tips'}` : 'Tip creator'

  return (
    <Tooltip content={title} placement="bottom" size="compact" hoverOnly>
      <button
        type="button"
        data-action="tip"
        data-earned={hasEarned || undefined}
        aria-label={hasEarned ? `Tip the author. ${title}` : 'Tip the author'}
        onClick={handleTip}
      >
        {hasEarned ? (
          <EarnedAmount label={formatEarned(earnedUsd)} />
        ) : (
          <>
            <HandCoinsIcon size={20} aria-hidden="true" />
            {tipCount > 0 && !unpriced && <Counter value={tipCount}>{compactCount.format(tipCount)}</Counter>}
          </>
        )}
      </button>
    </Tooltip>
  )
}

export default Tip
