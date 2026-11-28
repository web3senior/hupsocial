/**
 * @file api/v1/skills/route.js
 * @description The Hup Skills catalog, free: every skill with its endpoints, prices, chains and
 * live call counts, plus how payment works. Agents read this to discover what they can buy; the
 * /agents/skills page renders the same data.
 */

import { SKILL_CHAINS, SKILLS } from '@/config/skills'
import { readSkillStats } from '@/lib/skills/calls'
import { ok } from '@/lib/skills/input'
import { x402Network } from '@/lib/x402/server'

export const runtime = 'nodejs'

const EMPTY_STATS = { calls24h: 0, callsTotal: 0, payers: 0, lastCallAt: null }

export async function GET() {
  const stats = await readSkillStats()
  return ok(
    {
      payment: {
        protocol: 'x402',
        scheme: 'exact',
        network: x402Network(),
        asset: 'USDC',
        note: 'Paid endpoints answer 402 with payment requirements; retry with a PAYMENT-SIGNATURE header. Settled only after a successful response.',
      },
      chains: Object.entries(SKILL_CHAINS).map(([id, name]) => ({ id: Number(id), name })),
      skills: SKILLS.map((skill) => ({
        ...skill,
        endpoints: skill.endpoints.map((endpoint) => ({ ...endpoint, stats: stats[endpoint.id] ?? EMPTY_STATS })),
      })),
    },
    { headers: { 'Cache-Control': 'public, max-age=30' } },
  )
}
