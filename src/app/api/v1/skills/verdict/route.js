/**
 * @file api/v1/skills/verdict/route.js
 * @description Trade Verdict skill, $0.03 per call over x402: go, caution or avoid for buying one
 * token, with the reasons and (given a wallet) the swap transaction.
 */

import { readTradeVerdict } from '@/lib/skills/verdict'
import { fail, ok, parseAmount, parseChain, parseToken, parseWallet, queryOf } from '@/lib/skills/input'
import { paidSkill } from '@/lib/x402/server'

export const runtime = 'nodejs'

const DEFAULT_SLIPPAGE = 0.01

const validate = (request) => {
  const query = queryOf(request)
  const { chainId, error } = parseChain('trade-verdict', query('chainId'))
  if (error) return { error }
  const token = parseToken(chainId, query('token'))
  const payWith = parseToken(chainId, query('payWith') || 'native')
  const amount = parseAmount(query('amount'))
  if (!token || !payWith) return { error: fail('token and payWith must be token addresses (or Solana mints), or "native"') }
  if (token === payWith) return { error: fail('token and payWith must differ') }
  if (!amount) return { error: fail('amount must be a positive integer in payWith’s smallest unit') }
  const rawWallet = query('fromAddress')
  const fromAddress = rawWallet ? parseWallet(chainId, rawWallet) : null
  if (rawWallet && !fromAddress) return { error: fail('fromAddress is not a wallet on this chain') }
  return { input: { chainId, token, payWith, amount, fromAddress, slippage: DEFAULT_SLIPPAGE } }
}

export const GET = paidSkill(
  'verdict',
  async (_request, input) => {
    try {
      const verdict = await readTradeVerdict(input)
      // Nothing answered at all: no judgement worth charging for
      if (!verdict.security && !verdict.price && !verdict.quote) return fail('No source could read this token right now', 502)
      return ok(verdict)
    } catch (error) {
      console.error('[skills] verdict:', error)
      return fail('Verdict sources are unavailable', 502)
    }
  },
  validate,
)
