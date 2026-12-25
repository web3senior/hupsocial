/**
 * @file lib/radio/client.js
 * @description Browser side of Hup Radio: the management session, the API calls, and paid orders
 * kept until their confirm lands.
 */

import { requestAuthNonce } from '@/lib/api'
import { serverNow } from '@/lib/serverClock'
import { normalizeAddress } from '@/lib/address'
import { radioSessionMessage } from '@/lib/radio/shared'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
const tokenKey = (address) => `${prefix}radio-session:${normalizeAddress(address)}`
const PENDING_KEY = `${prefix}radio-orders`

// The server reads the transfer through its own RPC, which can trail the wallet's by a few blocks
const CONFIRM_ATTEMPTS = 6
const CONFIRM_RETRY_MS = 2500

// --- Session ---

const tokenExpiry = (token) => {
  try {
    const payload = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')))
    return Number(payload?.exp) * 1000
  } catch {
    return 0
  }
}

/** @returns {string|null} a stored management token that has not expired */
export const readRadioToken = (address) => {
  if (!address || typeof window === 'undefined') return null
  try {
    const token = window.localStorage.getItem(tokenKey(address))
    if (!token) return null
    if (tokenExpiry(token) - 60_000 < Date.now()) {
      window.localStorage.removeItem(tokenKey(address))
      return null
    }
    return token
  } catch {
    return null
  }
}

export const clearRadioToken = (address) => {
  try {
    window.localStorage.removeItem(tokenKey(address))
  } catch {
    /* storage blocked */
  }
}

/** A management token for `address`, asking the wallet to sign once when there is none. */
export const ensureRadioSession = async (address, signMessageAsync, chainId) => {
  const stored = readRadioToken(address)
  if (stored) return stored

  const nonce = await requestAuthNonce(address)
  if (!nonce) throw new Error('Could not start the sign-in')
  const issuedAt = serverNow()
  const signature = await signMessageAsync({ message: radioSessionMessage({ address, nonce, issuedAt }) })

  const response = await fetch('/api/v1/radio/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, nonce, issuedAt, signature, chainId }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data?.token) throw new Error(data?.error || 'Sign-in was rejected')

  try {
    window.localStorage.setItem(tokenKey(address), data.token)
  } catch {
    /* storage blocked: the token still works for this visit */
  }
  return data.token
}

// --- API ---

const call = async (url, { method = 'GET', body, token } = {}) => {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || result?.success === false) {
    const error = new Error(result?.error || 'Something went wrong')
    error.status = response.status
    throw error
  }
  return result.data
}

export const fetchRadioDial = (owner) => call(`/api/v1/radio${owner ? `?owner=${encodeURIComponent(owner)}` : ''}`)
export const fetchRadioStation = (freq) => call(`/api/v1/radio/${freq}`)

export const quoteRadioFrequency = (body) => call('/api/v1/radio/orders/quote', { method: 'POST', body })
export const saveRadioStation = (token, freq, body) => call(`/api/v1/radio/${freq}`, { method: 'PATCH', body, token })
export const addRadioTrack = (token, freq, body) => call(`/api/v1/radio/${freq}/tracks`, { method: 'POST', body, token })
export const reorderRadioTracks = (token, freq, order) => call(`/api/v1/radio/${freq}/tracks`, { method: 'PUT', body: { order }, token })
export const updateRadioTrack = (token, freq, trackId, body) => call(`/api/v1/radio/${freq}/tracks/${trackId}`, { method: 'PATCH', body, token })
export const fetchRadioVoices = () => call('/api/v1/radio/voices')
export const deleteRadioTrack = (token, freq, trackId) => call(`/api/v1/radio/${freq}/tracks/${trackId}`, { method: 'DELETE', token })

/** Records a tip already sent, waiting out the server's RPC catching up to the transfer. */
export const recordRadioTip = async (freq, body) => {
  let lastError = null
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
    try {
      return await call(`/api/v1/radio/${freq}/tips`, { method: 'POST', body })
    } catch (error) {
      lastError = error
      if (error.status !== 404 && error.status < 500) throw error
      await new Promise((resolve) => setTimeout(resolve, CONFIRM_RETRY_MS))
    }
  }
  throw lastError
}

// --- Paid orders ---

// An order can be saved before the wallet returns its transaction hash.
export const readPendingOrders = () => {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

const writePendingOrders = (list) => {
  try {
    if (list.length) localStorage.setItem(PENDING_KEY, JSON.stringify(list))
    else localStorage.removeItem(PENDING_KEY)
    return true
  } catch {
    return false
  }
}

export const rememberPendingOrder = (order) => writePendingOrders([...readPendingOrders().filter((item) => item.orderId !== order.orderId), order])
export const forgetPendingOrder = (orderId) => writePendingOrders(readPendingOrders().filter((item) => item.orderId !== orderId))

/**
 * Confirms a paid order.
 * @returns {Promise<{ok: boolean, retry: boolean, data?: object, error?: string}>} `retry` when the
 *   transfer is simply not visible to the server yet, so the order should be kept for later.
 */
export const confirmRadioOrder = async ({ orderId, txHash }, { keepOnError = false } = {}) => {
  let lastError = null
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
    try {
      const data = await call('/api/v1/radio/orders/confirm', { method: 'POST', body: { orderId, txHash } })
      forgetPendingOrder(orderId)
      return { ok: true, retry: false, data }
    } catch (error) {
      lastError = error
      if (error.status !== 404 && error.status < 500) {
        if (!keepOnError) forgetPendingOrder(orderId)
        return { ok: false, retry: false, error: error.message }
      }
      await new Promise((resolve) => setTimeout(resolve, CONFIRM_RETRY_MS))
    }
  }
  return { ok: false, retry: true, error: lastError?.message }
}

/**
 * The owner's text read aloud, as an MP3 file ready to preview and upload like any other track.
 * @returns {Promise<File>}
 */
export const speakRadioText = async (token, freq, { text, voice, title }) => {
  const response = await fetch(`/api/v1/radio/${freq}/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text, voice }),
    cache: 'no-store',
  })
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    const error = new Error(result?.error || 'Could not read that text aloud')
    error.status = response.status
    throw error
  }
  const blob = await response.blob()
  return new File([blob], `${title || 'Voice'}.mp3`, { type: 'audio/mpeg' })
}

/** How long an audio file plays, read by the browser from the file itself. */
export const readAudioDuration = (file) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const audio = new Audio()
    audio.preload = 'metadata'
    const done = (callback) => {
      URL.revokeObjectURL(url)
      audio.removeAttribute('src')
      callback()
    }
    audio.addEventListener('loadedmetadata', () => {
      const seconds = audio.duration
      done(() => (Number.isFinite(seconds) && seconds > 0 ? resolve(Math.round(seconds * 1000)) : reject(new Error('Could not read how long this audio is'))))
    })
    audio.addEventListener('error', () => done(() => reject(new Error('This browser cannot play that file'))))
    audio.src = url
  })

/** The MIME type to sign an upload for; some systems leave .m4a and .flac without one. */
export const audioMimeType = (file) => {
  if (file.type) return file.type === 'audio/mp3' ? 'audio/mpeg' : file.type
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase()
  return { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac' }[extension] || ''
}
