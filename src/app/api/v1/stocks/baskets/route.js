/**
 * @file app/api/v1/stocks/baskets/route.js
 * @description Listing baskets and proposing new ones.
 *
 * GET              the signed-in wallet's baskets, or with ?scope=public the live public ones
 * POST {brief}     reads the owner's words into a brief, then researches it into a proposed basket
 *                  (lib/stocks/research.js interpretBrief, researchBasket)
 * POST {copyFrom}  copies a public basket's targets and research as the wallet's own proposal
 */

import { getAddress } from 'viem'
import { normalizeBrief } from '@/lib/stocks/basket'
import { interpretBrief, researchBasket } from '@/lib/stocks/research'
import { loadUniverse } from '@/lib/stocks/universe'
import { createBasket, getBasket, listOwnerBaskets, listPublicBaskets } from '@/lib/stocks/baskets'
import { fail, failFrom, ok, spendResearch, walletOf } from '@/lib/stocks/http'

export const runtime = 'nodejs'
// Three model rounds (reading the brief, the shortlist, the research) plus a feed read per stock
export const maxDuration = 150

export async function GET(request) {
  try {
    if (new URL(request.url).searchParams.get('scope') === 'public') return ok({ baskets: await listPublicBaskets() })
    const wallet = walletOf(request)
    if (!wallet) return fail('Sign in first', 401)
    return ok({ baskets: await listOwnerBaskets(wallet) })
  } catch (error) {
    return failFrom(error, 'list')
  }
}

export async function POST(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in first', 401)
  const body = await request.json().catch(() => ({}))

  try {
    if (body.copyFrom) {
      const source = await getBasket(body.copyFrom)
      const own = source && getAddress(source.owner) === wallet
      if (!source || source.status === 'archived' || (!source.isPublic && !own)) return fail('Basket not found', 404)
      // The copy keeps the idea and the limits, not the money
      const brief = { ...source.brief, amountUsd: 0 }
      const basket = await createBasket({ owner: wallet, brief, name: source.name, targets: source.targets, research: source.research, copiedFrom: source.id })
      return ok({ basket })
    }

    // A sentence alone is a whole brief: the AI reads it into themes, stocks and limits first
    const typed = { issuer: 'coinbase', ...body.brief }
    if (!String(typed.interests ?? '').trim() && !normalizeBrief(typed).brief) return fail(normalizeBrief(typed).error)
    if (!spendResearch(wallet)) return fail('That is enough research for today. Try again tomorrow.', 429)
    const { brief, error } = normalizeBrief(await interpretBrief(typed))
    if (error) return fail(error)

    const universe = await loadUniverse(brief.issuer)
    const { name, targets, research } = await researchBasket(brief, universe)
    const basket = await createBasket({ owner: wallet, brief, name, targets, research })
    return ok({ basket })
  } catch (error) {
    return failFrom(error, 'propose')
  }
}
