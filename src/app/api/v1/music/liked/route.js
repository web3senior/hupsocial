/**
 * @file api/v1/music/liked/route.js
 * @description GET ?wallet=0x… lists the songs a wallet likes, the last one first. Likes are public, as
 * they are on posts.
 */

import { isWalletAddress } from '@/lib/address'
import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { failFrom, ok } from '@/lib/music/http'
import { listLiked } from '@/lib/music/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const wallet = new URL(request.url).searchParams.get('wallet')
    if (!isWalletAddress(wallet)) throw new MusicError('A wallet is needed')
    return ok({ songs: await listLiked(pool, wallet) })
  } catch (error) {
    return failFrom(error, 'LIKED')
  }
}
