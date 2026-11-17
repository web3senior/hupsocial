/**
 * @file api/v1/updown/boundary/route.js
 * @description The audit trail behind one Up or Down settlement price. The keeper posts each
 * boundary price onchain with `sourcesHash` = keccak256 of a JSON payload holding every exchange
 * quote it averaged; this returns that exact payload so anyone can hash it, compare it with the
 * PricePosted event, and recompute the price.
 *
 * GET ?marketId=1&epoch=6000001
 */
import { NextResponse } from 'next/server'
import pool from '@/lib/db'

export const runtime = 'nodejs'

const LUKSO_CHAIN_ID = 42

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const marketId = Number(searchParams.get('marketId'))
    const epoch = Number(searchParams.get('epoch'))
    if (!Number.isSafeInteger(marketId) || marketId < 1 || !Number.isSafeInteger(epoch) || epoch < 1) {
      return NextResponse.json({ error: 'marketId and epoch are required' }, { status: 400 })
    }

    const [rows] = await pool.query(
      `SELECT symbol, duration, boundary_at, CAST(price AS CHAR) AS price, price_raw, sample_count,
              sources_json, sources_hash, tx_hash, status, reject_reason, note
         FROM updown_boundaries WHERE chain_id = ? AND market_id = ? AND epoch = ?`,
      [LUKSO_CHAIN_ID, marketId, epoch]
    )
    if (!rows.length) return NextResponse.json({ error: 'No record for this boundary' }, { status: 404 })

    const row = rows[0]
    return NextResponse.json({
      marketId,
      epoch,
      symbol: row.symbol,
      duration: row.duration,
      boundaryAt: Number(row.boundary_at),
      price: row.price,
      priceRaw: row.price_raw,
      sampleCount: row.sample_count,
      status: row.status,
      rejectReason: row.reject_reason,
      note: row.note,
      txHash: row.tx_hash,
      sourcesHash: row.sources_hash,
      // Served as the original string: re-serializing would change the bytes and break the hash
      payload: row.sources_json,
    })
  } catch (error) {
    console.error('updown boundary:', error)
    return NextResponse.json({ error: 'Boundary unavailable' }, { status: 500 })
  }
}
