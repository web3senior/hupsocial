/**
 * @file api/v1/radio/[freq]/tracks/[trackId]/route.js
 * @description One track on the owner's playlist. PATCH sets or removes its cover art
 * (`coverUri`, null to remove); DELETE takes it off the playlist and deletes its files.
 */

import { radioFail, radioOk, readBody } from '@/lib/radio/http'
import { deleteTrack, updateTrack } from '@/lib/radio/server'
import { radioAddressFromRequest } from '@/lib/radio/session'

export const runtime = 'nodejs'

export async function PATCH(request, context) {
  try {
    const { freq, trackId } = await context.params
    return radioOk(await updateTrack(radioAddressFromRequest(request), freq, trackId, await readBody(request)))
  } catch (error) {
    return radioFail(error, 'RADIO_TRACK_UPDATE_ERROR', 'Could not update that track')
  }
}

export async function DELETE(request, context) {
  try {
    const { freq, trackId } = await context.params
    return radioOk(await deleteTrack(radioAddressFromRequest(request), freq, trackId))
  } catch (error) {
    return radioFail(error, 'RADIO_TRACK_DELETE_ERROR', 'Could not remove that track')
  }
}
