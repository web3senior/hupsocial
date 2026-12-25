/**
 * @file lib/swapFeeServer.js
 * @description Hup's fee on swaps between ETH and LYX as it stands: the rate the admin set, paid to the same
 * treasury as Hup Island's sales. Server-only; browsers read it through GET /api/v1/swap/fee.
 */

import { DEFAULT_SWAP_FEE_BPS, validSwapFeeBps } from '@/config/swap'
import { islandTreasury } from '@/lib/islandShop'

const SETTING = 'fee_bps'

/**
 * @returns {Promise<{bps: number, recipient: string|null}>} The rate in basis points and who it is
 *   paid to. Without a treasury there is no one to pay, so nothing is charged.
 */
export async function readSwapFee(db) {
  const [[row]] = await db.execute('SELECT value FROM swap_settings WHERE name = ?', [SETTING]).catch((error) => {
    if (error?.code !== 'ER_NO_SUCH_TABLE') throw error
    console.warn('[SWAP_SETTINGS_TABLE_MISSING]: apply deploy/migrations/20261225-swap-fee.sql')
    return [[]]
  })
  return { bps: (row && validSwapFeeBps(Number(row.value))) ?? DEFAULT_SWAP_FEE_BPS, recipient: islandTreasury() }
}

/** @param {number} bps A rate validSwapFeeBps has accepted. */
export async function saveSwapFee(db, bps) {
  await db.execute(
    'INSERT INTO swap_settings (name, value, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)',
    [SETTING, String(bps), Math.floor(Date.now() / 1000)],
  )
}
