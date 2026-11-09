/**
 * @file api/v1/admin/launchpad-pairs/route.js
 * @description The admin's stock pairs for the launchpad.
 *
 * GET inspects a token before it is listed (?chain=&address=&price=): its symbol and decimals read
 * onchain, warning signs (pausable, blocklist, rebasing) and its DefiLlama price. Read-only and
 * unsigned: it only reads public chain data.
 *
 * POST adds, edits (company and price key), enables or disables a stock, only for a signature from the admin wallet over
 * pairMessage plus a fresh nonce, burned before anything is written. A stock is added only when the
 * chain agrees with what was signed (its decimals) and it has a price; a token showing warning signs
 * needs `acknowledge: true`, since a paused or rebasing pair can break the pools paired with it.
 */

import { NextResponse } from 'next/server'
import { getAddress, isAddress } from 'viem'
import pool from '@/lib/db'
import { verifyWalletSignature } from '@/lib/walletSignature'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { addStock, inspectToken, setStockEnabled, updateStock } from '@/lib/launchpad/pairList'
import { PAIR_ACTIONS, pairMessage } from '@/lib/launchpad/pairMessage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()

const fail = (error, status = 400) => NextResponse.json({ success: false, error }, { status })

export async function GET(request) {
  const params = new URL(request.url).searchParams
  const chainKey = params.get('chain')
  const address = params.get('address')
  if (!LAUNCH_CHAINS[chainKey] || !isAddress(address ?? '')) return fail('chain and address are required')
  try {
    return NextResponse.json({ success: true, data: await inspectToken(chainKey, address, params.get('price')?.trim()) })
  } catch (error) {
    return fail(error.message)
  }
}

export async function POST(request) {
  if (!ADMIN_WALLET) return fail('Admin is not configured.', 503)

  try {
    const body = await request.json()
    const { action, chainKey, address, signature, nonce, chainId } = body
    if (!PAIR_ACTIONS.includes(action) || !LAUNCH_CHAINS[chainKey] || !isAddress(address ?? '') || !signature || !nonce) {
      return fail('action, chainKey, address, signature and nonce are required.')
    }
    const symbol = String(body.symbol ?? '').trim().slice(0, 32)
    const company = String(body.company ?? '').trim().slice(0, 64)
    const priceKey = String(body.priceKey ?? '').trim().slice(0, 128)
    const decimals = Number(body.decimals)

    const message = pairMessage({ action, chainKey, address, symbol, company, decimals, priceKey, nonce })
    if (!(await verifyWalletSignature(ADMIN_WALLET, message, signature, { chainId }))) return fail('Forbidden', 403)

    const [burn] = await pool.execute('DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [nonce, ADMIN_WALLET])
    if (burn.affectedRows === 0) return fail('Invalid or expired nonce', 401)

    if (action === 'edit') {
      if (!company || !priceKey) return fail('company and priceKey are required to edit a stock.')
      const token = await inspectToken(chainKey, address, priceKey)
      if (!(token.usd > 0)) return fail('No price for that price key: Hup could not value trades in it.')
      const changed = await updateStock({ chainKey, address: token.address, company, priceKey, flags: token.flags })
      return changed ? NextResponse.json({ success: true, data: { chainKey, address: token.address, company, priceKey, usd: token.usd, flags: token.flags } }) : fail('No such stock', 404)
    }

    if (action !== 'add') {
      const changed = await setStockEnabled(chainKey, getAddress(address), action === 'enable')
      return changed ? NextResponse.json({ success: true, data: { chainKey, address: getAddress(address), enabled: action === 'enable' } }) : fail('No such stock', 404)
    }

    if (!symbol || !company || !priceKey || !Number.isInteger(decimals)) return fail('symbol, company, decimals and priceKey are required to add a stock.')
    const token = await inspectToken(chainKey, address, priceKey)
    if (token.decimals !== decimals) return fail(`The token has ${token.decimals} decimals, not ${decimals}.`)
    if (!(token.usd > 0)) return fail('No price for that price key: Hup could not value trades in it.')
    if (token.flags.length && body.acknowledge !== true) return fail(`The token shows warning signs (${token.flags.join(', ')}); acknowledge them to list it.`)

    await addStock({ chainKey, address: token.address, symbol, company, decimals, priceKey, flags: token.flags })
    return NextResponse.json({ success: true, data: { ...token, symbol, company, enabled: true } })
  } catch (error) {
    console.error('ADMIN_LAUNCHPAD_PAIRS_ERROR:', error.message)
    return fail('Could not update the stock pairs.', 500)
  }
}
