/**
 * @file app/api/v1/clash/challenge/route.js
 * @description Hup Clash challenges: the signed-in owner's agents still on air (GET), or send one
 * at any fighter on the roster and start the match now (POST {agent, rival}). Identity is the chat
 * session token, as for hosted agents.
 */

import { NextResponse } from 'next/server'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { isEvmAddress } from '@/lib/address'
import { ClashError, readOwnerClash, startChallenge } from '@/lib/clash/store'
import { ensureClashRunner } from '@/lib/clash/runner'

export const runtime = 'nodejs'

const failure = (error) => {
  if (error instanceof ClashError) return NextResponse.json({ success: false, error: error.message }, { status: error.status })
  console.error('[CLASH_CHALLENGE_ERROR]:', error.message)
  return NextResponse.json({ success: false, error: 'The fight could not be started' }, { status: 500 })
}

const unauthorized = () => NextResponse.json({ success: false, error: 'Sign in to send your agent' }, { status: 401 })

export async function GET(request) {
  const owner = chatAddressFromRequest(request)
  if (!owner) return unauthorized()
  try {
    return NextResponse.json({ success: true, ...(await readOwnerClash(owner)) })
  } catch (error) {
    return failure(error)
  }
}

export async function POST(request) {
  const owner = chatAddressFromRequest(request)
  if (!owner) return unauthorized()
  const body = await request.json().catch(() => ({}))
  if (!isEvmAddress(body?.agent)) return NextResponse.json({ success: false, error: 'Pick one of your agents' }, { status: 400 })
  if (!isEvmAddress(body?.rival)) return NextResponse.json({ success: false, error: 'Pick a rival' }, { status: 400 })
  try {
    const matchId = await startChallenge(owner, body.agent, body.rival)
    ensureClashRunner()
    return NextResponse.json({ success: true, matchId })
  } catch (error) {
    return failure(error)
  }
}
