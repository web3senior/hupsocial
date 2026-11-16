'use client'

import { useEffect, useRef } from 'react'
import { XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import BriefForm from './BriefForm'
import styles from './NewBasketDialog.module.scss'

/**
 * The brief as a popup. Mounted to open and unmounted from onExited, so the closing animation
 * plays. While the research runs (about a minute) Esc and the close button are held: closing
 * then would hide a request that is still spending the owner's daily research.
 */
export default function NewBasketDialog({ session, seed, onExited }) {
  const dialogRef = useRef(null)
  const busyRef = useRef(false)

  useEffect(() => {
    dialogRef.current?.open()
  }, [])

  const close = () => {
    if (!busyRef.current) dialogRef.current?.close()
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.dialog}
      appear="zoom"
      aria-labelledby="new-basket-title"
      onCancel={(event) => {
        if (busyRef.current) event.preventDefault()
      }}
      onExited={onExited}
    >
      <header className={styles.dialog__head}>
        <h2 id="new-basket-title" className={styles.dialog__title}>
          New basket
        </h2>
        <button type="button" className={styles.dialog__close} onClick={close} aria-label="Close">
          <XIcon size={18} aria-hidden="true" />
        </button>
      </header>
      <div className={styles.dialog__body}>
        <BriefForm
          session={session}
          seed={seed}
          framed={false}
          onCancel={close}
          onBusyChange={(busy) => {
            busyRef.current = busy
          }}
        />
      </div>
    </NativeDialog>
  )
}
