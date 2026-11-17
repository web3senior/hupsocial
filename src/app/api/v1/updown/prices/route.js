/**
 * @file api/v1/updown/prices/route.js
 * @description Live chart data for Up or Down (/predict/updown). The cidex updown-keeper stores
 * one agreed spot price per coin every 2 seconds (median of several exchanges); this serves the
 * samples after `since` so the page can poll for just the new points. These prices only draw the
 * chart — rounds settle on the boundary prices the keeper posts onchain.
 *
 * GET ?symbol=BTC&since=<unix ms>  samples newer than `since`, at most the last hour
 */
import { NextResponse } from 'next/server'
import pool from '@/lib/db'

export const runtime = 'nodejs'

const MAX_LOOKBACK_MS = 60 * 60 * 1000
const DEFAULT_LOOKBACK_MS = 10 * 60 * 1000

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const symbol = (searchParams.get('symbol') || '').toUpperCase()
    if (!/^[A-Z0-9]{1,12}$/.test(symbol)) return NextResponse.json({ error: 'Unknown symbol' }, { status: 400 })

    const now = Date.now()
    const requested = Number(searchParams.get('since'))
    const since = Number.isFinite(requested) && requested > 0 ? Math.max(requested, now - MAX_LOOKBACK_MS) : now - DEFAULT_LOOKBACK_MS

    const [rows] = await pool.query(
      'SELECT sampled_at, CAST(price AS CHAR) AS price FROM updown_prices WHERE symbol = ? AND sampled_at > ? ORDER BY sampled_at ASC LIMIT 2000',
      [symbol, since]
    )

    const points = rows.map((row) => [Number(row.sampled_at), Number(row.price)])
    return NextResponse.json(
      { symbol, points, serverTime: now },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    console.error('updown prices:', error)
    return NextResponse.json({ error: 'Prices unavailable' }, { status: 500 })
  }
}
