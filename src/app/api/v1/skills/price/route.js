/**
 * @file api/v1/skills/price/route.js
 * @description Token Price skill, $0.001 per call over x402. No price found answers 404 and is
 * not charged.
 */

import { readTokenPrice } from '@/lib/skills/price'
import { fail, ok, parseChain, parseToken, queryOf } from '@/lib/skills/input'
import { paidSkill } from '@/lib/x402/server'

export const runtime = 'nodejs'

const validate = (request) => {
  const query = queryOf(request)
  const { chainId, error } = parseChain('token-price', query('chainId'))
  if (error) return { error }
  const token = parseToken(chainId, query('token'))
  if (!token) return { error: fail('token must be a token address (or Solana mint), or "native"') }
  return { input: { chainId, token } }
}

export const GET = paidSkill(
  'price',
  async (_request, { chainId, token }) => {
    try {
      const price = await readTokenPrice(chainId, token)
      return price ? ok(price) : fail('No price for this token', 404)
    } catch (error) {
      console.error('[skills] price:', error)
      return fail('Price sources are unavailable', 502)
    }
  },
  validate,
)
