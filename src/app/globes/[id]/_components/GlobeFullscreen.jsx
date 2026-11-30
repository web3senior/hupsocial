'use client'

/**
 * @file GlobeFullscreen.jsx
 * @description The globe on its own, filling the screen: drag to spin, sound, decor and all.
 * It opens as a full-viewport NativeDialog and, where the browser allows (not iPhone Safari,
 * which only fullscreens video), asks for real fullscreen too so the browser's chrome goes as
 * well. Leaving fullscreen (Esc) closes it; so do the close button and the phone's Back.
 * Mount = open / unmount = close.
 */

import { useEffect, useRef } from 'react'
import { XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import Globe from '@/components/globe/Globe'
import styles from './GlobeFullscreen.module.scss'

/**
 * @param {ReturnType<import('@/lib/globeSeed').rollGlobe>} props.globe the globe as the page shows it, decor tried on included
 * @param {() => void} props.onClose
 */
export default function GlobeFullscreen({ globe, onClose }) {
  const dialogRef = useRef(null)
  const stageRef = useRef(null)

  useEffect(() => {
    dialogRef.current?.open()
    const stage = stageRef.current
    // Still inside the tap that opened it, so the browser lets this through
    if (document.fullscreenEnabled && stage?.requestFullscreen) stage.requestFullscreen().catch(() => {})
    const onChange = () => {
      if (!document.fullscreenElement) dialogRef.current?.close()
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [])

  const close = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => dialogRef.current?.close())
    else dialogRef.current?.close()
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.full}
      aria-label="Globe, full screen"
      appear="zoom"
      onHistoryBack={() => dialogRef.current?.close()}
      onClose={(event) => {
        event.stopPropagation()
        onClose?.()
      }}
    >
      <div ref={stageRef} className={styles.full__stage}>
        <Globe globe={globe} sound className={styles.full__globe} />
        <button type="button" className={styles.full__close} onClick={close} aria-label="Exit full screen" title="Exit full screen">
          <XIcon size={20} weight="bold" aria-hidden="true" />
        </button>
        <p className={styles.full__hint}>Drag to spin</p>
      </div>
    </NativeDialog>
  )
}
