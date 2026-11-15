/**
 * @file api/v1/radio/[freq]/route.js
 * @description One frequency. GET: its station, playlist and latest tips, for anyone. PATCH: the
 * owner's name, description and on-air switch, behind a radio session token.
 */

import { radioFail, radioOk, readBody } from '@/lib/radio/http'
import { readStation, updateStation } from '@/lib/radio/server'
import { radioAddressFromRequest } from '@/lib/radio/session'

export const runtime = 'nodejs'

export async function GET(_request, context) {
  try {
    const { freq } = await context.params
    return radioOk(await readStation(freq))
  } catch (error) {
    return radioFail(error, 'RADIO_STATION_ERROR', 'Could not load that station')
  }
}

export async function PATCH(request, context) {
  try {
    const { freq } = await context.params
    return radioOk(await updateStation(radioAddressFromRequest(request), freq, await readBody(request)))
  } catch (error) {
    return radioFail(error, 'RADIO_STATION_UPDATE_ERROR', 'Could not save the station')
  }
}
