/**
 * @file lib/skills/calls.js
 * @description The skill call log: one row per answered call, paid or free, and the per-endpoint
 * numbers the /agents/skills page shows. Server-only; best-effort — a log that cannot be written
 * never fails the call it describes.
 */

import pool from '@/lib/db'

const STATS_TTL_MS = 30_000
let statsCache = { at: 0, stats: null }

/**
 * Records one call. Fire-and-forget: errors are logged, never thrown.
 * @param {{endpoint: string, chainId?: number|string|null, status: 'settled'|'unsettled'|'failed'|'free',
 *   payer?: string|null, amountUsd?: number, network?: string|null, txHash?: string|null, latencyMs?: number}} call
 */
export const logSkillCall = (call) => {
  pool
    .query(
      `INSERT INTO skill_calls (endpoint, chain_id, status, payer, amount_usd, network, tx_hash, latency_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        call.endpoint,
        call.chainId == null ? null : String(call.chainId),
        call.status,
        call.payer ? String(call.payer).toLowerCase() : null,
        call.amountUsd ?? 0,
        call.network ?? null,
        call.txHash ?? null,
        call.latencyMs ?? null,
      ],
    )
    .catch((error) => console.warn('[skills] call log write failed:', error.code || error.message))
}

/**
 * Per-endpoint numbers for the catalog: calls in the last 24 hours, all-time calls, distinct
 * payers, and the latest answered call. Cached briefly; an unreadable table reads as no calls.
 * @returns {Promise<Record<string, {calls24h: number, callsTotal: number, payers: number, lastCallAt: string|null}>>}
 */
export const readSkillStats = async () => {
  if (statsCache.stats && Date.now() - statsCache.at < STATS_TTL_MS) return statsCache.stats
  try {
    const [rows] = await pool.query(
      `SELECT endpoint,
              SUM(created_at >= NOW() - INTERVAL 1 DAY) AS calls24h,
              COUNT(*) AS callsTotal,
              COUNT(DISTINCT CASE WHEN status = 'settled' THEN payer END) AS payers,
              MAX(created_at) AS lastCallAt
         FROM skill_calls
        WHERE status IN ('settled', 'free')
        GROUP BY endpoint`,
    )
    const stats = Object.fromEntries(
      rows.map((row) => [
        row.endpoint,
        {
          calls24h: Number(row.calls24h) || 0,
          callsTotal: Number(row.callsTotal) || 0,
          payers: Number(row.payers) || 0,
          lastCallAt: row.lastCallAt ? new Date(row.lastCallAt).toISOString() : null,
        },
      ]),
    )
    statsCache = { at: Date.now(), stats }
    return stats
  } catch (error) {
    console.warn('[skills] stats read failed:', error.code || error.message)
    return {}
  }
}
