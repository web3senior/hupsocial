/**
 * @file api/v1/admin/updown-pot/route.js
 * @description Records an Up or Down monthly pot prize as paid.
 *
 * The admin pays a winner from their own wallet, then signs potPayoutMessage with a fresh nonce
 * (burned before anything is written, like /api/v1/admin/radio). The server checks the month is
 * closed, that the winner and amount match that rank in the standings it works out itself, and that
 * the transaction landed and succeeded, then stores the row the page shows as "Paid".
 */
import { NextResponse } from 'next/server'
import { isAddress, isHash } from 'viem'
import pool from '@/lib/db'
import { parseMonthKey, potPayoutMessage } from '@/config/updownPot'
import { monthlyStandings, recordPayout, txSucceeded } from '@/lib/updown/leaderboard'
import { verifyWalletSignature } from '@/lib/walletSignature'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const headers = { 'Cache-Control': 'private, no-store' }
const fail = (error, status = 400) => NextResponse.json({ success: false, error }, { status, headers })

export async function POST(request) {
  if (!ADMIN_WALLET) return fail('Admin is not configured.', 503)

  try {
    const body = await request.json().catch(() => null)
    const { month, account, amount, txHash, nonce, signature } = body ?? {}
    const rank = Number(body?.rank)
    if (typeof signature !== 'string' || typeof nonce !== 'string') return fail('A signature and nonce are required.')
    const start = parseMonthKey(month)
    if (start === null || !Number.isInteger(rank) || rank < 1 || !isAddress(account ?? '') || !/^\d+$/.test(String(amount ?? '')) || !isHash(txHash ?? '')) {
      return fail('month, rank, account, amount and txHash are required.')
    }

    const message = potPayoutMessage({ month, rank, account, amount, txHash, nonce })
    if (!(await verifyWalletSignature(ADMIN_WALLET, message, signature, { chainId: body.chainId }))) return fail('Forbidden', 403)
    const [burn] = await pool.execute('DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [nonce, ADMIN_WALLET])
    if (burn.affectedRows === 0) return fail('Invalid or expired nonce', 401)

    // The standings decide who is owed what; the request only says which one was paid
    const standings = await monthlyStandings(start)
    if (!standings.closed) return fail('That month has not ended yet.')
    const winner = standings.standings.find((row) => row.rank === rank)
    if (!winner?.prize) return fail('No prize at that rank.')
    if (winner.account !== account.toLowerCase() || winner.prize !== String(amount)) return fail('That winner or amount does not match the standings.')
    if (!(await txSucceeded(txHash))) return fail('That transaction has not landed or did not succeed.')

    try {
      await recordPayout({ month, rank, account, amount: String(amount), txHash })
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') return fail('That prize or transaction is already recorded.', 409)
      throw error
    }
    return NextResponse.json({ success: true, data: { month, rank, account: account.toLowerCase(), amount: String(amount), txHash: txHash.toLowerCase() } }, { headers })
  } catch (error) {
    console.error('[ADMIN_UPDOWN_POT_ERROR]:', error.message)
    return fail('Could not record that payout.', 500)
  }
}
