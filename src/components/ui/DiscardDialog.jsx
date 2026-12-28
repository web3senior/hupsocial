'use client'

import { forwardRef, useImperativeHandle, useRef } from 'react'
import clsx from 'clsx'
import NativeDialog from './NativeDialog'
import styles from './DiscardDialog.module.scss'

const stop = (event) => event.stopPropagation()

/**
 * Asks before something that was typed is thrown away. Open it with `ref.open()` wherever the window
 * around it would have closed. Going on with the edit comes first, so it is what Enter does.
 * @param {Object} props
 * @param {string} [props.title]
 * @param {React.ReactNode} props.children What would be lost.
 * @param {() => void} props.onDiscard
 */
const DiscardDialog = forwardRef(function DiscardDialog({ title = 'Discard changes?', children, onDiscard }, ref) {
  const dialogRef = useRef(null)
  const close = () => dialogRef.current?.close()

  useImperativeHandle(ref, () => ({ open: () => dialogRef.current?.open(), close }), [])

  const discard = () => {
    close()
    onDiscard()
  }

  return (
    <NativeDialog ref={dialogRef} className={styles.discard} aria-label={title} appear="zoom" lightDismiss onClick={stop} onClose={stop} onCancel={stop} onTouchStart={stop}>
      <div className={styles.discard__words}>
        <h3 className={styles.discard__title}>{title}</h3>
        <p className={styles.discard__text}>{children}</p>
      </div>
      <div className={styles.discard__choices}>
        <button type="button" className={styles.discard__choice} onClick={close}>
          Keep editing
        </button>
        <button type="button" className={clsx(styles.discard__choice, styles['discard__choice--danger'])} onClick={discard}>
          Discard
        </button>
      </div>
    </NativeDialog>
  )
})

export default DiscardDialog
