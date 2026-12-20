'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { AnchorIcon, LockSimpleIcon, SpiralIcon, XIcon } from '@phosphor-icons/react'
import { ISLAND_WAVES } from '@/config/islandWaves'
import IslandSheet from './IslandSheet'
import WaveLandscape from './WaveLandscape'
import styles from './PortalDestinations.module.scss'

export function PortalButton({ onOpen }) {
  return (
    <button type="button" className={styles.portal__open} onClick={onOpen} aria-haspopup="dialog">
      <SpiralIcon size={22} weight="bold" aria-hidden="true" />
      World Portal
    </button>
  )
}

export default function PortalDestinations({ onPier, onExited }) {
  const sheet = useRef(null)
  const title = useId()
  const [selected, setSelected] = useState(ISLAND_WAVES[1])
  useEffect(() => {
    sheet.current?.open()
  }, [])

  const returnToPier = () => {
    sheet.current.close()
    onPier()
  }

  return (
    <IslandSheet ref={sheet} className={styles.portal} aria-labelledby={title} lightDismiss onExited={onExited}>
      <header className={styles.portal__header}>
        <SpiralIcon size={26} weight="bold" aria-hidden="true" />
        <h1 id={title}>World Portal</h1>
        <button type="button" className={styles.portal__close} aria-label="Close" onClick={() => sheet.current.close()}>
          <XIcon size={18} weight="bold" aria-hidden="true" />
        </button>
      </header>
      <div className={styles.portal__preview} aria-live="polite" aria-atomic="true">
        <WaveLandscape id={selected.id} />
        <h2>{selected.name}</h2>
        {selected.id === 'genesis' ? (
          <button type="button" className={styles.portal__travel} onClick={returnToPier}>
            <AnchorIcon size={18} weight="bold" aria-hidden="true" />
            Return to the pier
          </button>
        ) : <p>{selected.description}</p>}
      </div>
      <div role="group" aria-label="Preview destinations" className={styles.portal__waves}>
        {ISLAND_WAVES.map((wave, index) => (
          <button
            type="button"
            className={styles.portal__wave}
            key={wave.id}
            aria-pressed={selected.id === wave.id}
            onClick={() => setSelected(wave)}
          >
            <span className={styles.portal__status}>
              Wave {index + 1} · {wave.id === 'genesis' ? 'Here' : wave.id === 'tropical' ? 'Coming soon' : 'Locked'}
              {wave.id !== 'genesis' && <LockSimpleIcon size={13} weight="fill" aria-hidden="true" />}
            </span>
            <strong><span aria-hidden="true">{wave.icon} </span>{wave.name}</strong>
          </button>
        ))}
      </div>
    </IslandSheet>
  )
}
