import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import useSWR from 'swr'
import QRCode from 'qrcode'
import NativeDialog from '@/components/ui/NativeDialog'
import styles from './ProfileQRCode.module.scss'

const qrCodeFetcher = async ([_, profileUrl]) => {
  if (!profileUrl) return ''

  return await QRCode.toDataURL(profileUrl, {
    margin: 0,
    width: 240,
    color: {
      dark: '#191B1A',
      light: '#ffffff',
    },
  })
}

/**
 * The profile's QR code in a dialog. It has no trigger of its own: the profile's ⋯ menu opens it
 * through the ref (`open()`), and the code is only drawn once it has been asked for.
 */
export const ProfileQRCode = forwardRef(function ProfileQRCode({ profileUrl }, ref) {
  const dialogRef = useRef(null)
  const [requested, setRequested] = useState(false)

  useImperativeHandle(ref, () => ({
    open: () => {
      setRequested(true)
      dialogRef.current?.open()
    },
  }), [])

  const { data: qrCodeDataUri, isValidating } = useSWR(requested && profileUrl ? ['profile-qrcode', profileUrl] : null, qrCodeFetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 3600000,
  })

  return (
    <NativeDialog ref={dialogRef} lightDismiss className={styles.qrDialog} aria-label="Profile QR code">
      <div className={styles.popoverContent}>
        <div className={styles.qrContainer}>
          {isValidating && !qrCodeDataUri && <div className={styles.qrContainer__skeleton} aria-hidden="true" />}

          {qrCodeDataUri && (
            <div className={styles.qrContainer__wrapper}>
              <img src={qrCodeDataUri} alt="Profile QR Code" className={styles.qrContainer__image} loading="lazy" />
            </div>
          )}
        </div>
      </div>
    </NativeDialog>
  )
})
