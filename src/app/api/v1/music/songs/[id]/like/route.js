/**
 * @file api/v1/music/songs/[id]/like/route.js
 * @description PUT likes a song for the signed-in wallet, DELETE takes the like back. Both answer with
 * { liked, likes }.
 */

import pool from '@/lib/db'
import { failFrom, ok, requireWallet } from '@/lib/music/http'
import { likeSong } from '@/lib/music/server'

export const runtime = 'nodejs'

const setLike = async (request, { params }, liked) => {
  try {
    return ok(await likeSong(pool, requireWallet(request), (await params).id, liked))
  } catch (error) {
    return failFrom(error, 'LIKE')
  }
}

export const PUT = (request, context) => setLike(request, context, true)
export const DELETE = (request, context) => setLike(request, context, false)
