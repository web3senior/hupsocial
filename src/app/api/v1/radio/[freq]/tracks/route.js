/**
 * @file api/v1/radio/[freq]/tracks/route.js
 * @description The owner's playlist. POST adds an uploaded file; PUT reorders by track id.
 */

import { radioFail, radioOk, readBody } from '@/lib/radio/http'
import { addTrack, reorderTracks } from '@/lib/radio/server'
import { radioAddressFromRequest } from '@/lib/radio/session'

export const runtime = 'nodejs'

export async function POST(request, context) {
  try {
    const { freq } = await context.params
    return radioOk(await addTrack(radioAddressFromRequest(request), freq, await readBody(request)))
  } catch (error) {
    return radioFail(error, 'RADIO_TRACK_ADD_ERROR', 'Could not add that track')
  }
}

export async function PUT(request, context) {
  try {
    const { freq } = await context.params
    return radioOk(await reorderTracks(radioAddressFromRequest(request), freq, await readBody(request)))
  } catch (error) {
    return radioFail(error, 'RADIO_TRACK_ORDER_ERROR', 'Could not reorder the playlist')
  }
}
