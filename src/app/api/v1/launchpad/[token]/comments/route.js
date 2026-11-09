/**
 * @file api/v1/launchpad/[token]/comments/route.js
 * @description Comments under a coin's page. GET lists them for anyone (`before` pages back); POST
 * adds one, DELETE takes back one's own, both for a wallet signed in with a chat session token
 * (lib/chatSession.js, shared with Hup chat) that is not banned.
 */

import { getAddress, isAddress } from 'viem'
import pool from '@/lib/db'
import { chatActorFromRequest, isBanned } from '@/lib/chatSession'
import { addComment, deleteComment, listComments } from '@/lib/launchpad/comments'
import { getLaunch } from '@/lib/launchpad/launches'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

const coinFrom = async (params) => {
  const { token } = await params
  if (!isAddress(token)) throw new VerifyError('Not an address')
  const launch = await getLaunch(getAddress(token))
  if (!launch) throw new VerifyError('No launch at this address', 404)
  return launch.token
}

const signedIn = async (request) => {
  const me = await chatActorFromRequest(pool, request)
  if (!me) throw new VerifyError('Sign in to comment', 401)
  if (isBanned(me)) throw new VerifyError('You are banned from commenting', 403)
  return me
}

export async function GET(request, { params }) {
  try {
    const token = await coinFrom(params)
    const before = Number(new URL(request.url).searchParams.get('before')) || 0
    return ok(await listComments(token, { before }), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request, { params }) {
  try {
    const token = await coinFrom(params)
    const me = await signedIn(request)
    const body = await request.json().catch(() => ({}))
    const result = await addComment(token, me.id, { body: body?.body, parentId: body?.parentId ?? null })
    if (result.error) throw new VerifyError(result.error, result.status)
    return ok(result.comment, { status: 201 })
  } catch (error) {
    return fail(error)
  }
}

export async function DELETE(request, { params }) {
  try {
    const token = await coinFrom(params)
    const me = await signedIn(request)
    const body = await request.json().catch(() => ({}))
    const result = await deleteComment(token, me.id, body?.id)
    if (result.error) throw new VerifyError(result.error, result.status)
    return ok(result)
  } catch (error) {
    return fail(error)
  }
}
