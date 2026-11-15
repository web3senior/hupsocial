/**
 * @file api/v1/radio/[freq]/tips/route.js
 * @description The station's tips list. POST records a tip the listener already sent to the
 * owner; the transfer itself is the proof, checked onchain, so no session is needed.
 */

import { radioFail, radioOk, readBody } from '@/lib/radio/http'
import { readTips, recordTip } from '@/lib/radio/server'
import { parseFreq } from '@/lib/radio/shared'

export const runtime = 'nodejs'

export async function GET(_request, context) {
  try {
    const { freq } = await context.params
    return radioOk({ tips: await readTips(parseFreq(freq) ?? -1) })
  } catch (error) {
    return radioFail(error, 'RADIO_TIPS_ERROR', 'Could not load the tips')
  }
}

export async function POST(request, context) {
  try {
    const { freq } = await context.params
    const body = await readBody(request)
    return radioOk({ tips: await recordTip({ ...body, freq }) })
  } catch (error) {
    return radioFail(error, 'RADIO_TIP_ERROR', 'Could not record that tip')
  }
}
