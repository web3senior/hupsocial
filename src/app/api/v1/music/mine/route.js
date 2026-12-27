/**
 * @file api/v1/music/mine/route.js
 * @description GET: the signed-in wallet's artists, songs and albums, also those that are not out, and
 * what it may still make today.
 */

import { after } from 'next/server'
import pool from '@/lib/db'
import { failFrom, make, ok, requireWallet } from '@/lib/music/http'
import { readMine, resumeSongs } from '@/lib/music/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 660

export async function GET(request) {
  try {
    const wallet = requireWallet(request)
    const mine = await readMine(pool, wallet)
    // Whoever waits for a song asks here again and again, which is when a cut-off one is picked up
    if (mine.songs.some(({ status }) => status === 'making')) after(() => resumeSongs(pool, make))
    return ok(mine)
  } catch (error) {
    return failFrom(error, 'MINE')
  }
}
