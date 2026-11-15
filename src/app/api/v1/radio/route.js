/**
 * @file api/v1/radio/route.js
 * @description The dial: every frequency someone holds, the yearly price, and the server's clock
 * so players line up on the same moment of each broadcast. `?owner=` adds that wallet's stations.
 */

import { radioFail, radioOk } from '@/lib/radio/http'
import { readDial, readOwnedStations } from '@/lib/radio/server'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const owner = request.nextUrl.searchParams.get('owner')
    const [dial, mine] = await Promise.all([readDial(), owner ? readOwnedStations(owner) : Promise.resolve([])])
    return radioOk({ ...dial, mine })
  } catch (error) {
    return radioFail(error, 'RADIO_DIAL_ERROR', 'Could not load the dial')
  }
}
