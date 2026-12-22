'use client'

import Tooltip from './Tooltip'

import { ChartBarIcon } from '@phosphor-icons/react'
import { usePostStats } from '@/hooks/usePostStats'
import Counter from './Counter'

const compactViews = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const fullViews = new Intl.NumberFormat('en')

/**
 * View Metrics Component
 * Read-only counter — views are recorded by the IntersectionObserver in Post.jsx,
 * this only surfaces the live total.
 * @param {Object} props
 * @param {Object} props.post Core content model with network metadata and view metrics.
 */
export const View = ({ post }) => {
  const { stats } = usePostStats(post)
  const viewCount = Number(stats?.total_views ?? post?.total_views) || 0
  const label = `${fullViews.format(viewCount)} ${viewCount === 1 ? 'view' : 'views'}`

  return (
    <Tooltip content={label} placement="bottom" size="compact" hoverOnly>
      <div data-action="view" role="img" aria-label={label}>
        <ChartBarIcon size={20} aria-hidden="true" />
        <Counter value={viewCount}>{compactViews.format(viewCount)}</Counter>
      </div>
    </Tooltip>
  )
}

export default View
