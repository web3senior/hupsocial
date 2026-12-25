/**
 * @file lib/chatApi.js
 * @description Browser side of the public chat room: the one-time signed sign-in that allows
 * posting, the token it leaves in localStorage, and the fetchers. Reading needs no token.
 */

import { requestAuthNonce } from '@/lib/api'
import { serverNow } from '@/lib/serverClock'
import { normalizeAddress } from '@/lib/address'
import { chatSessionMessage } from '@/lib/chatSignature'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
const tokenKey = (address) => `${prefix}chat-session:${normalizeAddress(address)}`

// Token changes are announced so the dock can read them through useSyncExternalStore
const listeners = new Set()
const announce = () => listeners.forEach((listener) => listener())
export const subscribeChatToken = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const tokenExpiry = (token) => {
  try {
    const payload = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')))
    return Number(payload?.exp) * 1000
  } catch {
    return 0
  }
}

/** @returns {string|null} a stored token that has not expired */
export const readChatToken = (address) => {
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

export const clearChatToken = (address) => {
  try {
    window.localStorage.removeItem(tokenKey(address))
  } catch {
    /* storage blocked */
  }
  announce()
}

/**
 * One wallet signature buys a week of chat. Reuses a stored token when it has one.
 * @param {string} address
 * @param {(args: {message: string}) => Promise<string>} signMessageAsync
 * @param {number} [chainId]
 * @param {'chat'|'live'|'hupi'|'launchpad'|'agents'|'follow'} [purpose] what the wallet is told it is signing in to
 * @returns {Promise<string>} bearer token
 */
export const ensureChatSession = async (address, signMessageAsync, chainId, purpose = 'chat') => {
  const stored = readChatToken(address)
  if (stored) return stored

  const nonce = await requestAuthNonce(address)
  if (!nonce) throw new Error('Could not start the sign-in')
  const issuedAt = serverNow()
  const signature = await signMessageAsync({ message: chatSessionMessage({ address, nonce, issuedAt, purpose }) })

  const response = await fetch('/api/v1/chat/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, nonce, issuedAt, signature, chainId, purpose }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data?.token) throw new Error(data?.error || 'Sign-in was rejected')

  try {
    window.localStorage.setItem(tokenKey(address), data.token)
  } catch {
    /* storage blocked: the token lives for this page only */
  }
  announce()
  return data.token
}

class ChatApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

const call = async (token, path, init = {}) => {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ChatApiError(data?.error || 'Chat request failed', response.status)
  return data
}

/** Reading needs no token; with one, the reactions say which are the reader's own. */
export const fetchRoomMessages = ({ room = 'global', after, before, deletedSince, token = null } = {}) => {
  const params = new URLSearchParams({ room })
  if (after) params.set('after', String(after))
  if (before) params.set('before', String(before))
  if (deletedSince) params.set('deletedSince', deletedSince)
  return call(token, `/api/v1/chat/room?${params}`)
}

/** The newest live lines whose text or file name holds `q`, newest first; reading needs no token. */
export const searchRoomMessages = ({ q, room = 'global', signal } = {}) =>
  call(null, `/api/v1/chat/room?${new URLSearchParams({ room, q })}`, { signal })

/** Toggles one emoji on a line; the reply carries the line's reactions as they now stand. */
export const toggleReaction = (token, messageId, emoji) =>
  call(token, '/api/v1/chat/reaction', { method: 'POST', body: JSON.stringify({ messageId, emoji }) })

/** Counts the reader on lines they have had on screen; keepalive so a closing tab still lands. */
export const recordLineViews = (token, ids, viewer, room = 'global') =>
  call(token, '/api/v1/chat/view', { method: 'POST', keepalive: true, body: JSON.stringify({ room, ids, viewer }) })

/**
 * How many live messages are newer than `sinceId`, capped, plus the newest id, the last few
 * faces, and (with a viewer) how many of those lines mention them and which comes first. With a
 * token the count starts at the wallet's own read position when that is further, returned as
 * `lastReadId`.
 */
export const fetchRoomUnread = (sinceId, { viewer = null, token = null, room = 'global' } = {}) => {
  const params = new URLSearchParams({ room, countAfter: String(sinceId || 0) })
  if (viewer) params.set('viewer', viewer)
  return call(token, `/api/v1/chat/room?${params}`)
}

// The room waits for the wallet's read position before it first renders, so a slow answer is cut short
const READ_SYNC_TIMEOUT_MS = 4_000

/** How far the wallet has read, as every device it chats from last reported it. */
export const fetchReadCursor = (token, room = 'global') =>
  call(token, `/api/v1/chat/read?${new URLSearchParams({ room })}`, { signal: AbortSignal.timeout(READ_SYNC_TIMEOUT_MS) })

/** Moves the wallet's read position forward; the reply says where it now sits. */
export const saveReadCursor = (token, lastReadId, room = 'global') =>
  call(token, '/api/v1/chat/read', { method: 'POST', keepalive: true, body: JSON.stringify({ room, lastReadId }) })

/**
 * One line: text, or a Giphy GIF, a picture or a file with the text as its caption, optionally
 * answering another line. `file` names an upload already pinned (lib/chatFiles.js).
 * @param {{body?: string, gif?: string|null, file?: {cid: string, name: string, mime: string, size: number, width?: number|null, height?: number|null}|null, replyTo?: number|null, room?: string}} line
 */
export const sendRoomMessage = (token, { body = '', gif = null, file = null, replyTo = null, room = 'global' }) =>
  call(token, '/api/v1/chat/room', { method: 'POST', body: JSON.stringify({ room, body, gif, file, replyTo }) })

export const editRoomMessage = (token, messageId, body) =>
  call(token, '/api/v1/chat/message', { method: 'PATCH', body: JSON.stringify({ messageId, body }) })

export const deleteRoomMessage = (token, messageId) =>
  call(token, '/api/v1/chat/message', { method: 'DELETE', body: JSON.stringify({ messageId }) })

/** Says the reader is writing, or has stopped; the server lets it expire either way. */
export const setTyping = (token, typing) => call(token, '/api/v1/chat/typing', { method: 'POST', body: JSON.stringify({ typing }) })

/** Takes the reader off the online list; keepalive so it still lands while the tab closes. */
export const leaveRoom = (token) => call(token, '/api/v1/chat/presence', { method: 'DELETE', keepalive: true })

export const fetchChatMe = (token) => call(token, '/api/v1/chat/me')

export const moderateChat = (token, payload) => call(token, '/api/v1/chat/moderation', { method: 'POST', body: JSON.stringify(payload) })

export const isChatUnauthorized = (error) => error?.status === 401
