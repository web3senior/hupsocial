/**
 * @file api/v1/radio/orders/confirm/route.js
 * @description Grants the frequency, or another year of it, once the transfer paying its order
 * checks out onchain. Safe to call again with the same order and transfer.
 */

import { radioFail, radioOk, readBody } from '@/lib/radio/http'
import { confirmFrequencyOrder } from '@/lib/radio/server'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return radioOk(await confirmFrequencyOrder(await readBody(request)))
  } catch (error) {
    return radioFail(error, 'RADIO_CONFIRM_ERROR', 'Could not confirm that purchase')
  }
}
