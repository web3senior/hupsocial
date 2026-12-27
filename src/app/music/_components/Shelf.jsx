'use client'

import { useId, useRef } from 'react'
import clsx from 'clsx'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import useRailScroll from '@/hooks/useRailScroll'
import styles from './Shelf.module.scss'

/**
 * A row of covers that goes on past the edge: swiped with a finger, moved with two arrows by a mouse.
 * @param {Object} props
 * @param {string} props.title
 * @param {string} [props.tag] What has to be known about the row, beside its title.
 * @param {React.ReactNode} [props.action] At the other end of that line.
 * @param {boolean} [props.small] Smaller things in it, such as artists.
 * @param {boolean} [props.wide] Cards, which share the whole width while they are few.
 * @param {React.ReactElement[]} props.children One for each thing, with a key.
 */
export default function Shelf({ title, tag, action, small = false, wide = false, children }) {
  const id = useId()
  const rail = useRef(null)
  const { canScrollLeft, canScrollRight, scrollByPage } = useRailScroll(rail, [children.length])

  return (
    <section className={styles.shelf} aria-labelledby={id}>
      <div className={styles.shelf__head}>
        <h2 id={id}>
          {title}
          {tag && <span className={styles.shelf__tag}>{tag}</span>}
        </h2>
        {action}
        {(canScrollLeft || canScrollRight) && (
          <div className={styles.shelf__arrows}>
            <button type="button" aria-label={`${title}: back`} disabled={!canScrollLeft} onClick={() => scrollByPage(-1)}>
              <CaretLeftIcon size={14} weight="bold" aria-hidden="true" />
            </button>
            <button type="button" aria-label={`${title}: more`} disabled={!canScrollRight} onClick={() => scrollByPage(1)}>
              <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <ul ref={rail} className={clsx(styles.shelf__rail, small && styles['shelf__rail--small'], wide && styles['shelf__rail--wide'])}>
        {children.map((child) => (
          <li key={child.key}>{child}</li>
        ))}
      </ul>
    </section>
  )
}
