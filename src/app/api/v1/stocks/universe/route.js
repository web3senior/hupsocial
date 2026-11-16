/**
 * @file app/api/v1/stocks/universe/route.js
 * @description The tokenized stocks a basket can hold on one issuer: minted, unpaused and priced.
 * Public; the issuers' own APIs are public too.
 */

import { ISSUER_KEYS } from '@/config/stocks'
import { loadUniverse, publicStock } from '@/lib/stocks/universe'
import { fail, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

const CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=900'

export async function GET(request) {
  const issuer = new URL(request.url).searchParams.get('issuer') || 'coinbase'
  if (!ISSUER_KEYS.includes(issuer)) return fail('Unknown issuer')
  try {
    const stocks = await loadUniverse(issuer)
    return ok({ issuer, stocks: stocks.map(publicStock) }, { headers: { 'Cache-Control': CACHE_CONTROL } })
  } catch (error) {
    console.error(`[stocks] ${issuer} universe unavailable:`, error?.message, error?.cause?.code ?? '')
    return fail('The issuer list is unavailable right now', 503)
  }
}
