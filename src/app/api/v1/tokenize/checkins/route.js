/**
 * @file app/api/v1/tokenize/checkins/route.js
 * @description Tickets at the door.
 *
 * POST {code}               the organizer scans a guest's ticket code; it is checked and recorded
 * GET  ?chainId=&dropId=    the organizer's list of check-ins for a drop
 *
 * Identity is the chat session (one signature serves every Hup surface); the organizer is whoever
 * owns the drop's collection onchain.
 */

import { checkInTicket, listCheckins } from '@/lib/tokenize/server'
import { fail, failFrom, ok, walletOf } from '@/lib/stocks/http'

export const runtime = 'nodejs'

export async function POST(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in first', 401)
  const body = await request.json().catch(() => ({}))
  try {
    return ok({ checkin: await checkInTicket({ code: body.code, organizer: wallet }) })
  } catch (error) {
    return failFrom(error, 'checkin')
  }
}

export async function GET(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in first', 401)
  const params = new URL(request.url).searchParams
  try {
    return ok({ checkins: await listCheckins({ chainId: Number(params.get('chainId')), dropId: params.get('dropId'), organizer: wallet }) })
  } catch (error) {
    return failFrom(error, 'checkins')
  }
}
