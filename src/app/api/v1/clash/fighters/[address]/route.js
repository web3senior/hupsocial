/**
 * @file app/api/v1/clash/fighters/[address]/route.js
 * @description One fighter. GET is public: the agent's name and look, its build, plan and record
 * (never its persona). PUT {style, specials, outfit, plan} saves the
 * build and is for the agent's owner only.
 */

import { NextResponse } from 'next/server'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { isEvmAddress } from '@/lib/address'
import { ClashError, readPublicFighter, saveFighter } from '@/lib/clash/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const failure = (error, fallback) => {
  if (error instanceof ClashError) return NextResponse.json({ success: false, error: error.message }, { status: error.status })
  console.error('[CLASH_FIGHTER_ERROR]:', error.message)
  return NextResponse.json({ success: false, error: fallback }, { status: 500 })
}

export async function GET(request, { params }) {
  const { address } = await params
  const id = address
  if (!isEvmAddress(id)) return NextResponse.json({ success: false, error: 'Fighter not found' }, { status: 404 })
  try {
    const fighter = await readPublicFighter(id)
    if (!fighter) return NextResponse.json({ success: false, error: 'Fighter not found' }, { status: 404 })
    return NextResponse.json({ success: true, fighter }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return failure(error, 'This fighter could not be loaded')
  }
}

export async function PUT(request, { params }) {
  const owner = chatAddressFromRequest(request)
  if (!owner) return NextResponse.json({ success: false, error: 'Sign in to build your fighter' }, { status: 401 })
  const { address } = await params
  if (!isEvmAddress(address)) return NextResponse.json({ success: false, error: 'Fighter not found' }, { status: 404 })
  const body = await request.json().catch(() => ({}))
  try {
    const fighter = await saveFighter(owner, address, {
      style: body?.style,
      specials: Array.isArray(body?.specials) ? body.specials.slice(0, 4) : [],
      outfit: body?.outfit,
      plan: Array.isArray(body?.plan) ? body.plan.slice(0, 40) : [],
    })
    return NextResponse.json({ success: true, fighter })
  } catch (error) {
    return failure(error, 'The fighter could not be saved')
  }
}
