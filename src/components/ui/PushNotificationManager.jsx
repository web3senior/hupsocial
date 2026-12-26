/**
 * @file components/PushNotificationManager.jsx
 * @description Manages push subscription lifecycle. Wallet ownership is verified
 * server-side via signed nonce — walletAddress is never trusted from the client.
 */
'use client'

// ■■■ [Imports] ■■■
import { useState, useEffect } from 'react'
import { useSignMessage, useConnection } from 'wagmi'
import clsx from 'clsx'
import { useClientMounted } from '@/hooks/useClientMount'
import styles from './PushNotificationManager.module.scss'

export default function PushNotificationManager() {
  // ■■■ [State] ■■■
  const [isSupported, setIsSupported] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [subscription, setSubscription] = useState(null)
  const [isProcessing, setIsProcessing] = useState(false)

  // ■■■ [Hooks] ■■■
  const { address, isConnected } = useConnection()
  // The server knows neither the wallet nor what the browser can do
  const mounted = useClientMounted()
  const { signMessageAsync } = useSignMessage()

  useEffect(() => {
    if (!isConnected || !('serviceWorker' in navigator) || !('PushManager' in window)) return
    let live = true
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (!live) return
        setSubscription(subscription)
        setIsSupported(true)
      })
      .catch(() => {
        if (live) setIsSupported(false)
      })
    return () => {
      live = false
    }
  }, [isConnected])

  async function fetchNonce() {
    const res = await fetch('/api/v1/auth/nonce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet_address: address }),
    })
    const { nonce } = await res.json()
    return nonce
  }

  // ■■■ [Handlers] ■■■
  async function subscribeToPush() {
    try {
      setErrorMessage('')
      setIsProcessing(true)
      const registration = await navigator.serviceWorker.ready
      const sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY),
      })

      const nonce = await fetchNonce()
      const signature = await signMessageAsync({
        message: `Subscribe to ${process.env.NEXT_PUBLIC_NAME} push notifications.\nNonce: ${nonce}`,
      })

      const res = await fetch('/api/v1/notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signature, nonce, subscription: sub }),
      })

      if (!res.ok) throw new Error('Subscription failed')
      setSubscription(sub)
    } catch (error) {
      setErrorMessage('Could not update notifications. Check browser permissions and try again.')
      console.error('Subscription failed:', error)
    } finally {
      setIsProcessing(false)
    }
  }

  async function unsubscribeFromPush() {
    try {
      setErrorMessage('')
      setIsProcessing(true)
      const nonce = await fetchNonce()
      const signature = await signMessageAsync({
        message: `Unsubscribe from ${process.env.NEXT_PUBLIC_NAME} push notifications.\nNonce: ${nonce}`,
      })

      const res = await fetch('/api/v1/notifications/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signature, nonce }),
      })

      if (!res.ok) throw new Error('Unsubscribe failed')
      await subscription?.unsubscribe()
      setSubscription(null)
    } catch (error) {
      setErrorMessage('Could not update notifications. Check browser permissions and try again.')
      console.error('Unsubscribe failed:', error)
    } finally {
      setIsProcessing(false)
    }
  }

  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window
  const checking = (
    <p role="status" className={styles['notification-manager__status']}>Checking this browser…</p>
  )
  return (
    <div className={styles['notification-manager']}>
      <div className={styles['notification-manager__header']}>
        <h3 className={styles['notification-manager__title']}>Push notifications</h3>
      </div>

      {!mounted ? (
        checking
      ) : !isConnected ? (
        <p className={styles['notification-manager__status']}>Connect a wallet to manage alerts on this browser.</p>
      ) : !supported || isSupported === false ? (
        <p className={styles['notification-manager__status']}>This browser doesn’t support push notifications.</p>
      ) : isSupported === null ? (
        checking
      ) : subscription ? (
        <>
          <p className={clsx(styles['notification-manager__status'], styles['notification-manager__status--success'])}>
            Notifications are on for this browser.
          </p>
          <button
            className={clsx(styles['notification-manager__action'], styles['notification-manager__action--unsubscribe'])}
            onClick={unsubscribeFromPush}
            disabled={isProcessing}
          >
            {isProcessing ? 'Updating…' : 'Turn off notifications'}
          </button>
        </>
      ) : (
        <>
          <p className={styles['notification-manager__status']}>
            Get alerts on this device. Your browser will ask for permission.
          </p>
          <button
            className={clsx(styles['notification-manager__action'], styles['notification-manager__action--subscribe'])}
            onClick={subscribeToPush}
            disabled={isProcessing}
          >
            {isProcessing ? 'Connecting…' : 'Turn on notifications'}
          </button>
        </>
      )}
      {errorMessage && <p role="alert" className={styles['notification-manager__status--error']}>{errorMessage}</p>}
    </div>
  )
}

// ■■■ [Utils] ■■■
function urlBase64ToUint8Array(base64String) {
  if (!base64String) throw new Error('VAPID public key is missing or undefined.')

  const cleanString = base64String.trim().replace(/^"|"$/g, '')
  const padding = '='.repeat((4 - (cleanString.length % 4)) % 4)
  const base64 = (cleanString + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  
  return outputArray
}
