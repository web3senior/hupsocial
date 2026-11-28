/**
 * @file lib/skills/input.js
 * @description Query parsing and responses the skill routes share. Parsers return `{ input }` or
 * `{ error }` (a ready 400), so a bad call is answered before any payment is asked.
 */

import { NextResponse } from 'next/server'
import { SKILL_CHAINS, skillBySlug, skillCoverage } from '@/config/skills'

export { parseAmount, parseToken, parseWallet } from '@/lib/skills/tokens'

export const ok = (data, init) => NextResponse.json({ success: true, data }, init)
export const fail = (error, status = 400) => NextResponse.json({ success: false, error }, { status })

/**
 * The chain a skill is asked about, when the skill answers there.
 * @returns {{chainId?: number, coverage?: string, error?: Response}}
 */
export const parseChain = (slug, raw) => {
  const chainId = Number(raw)
  if (!Number.isInteger(chainId) || !SKILL_CHAINS[chainId]) return { error: fail('chainId must be one of Hup’s mainnets; GET /api/v1/skills lists them') }
  const skill = skillBySlug(slug)
  if (!skillCoverage(skill, chainId)) return { error: fail(`${skill.name} does not cover ${SKILL_CHAINS[chainId]} yet`) }
  return { chainId, coverage: skillCoverage(skill, chainId) }
}

/** The query string of a request as a plain getter. */
export const queryOf = (request) => {
  const params = new URL(request.url).searchParams
  return (name) => params.get(name)
}
