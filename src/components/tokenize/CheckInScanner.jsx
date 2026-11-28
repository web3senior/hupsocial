'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { CameraIcon, CheckCircleIcon, XCircleIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import styles from './TokenizeTools.module.scss'

const SCAN_EVERY_MS = 400

/**
 * The organizer's door scanner. Uses the camera through the browser's own BarcodeDetector where it
 * exists (Chrome and Android), and always accepts a pasted code, which is also what a USB or
 * Bluetooth scanner types. Each code goes to the server, which checks the signature, the holding
 * and that it wasn't used, and answers admit or refuse.
 */
export default function CheckInScanner({ request }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const busyRef = useRef(false)
  const [code, setCode] = useState('')
  const [scanning, setScanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const canScan = typeof window !== 'undefined' && 'BarcodeDetector' in window

  const submit = async (value) => {
    if (!value.trim() || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const { checkin } = await request('/api/v1/tokenize/checkins', { method: 'POST', body: JSON.stringify({ code: value.trim() }) })
      setResult({ ok: true, text: `Admit: ${checkin.holder.slice(0, 6)}…${checkin.holder.slice(-4)}${checkin.tokenId ? ` · ticket #${checkin.tokenId}` : ` · ${checkin.used} of ${checkin.held}`}` })
      setCode('')
    } catch (error) {
      setResult({ ok: false, text: error.message })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const stop = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setScanning(false)
  }

  useEffect(() => {
    if (!scanning) return undefined
    let cancelled = false
    let timer
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
    ;(async () => {
      try {
        streamRef.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (cancelled) return
        videoRef.current.srcObject = streamRef.current
        await videoRef.current.play()
        const tick = async () => {
          if (cancelled) return
          try {
            const [found] = await detector.detect(videoRef.current)
            if (found?.rawValue?.startsWith('HUPTIX:')) await submit(found.rawValue)
          } catch {
            // A frame that can't be read is the next frame's problem
          }
          timer = setTimeout(tick, SCAN_EVERY_MS)
        }
        tick()
      } catch {
        setResult({ ok: false, text: 'The camera could not be opened. Paste the code instead.' })
        setScanning(false)
      }
    })()
    return () => {
      cancelled = true
      clearTimeout(timer)
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
    // submit reads fresh state through refs; restarting the camera on every keystroke would flicker
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning])

  return (
    <div className={styles.scanner}>
      {scanning && <video ref={videoRef} className={styles.scanner__video} muted playsInline />}
      <div className={styles.tools__row}>
        {canScan && (
          <button type="button" className={styles.tools__button} onClick={scanning ? stop : () => setScanning(true)}>
            <CameraIcon size={15} aria-hidden="true" /> {scanning ? 'Stop camera' : 'Scan with camera'}
          </button>
        )}
      </div>
      <form
        className={styles.tools__row}
        onSubmit={(event) => {
          event.preventDefault()
          submit(code)
        }}
      >
        <input className={styles.tools__input} value={code} onChange={(event) => setCode(event.target.value)} placeholder="Or paste a ticket code (HUPTIX:…)" aria-label="Ticket code" />
        <button type="submit" className={styles.tools__primary} disabled={busy || !code.trim()}>
          {busy ? <Spinner size={14} label="Checking" /> : 'Check in'}
        </button>
      </form>
      {result && (
        <p className={clsx(styles.scanner__result, result.ok ? styles['scanner__result--ok'] : styles['scanner__result--no'])} role="status">
          {result.ok ? <CheckCircleIcon size={18} weight="fill" aria-hidden="true" /> : <XCircleIcon size={18} weight="fill" aria-hidden="true" />}
          {result.text}
        </p>
      )}
    </div>
  )
}
