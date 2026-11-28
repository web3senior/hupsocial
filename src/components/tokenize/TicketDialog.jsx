'use client'

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { useSignMessage } from 'wagmi'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import { Spinner } from '@/components/Loading'
import { TICKET_MAX_AGE_MS, encodeTicketCode, ticketMessage } from '@/lib/tokenize/collection'
import { describeWalletError } from '@/lib/walletErrors'
import styles from './TokenizeTools.module.scss'

/**
 * The holder's ticket at the door: a QR code their wallet signs on the spot. It proves this wallet
 * holds the ticket right now, and it expires in minutes, so a forwarded screenshot is worthless.
 * Opening the dialog asks for the signature; "New code" asks again.
 */
const TicketDialog = forwardRef(function TicketDialog({ chainId, dropId, holder, tokenId = '', label }, ref) {
  const dialogRef = useRef(null)
  const { signMessageAsync } = useSignMessage()
  const [image, setImage] = useState(null)
  const [issuedAt, setIssuedAt] = useState(null)
  const [error, setError] = useState(null)
  const [signing, setSigning] = useState(false)

  const sign = useCallback(async () => {
    setError(null)
    setSigning(true)
    try {
      const at = Date.now()
      const message = ticketMessage({ chainId, dropId, holder, tokenId, issuedAt: at })
      const signature = await signMessageAsync({ message })
      const code = encodeTicketCode({ chainId, dropId, holder, tokenId, issuedAt: at, signature })
      setImage(await QRCode.toDataURL(code, { margin: 1, width: 320, errorCorrectionLevel: 'M' }))
      setIssuedAt(at)
    } catch (caught) {
      setError(describeWalletError(caught, { fallback: 'Could not sign the ticket' }))
    } finally {
      setSigning(false)
    }
  }, [chainId, dropId, holder, tokenId, signMessageAsync])

  useImperativeHandle(ref, () => ({
    open: () => {
      dialogRef.current?.open()
      sign()
    },
  }))

  // Says when the code stops working, so the guest refreshes before they reach the door
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!issuedAt) return undefined
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [issuedAt])
  const minutesLeft = issuedAt ? Math.max(0, Math.ceil((issuedAt + TICKET_MAX_AGE_MS - now) / 60_000)) : 0

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.ticket}
      lightDismiss
      aria-label="Your ticket"
      onClose={(event) => event.stopPropagation()}
    >
      <h2 className={styles.ticket__title}>{label}</h2>
      <div className={styles.ticket__code}>
        {signing && <Spinner size={28} label="Waiting for your signature" />}
        {!signing && image && <img src={image} alt="Ticket QR code for the organizer to scan" />}
        {!signing && error && <p className={styles.tools__error}>{error}</p>}
      </div>
      <p className={styles.ticket__hint}>
        {image && minutesLeft > 0 ? `Show this at the door. It works for ${minutesLeft} more minute${minutesLeft === 1 ? '' : 's'}.` : 'Sign to show a fresh code.'}
      </p>
      <div className={styles.ticket__actions}>
        <button type="button" className={styles.tools__button} onClick={sign} disabled={signing}>
          <ArrowClockwiseIcon size={15} aria-hidden="true" /> New code
        </button>
        <button type="button" className={styles.tools__button} onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
    </NativeDialog>
  )
})

export default TicketDialog
