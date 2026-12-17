/**
 * @file api/v1/islands/events/route.js
 * @description Events on Hup Island (lib/islandEvents.js). GET: every event that hasn't ended,
 * soonest first; signed in, each says whether you're going and invited. POST `{ action: 'create',
 * ...event }` hosts one on your island, `{ action: 'cancel', id }` calls yours off, `{ action:
 * 'rsvp', id, going }` says you're going (if you can come) or not. The wallet comes from the chat
 * sign-in token (Authorization: Bearer), as for digging.
 */

import pool from '@/lib/db'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { cancelEvent, createEvent, listEvents, rsvpEvent } from '@/lib/islandEvents'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    return ok(await listEvents(pool, chatAddressFromRequest(request)))
  } catch (error) {
    return fail(error, 'ISLAND_EVENTS_ERROR', 'Could not load island events')
  }
}

export async function POST(request) {
  try {
    const wallet = chatAddressFromRequest(request)
    if (!wallet) throw new IslandError('Sign in to do that', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'create') return ok(await createEvent(pool, wallet, body))
    if (body?.action === 'cancel') return ok(await cancelEvent(pool, wallet, body.id))
    if (body?.action === 'rsvp') return ok(await rsvpEvent(pool, wallet, body.id, body.going !== false))
    throw new IslandError('Unknown event action')
  } catch (error) {
    return fail(error, 'ISLAND_EVENT_ERROR', 'Could not save that')
  }
}
