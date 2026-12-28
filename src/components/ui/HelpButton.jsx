'use client'

import { useRef } from 'react'
import { InfoIcon } from '@phosphor-icons/react'
import DialogSheet from './DialogSheet'
import styles from './HelpButton.module.scss'

const stop = (event) => event.stopPropagation()

/**
 * An info button whose explanation opens in a popup, so a page or a form stays free of long texts.
 * InfoHint is the smaller one: a line or two in a tooltip. Works inside another dialog.
 * @param {Object} props
 * @param {string} props.title Names the popup, and the button for screen readers.
 * @param {React.ReactNode} props.children Paragraphs.
 */
export default function HelpButton({ title, children }) {
  const dialogRef = useRef(null)
  const close = () => dialogRef.current?.close()

  return (
    <>
      <button type="button" className={styles.help} aria-haspopup="dialog" aria-label={title} title={title} onClick={() => dialogRef.current?.open()}>
        <InfoIcon size={18} aria-hidden="true" />
      </button>

      {/* What happens in here is not the business of a dialog around it: it would close or move along */}
      <DialogSheet ref={dialogRef} lightDismiss aria-label={title} onClick={stop} onClose={stop} onCancel={stop} onTouchStart={stop}>
        <DialogSheet.Header title={title} onClose={close} />
        <DialogSheet.Body className={styles.help__text}>{children}</DialogSheet.Body>
      </DialogSheet>
    </>
  )
}
