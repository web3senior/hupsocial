'use client'

/**
 * @file GlobeOddsDialog.jsx
 * @description The rarity odds, published: how often each tier rolls, and the rules that make a
 * roll fair. Every roll costs one mint fee, so buyers should know the odds before they pay.
 * Mount = open / unmount = close.
 */

import { useEffect, useRef } from 'react'
import { TIER_ODDS, TIERS } from '@/lib/globeSeed'
import DialogHeader from '@/components/ui/DialogHeader'
import NativeDialog from '@/components/ui/NativeDialog'
import GlobeTier from '@/components/globe/GlobeTier'
import styles from './GlobeDialog.module.scss'

const share = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })
const count = new Intl.NumberFormat('en')

export default function GlobeOddsDialog({ onClose }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    dialogRef.current?.open()
  }, [])

  // Rarest last, the way people read a drop table
  const tiers = [...TIERS].reverse()

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.dialog}
      aria-label="Rarity odds"
      lightDismiss
      onClose={(event) => {
        event.stopPropagation()
        onClose?.()
      }}
    >
      <DialogHeader title="Rarity odds" onCancel={() => dialogRef.current?.close()} compact />

      <div className={styles.dialog__body}>
        <p className={styles.dialog__lead}>How often each tier rolls, measured over 500,000 random globes.</p>

        <ul className={styles.dialog__odds}>
          {tiers.map(({ name }) => (
            <li key={name} className={styles.dialog__odd}>
              <GlobeTier tier={name} />
              <span className={styles.dialog__bar} aria-hidden="true">
                <span className={styles.dialog__fill} style={{ width: `${TIER_ODDS[name]}%` }} />
              </span>
              <span className={styles.dialog__share}>
                {share.format(TIER_ODDS[name])}% · 1 in {count.format(Math.round(100 / TIER_ODDS[name]))}
              </span>
            </li>
          ))}
        </ul>

        <ul className={styles.dialog__rules}>
          <li>Your globe is rolled from the hash of the block after you mint, so nobody, Hup included, knows what you&apos;ll get.</li>
          <li>Once revealed, a globe is final: its look and rarity stay with it when it&apos;s sold or given away.</li>
          <li>Decor never changes a globe&apos;s tier or traits. It&apos;s just for looks.</li>
        </ul>
      </div>
    </NativeDialog>
  )
}
