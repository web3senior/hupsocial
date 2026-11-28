/**
 * @file app/api/v1/clash/fighters/[address]/draft/route.js
 * @description "Let my agent write it": the agent drafts a game plan in its own style for its owner
 * to review (POST {style, specials}). Nothing is saved. One model call, paid from the agent's credits.
 */

import { NextResponse } from 'next/server'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { isEvmAddress } from '@/lib/address'
import { CLASH_STYLES, normalizeSpecials } from '@/config/clash'
import { cannotFight, ensureClashTables, readClashAgent } from '@/lib/clash/store'
import { draftPlan } from '@/lib/clash/player'

export const runtime = 'nodejs'

export async function POST(request, { params }) {
  const owner = chatAddressFromRequest(request)
  if (!owner) return NextResponse.json({ success: false, error: 'Sign in first' }, { status: 401 })
  const { address } = await params
  if (!isEvmAddress(address)) return NextResponse.json({ success: false, error: 'Agent not found' }, { status: 404 })
  const body = await request.json().catch(() => ({}))
  if (!CLASH_STYLES[body?.style]) {
    return NextResponse.json({ success: false, error: 'Pick a style and a special first' }, { status: 400 })
  }
  try {
    await ensureClashTables()
    const agent = await readClashAgent(address)
    if (!agent || agent.owner !== owner) return NextResponse.json({ success: false, error: 'Agent not found' }, { status: 404 })
    const reason = cannotFight(agent)
    if (reason) return NextResponse.json({ success: false, error: reason }, { status: 402 })
    const draft = await draftPlan({ me: agent, style: body.style, specials: normalizeSpecials(body.specials) })
    if (!draft) return NextResponse.json({ success: false, error: `${agent.name} could not write a plan just now. Try again.` }, { status: 502 })
    return NextResponse.json({ success: true, ...draft })
  } catch (error) {
    console.error('[CLASH_DRAFT_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'The plan could not be drafted' }, { status: 500 })
  }
}
