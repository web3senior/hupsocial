/**
 * @file lib/requestLimits.js
 * @description How often one visitor may ask for something that costs Hup work, counted in memory by
 * the address the proxy saw. Nothing about a visitor is written down. Server-only.
 */

import { createLimiter } from '@/lib/dm/dmLimits'

const limiter = globalThis.__hupRequestLimiter ?? createLimiter()
globalThis.__hupRequestLimiter = limiter

const visitorOf = (request) => request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || null

/**
 * Counts a request.
 * @param {Request} request
 * @param {string} kind What it asks for; each kind is counted on its own.
 * @param {import('@/lib/dm/dmLimits').Caps} caps
 * @returns {number} Seconds to wait before the next one, 0 when this one may go ahead.
 */
export const secondsToWait = (request, kind, caps) => {
  const visitor = visitorOf(request)
  return Math.ceil(limiter.hit(visitor && `${kind}:${visitor}`, caps) / 1000)
}

/**
 * Counts a request against what all visitors together may ask for.
 * @returns {number} Seconds to wait before the next one, 0 when this one may go ahead.
 */
export const secondsForAll = (kind, caps) => Math.ceil(limiter.hit(`all:${kind}`, caps) / 1000)
