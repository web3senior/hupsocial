'use client'

import { useRef } from 'react'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import { PFPS } from '@/config/pfps'
import useRailScroll from '@/hooks/useRailScroll'
import { pfpSrc } from '@/lib/pfp'
import Part from './Part'
import styles from './PfpPicker.module.scss'

/**
 * The ready-made profile pictures, for who has no photo at hand or would rather not show one.
 * @param {Object} props
 * @param {string | null} props.picked The id of the one that waits to be saved.
 * @param {(id: string) => void} props.onPick
 */
export default function PfpPicker({ picked, onPick }) {
  const railRef = useRef(null)
  const { canScrollLeft, canScrollRight, scrollByPage } = useRailScroll(railRef)

  return (
    <Part
      title="Ready-made pictures"
      action={
        (canScrollLeft || canScrollRight) && (
          <div className={styles.pfps__arrows}>
            <button type="button" className={styles.pfps__arrow} aria-label="Previous pictures" disabled={!canScrollLeft} onClick={() => scrollByPage(-1)}>
              <CaretLeftIcon size={14} weight="bold" aria-hidden="true" />
            </button>
            <button type="button" className={styles.pfps__arrow} aria-label="More pictures" disabled={!canScrollRight} onClick={() => scrollByPage(1)}>
              <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
            </button>
          </div>
        )
      }
    >
      <ul ref={railRef} className={styles.pfps}>
        {PFPS.map(({ id, name }) => (
          <li key={id}>
            <button type="button" className={styles.pfps__one} aria-label={name} aria-pressed={picked === id} title={name} onClick={() => onPick(id)}>
              <img src={pfpSrc(id)} alt="" width={52} height={52} loading="lazy" decoding="async" draggable={false} />
            </button>
          </li>
        ))}
      </ul>
    </Part>
  )
}
