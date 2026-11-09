'use client'

import clsx from 'clsx'
import { ArrowLeftIcon, ArrowRightIcon } from '@phosphor-icons/react'
import styles from './Pagination.module.scss'

const GAP = 'gap'

/**
 * The page numbers to show: every page when there are few, otherwise the first, the last and a
 * window around the current one, with a gap marker where pages are skipped.
 */
export function pageItems(page, pages, window = 1) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const items = [1]
  const from = Math.max(2, page - window)
  const to = Math.min(pages - 1, page + window)
  if (from > 2) items.push(GAP)
  for (let n = from; n <= to; n++) items.push(n)
  if (to < pages - 1) items.push(GAP)
  items.push(pages)
  return items
}

/**
 * Pagination
 * Previous and next arrows around the page numbers. Renders nothing for a single page.
 * @param {Object} props
 * @param {number} props.page The current page, from 1.
 * @param {number} props.pages How many pages there are.
 * @param {(page: number) => void} props.onChange
 * @param {string} [props.label='Pages']
 * @param {string} [props.className]
 */
export default function Pagination({ page, pages, onChange, label = 'Pages', className }) {
  if (pages <= 1) return null
  const go = (next) => onChange(Math.min(Math.max(next, 1), pages))

  return (
    <nav className={clsx(styles.pagination, className)} aria-label={label}>
      <button
        type="button"
        className={styles.pagination__arrow}
        onClick={() => go(page - 1)}
        disabled={page <= 1}
        aria-label="Previous page"
      >
        <ArrowLeftIcon size={16} weight="bold" aria-hidden="true" />
      </button>
      <ol className={styles.pagination__pages}>
        {pageItems(page, pages).map((item, i) =>
          item === GAP ? (
            <li key={`gap-${i}`} className={styles.pagination__gap} aria-hidden="true">
              …
            </li>
          ) : (
            <li key={item}>
              <button
                type="button"
                className={clsx(styles.pagination__page, item === page && styles['pagination__page--active'])}
                onClick={() => go(item)}
                aria-current={item === page ? 'page' : undefined}
                aria-label={`Page ${item}`}
              >
                {item}
              </button>
            </li>
          )
        )}
      </ol>
      <button
        type="button"
        className={styles.pagination__arrow}
        onClick={() => go(page + 1)}
        disabled={page >= pages}
        aria-label="Next page"
      >
        <ArrowRightIcon size={16} weight="bold" aria-hidden="true" />
      </button>
    </nav>
  )
}
