'use client'

import { useEffect, useId, useRef, useState } from 'react'
import clsx from 'clsx'
import { ArrowUpRightIcon } from '@phosphor-icons/react'
import AnimatedSticker from '@/components/chat/AnimatedSticker'
import NativeDialog from '@/components/ui/NativeDialog'
import styles from './ExternalLinkGuard.module.scss'

const LINK_ANIMATION = { label: 'External link', preview: false }

/** One confirmation for external anchors, including links inside rendered markdown. */
export default function ExternalLinkGuard() {
  const dialogRef = useRef(null)
  const [destination, setDestination] = useState(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const intercept = (event) => {
      if (event.defaultPrevented || (event.button !== 0 && event.button !== 1)) return
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!anchor || anchor.hasAttribute('download')) return
      let url
      try {
        url = new URL(anchor.href, window.location.href)
      } catch {
        return
      }
      if (!['http:', 'https:'].includes(url.protocol) || url.origin === window.location.origin) return

      event.preventDefault()
      event.stopPropagation()
      setDestination({
        href: url.href,
        hostname: url.host,
        newTab: anchor.target === '_blank' || event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey,
      })
      dialogRef.current?.open()
    }
    document.addEventListener('click', intercept, true)
    document.addEventListener('auxclick', intercept, true)
    return () => {
      document.removeEventListener('click', intercept, true)
      document.removeEventListener('auxclick', intercept, true)
    }
  }, [])

  const proceed = () => {
    if (!destination) return
    dialogRef.current?.close()
    if (destination.newTab) window.open(destination.href, '_blank', 'noopener,noreferrer')
    else window.location.assign(destination.href)
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.externalLink}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      appear="zoom"
      lightDismiss
      onClose={(event) => event.stopPropagation()}
      onCancel={(event) => event.stopPropagation()}
      onExited={() => setDestination(null)}
    >
      <span className={styles.externalLink__icon} aria-hidden="true">
        {destination && <AnimatedSticker sticker={LINK_ANIMATION} src="/link-84fb73a0.json" loop={false} className={styles.externalLink__animation} />}
      </span>
      <h2 id={titleId} className={styles.externalLink__title}>Leaving Hup</h2>
      <div id={descriptionId} className={styles.externalLink__address}>
        <strong className={styles.externalLink__hostname}>{destination?.hostname}</strong>
        <span className={styles.externalLink__url} title={destination?.href}>{destination?.href}</span>
      </div>
      <div className={styles.externalLink__actions}>
        <button type="button" className={styles.externalLink__button} onClick={() => dialogRef.current?.close()} autoFocus>
          Cancel
        </button>
        <button
          type="button"
          className={clsx(styles.externalLink__button, styles['externalLink__button--primary'])}
          onClick={proceed}
        >
          Continue <ArrowUpRightIcon size={16} aria-hidden="true" />
        </button>
      </div>
    </NativeDialog>
  )
}
