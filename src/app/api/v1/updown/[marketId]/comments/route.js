/**
 * @file api/v1/updown/[marketId]/comments/route.js
 * @description Comments under an Up or Down market. GET lists them for anyone (`before` pages back);
 * POST adds one, DELETE takes back one's own, both for a wallet signed in with a chat session token
 * (lib/chatSession.js, shared with Hup chat and launchpad comments) that is not banned. The market
 * id must exist in the HupUpDown contract on LUKSO, so threads can't be opened for markets that
 * don't.
 */

import { createPublicClient, fallback, http } from 'viem'
import { lukso } from 'viem/chains'
import pool from '@/lib/db'
import { CONTRACTS } from '@/config/contracts'
import updownAbi from '@/abis/HupUpDown.json'
import { chatActorFromRequest, isBanned } from '@/lib/chatSession'
import { addComment, deleteComment, listComments } from '@/lib/updown/comments'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

const CONTRACT = CONTRACTS.chain42?.updown || null
const client = createPublicClient({
  chain: lukso,
  transport: fallback([http('https://rpc.mainnet.lukso.network'), http('https://42.rpc.thirdweb.com')]),
})

// Markets are only ever added, so a minute-old count is safe to trust
let marketCount = { value: 0, at: 0 }
async function knownMarketCount() {
  if (Date.now() - marketCount.at < 60_000) return marketCount.value
  const value = Number(await client.readContract({ address: CONTRACT, abi: updownAbi, functionName: 'marketCount' }))
  marketCount = { value, at: Date.now() }
  return value
}

const marketFrom = async (params) => {
  if (!CONTRACT) throw new VerifyError('Up or Down is not open yet', 404)
  const { marketId } = await params
  const id = Number(marketId)
  if (!Number.isInteger(id) || id < 1) throw new VerifyError('Not a market id')
  if (id > (await knownMarketCount())) throw new VerifyError('No such market', 404)
  return id
}

const signedIn = async (request) => {
  const me = await chatActorFromRequest(pool, request)
  if (!me) throw new VerifyError('Sign in to comment', 401)
  if (isBanned(me)) throw new VerifyError('You are banned from commenting', 403)
  return me
}

export async function GET(request, { params }) {
  try {
    const marketId = await marketFrom(params)
    const before = Number(new URL(request.url).searchParams.get('before')) || 0
    return ok(await listComments(marketId, { before }), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request, { params }) {
  try {
    const marketId = await marketFrom(params)
    const me = await signedIn(request)
    const body = await request.json().catch(() => ({}))
    const result = await addComment(marketId, me.id, { body: body?.body, parentId: body?.parentId ?? null })
    if (result.error) throw new VerifyError(result.error, result.status)
    return ok(result.comment, { status: 201 })
  } catch (error) {
    return fail(error)
  }
}

export async function DELETE(request, { params }) {
  try {
    const marketId = await marketFrom(params)
    const me = await signedIn(request)
    const body = await request.json().catch(() => ({}))
    const result = await deleteComment(marketId, me.id, body?.id)
    if (result.error) throw new VerifyError(result.error, result.status)
    return ok(result)
  } catch (error) {
    return fail(error)
  }
}
