/**
 * @file api/v1/radio/orders/quote/route.js
 * @description Prices a year of a frequency in the chosen network's coin and holds it for the
 * buyer while they pay. Unsigned: a quote moves nothing, and the transfer proves who bought.
 */

import { radioFail, radioOk, readBody } from '@/lib/radio/http'
import { quoteFrequency } from '@/lib/radio/server'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return radioOk(await quoteFrequency(await readBody(request)))
  } catch (error) {
    return radioFail(error, 'RADIO_QUOTE_ERROR', 'Could not price that frequency')
  }
}
