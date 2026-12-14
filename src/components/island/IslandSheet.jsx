'use client'

/**
 * @file components/island/IslandSheet.jsx
 * @description Hup Island's panels: a NativeDialog that keeps each panel's own look (frosted
 * glass, parchment, cards) and centres on a computer, but on a phone docks to the bottom edge as
 * a sheet, full width and short of the top, so the island stays in view above it. The sheet
 * has a grabber and drags down to close, the same drag as the app's DialogSheet. Takes every
 * NativeDialog prop; its ref exposes `open()` and `close()`.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import clsx from 'clsx'
import NativeDialog from '@/components/ui/NativeDialog'
import { createSheetGesture } from '@/components/ui/DialogSheet'
import styles from './IslandSheet.module.scss'

const IslandSheet = forwardRef(function IslandSheet({ className, swipeDismiss = true, onTouchStart, ...rest }, ref) {
  const dialogRef = useRef(null)
  const gestureRef = useRef(null)
  if (gestureRef.current === null) gestureRef.current = createSheetGesture()

  // NativeDialog's handle, with one addition: opening rewinds whatever a drag-to-close left
  // parked on the element, so the sheet always opens from its rest place
  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        gestureRef.current.reset()
        dialogRef.current?.open()
      },
      close: () => dialogRef.current?.close(),
      isOpen: () => Boolean(dialogRef.current?.isOpen()),
    }),
    [],
  )

  useEffect(() => () => gestureRef.current.reset(), [])

  const handleTouchStart = (event) => {
    onTouchStart?.(event)
    if (swipeDismiss) gestureRef.current.onTouchStart(event)
  }

  return <NativeDialog ref={dialogRef} className={clsx(styles.sheet, className)} onTouchStart={handleTouchStart} {...rest} />
})

export default IslandSheet
