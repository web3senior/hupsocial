/**
 * @file lib/stocks/http.js
 * @description Response and identity helpers the Stock Baskets routes share. Server-only.
 *
 * Identity is the chat session token (one wallet signature serves chat, Hupi, the launchpad and
 * baskets). Responses follow the launchpad's `{ success, data | error }` shape.
 */

import { NextResponse } from 'next/server'
import { getAddress } from 'viem'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { getBasket } from '@/lib/stocks/baskets'

export const ok = (data, init) => NextResponse.json({ success: true, data }, init)

export const fail = (error, status = 400, extra = {}) => NextResponse.json({ success: false, error, ...extra }, { status })

/** The signed-in wallet, checksummed, or null. */
export const walletOf = (request) => {
  const address = chatAddressFromRequest(request)
  try {
    return address ? getAddress(address) : null
  } catch {
    return null
  }
}

/** Errors thrown with a status carry a message safe to show; anything else is a 500. */
export const failFrom = (error, tag) => {
  if (error?.status && error.status < 500) return fail(error.message, error.status, error.unmet ? { unmet: error.unmet } : {})
  if (error?.status) return fail(error.message, error.status)
  console.error(`[stocks] ${tag}:`, error)
  return fail('Something went wrong', 500)
}

/** The basket at `id` when the signed-in wallet owns it. */
export const ownedBasket = async (request, id) => {
  const wallet = walletOf(request)
  if (!wallet) return { error: fail('Sign in first', 401) }
  const basket = await getBasket(id)
  if (!basket || basket.status === 'archived') return { error: fail('Basket not found', 404) }
  if (getAddress(basket.owner) !== wallet) return { error: fail('Not your basket', 403) }
  return { wallet, basket }
}

// Research costs model credits and dozens of feed reads; this bounds a stuck client or a script
const DAILY_RESEARCH = 20
const usage = new Map()

/** @returns {boolean} false when the wallet has used today's research quota */
export const spendResearch = (wallet) => {
  const today = new Date().toISOString().slice(0, 10)
  const entry = usage.get(wallet)
  if (!entry || entry.day !== today) {
    usage.set(wallet, { day: today, count: 1 })
    if (usage.size > 5000) for (const [key, value] of usage) if (value.day !== today) usage.delete(key)
    return true
  }
  entry.count += 1
  return entry.count <= DAILY_RESEARCH
}
