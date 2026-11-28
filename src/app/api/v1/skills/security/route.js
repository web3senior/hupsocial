/**
 * @file api/v1/skills/security/route.js
 * @description Token Security skill, $0.005 per call over x402. A token no source can read
 * answers 404/502 and is not charged.
 */

import { isScreenable, readTokenSecurity } from '@/lib/skills/security'
import { fail, ok, parseChain, parseToken, queryOf } from '@/lib/skills/input'
import { paidSkill } from '@/lib/x402/server'

export const runtime = 'nodejs'

const validate = (request) => {
  const query = queryOf(request)
  const { chainId, error } = parseChain('token-security', query('chainId'))
  if (error) return { error }
  const token = parseToken(chainId, query('token'))
  if (!token) return { error: fail('token must be a token address or Solana mint') }
  if (!isScreenable(token)) return { error: fail('The gas token has no contract to screen') }
  return { input: { chainId, token } }
}

export const GET = paidSkill(
  'security',
  async (_request, { chainId, token }) => {
    try {
      return ok(await readTokenSecurity(chainId, token))
    } catch (error) {
      if (error?.status === 404) return fail(error.message, 404)
      console.error('[skills] security:', error)
      return fail('Security sources are unavailable', 502)
    }
  },
  validate,
)
