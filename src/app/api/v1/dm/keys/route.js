/**
 * @file app/api/v1/dm/keys/route.js
 * @description The public directory of messages keys: the one place a wallet is named. GET reads
 * the key a wallet published; PUT publishes one, with the wallet's signature over it and proof
 * that the publisher holds its private half.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { verifyWalletSignature } from '@/lib/walletSignature'
import { cleanPublicKey, keyBindingMessage, verifyPossession } from '@/lib/dm/dmKeys'
import { DM_SIGNATURE_MAX_AGE_MS } from '@/lib/dm/dmSignature'
import { NO_STORE, dmError, dmOverLimit, dmUnavailable } from '@/lib/dm/dmServer'

export const runtime = 'nodejs'

const LOOKUP_MAX = 50

const serialize = (row) => ({
  address: row.wallet,
  publicKey: row.public_key,
  bindingSignature: row.binding_signature,
  possessionSignature: row.possession_signature,
  chainId: row.chain_id == null ? null : Number(row.chain_id),
  issuedAt: Number(row.issued_at),
})

export async function GET(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const { searchParams } = new URL(request.url)
    const wallets = [...new Set((searchParams.get('addresses') || '').split(',').map((value) => normalizeAddress(value)).filter(isEvmAddress))]
    if (!wallets.length || wallets.length > LOOKUP_MAX) return dmError(`Name between 1 and ${LOOKUP_MAX} wallets`, 400)

    const [rows] = await pool.query('SELECT * FROM dm_keys WHERE wallet IN (?)', [wallets])
    return NextResponse.json({ success: true, keys: rows.map(serialize) }, { headers: NO_STORE })
  } catch (error) {
    console.error('[DM_KEYS_GET_ERROR]:', error)
    return dmError('Could not read messages keys', 500)
  }
}

export async function PUT(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable
    const limited = dmOverLimit('keys', request)
    if (limited) return limited

    const body = await request.json().catch(() => ({}))
    const address = normalizeAddress(body?.address)
    const publicKey = cleanPublicKey(body?.publicKey)
    const issuedAt = Number(body?.issuedAt)
    const { bindingSignature, possessionSignature } = body ?? {}
    const chainId = Number.isSafeInteger(Number(body?.chainId)) && Number(body.chainId) > 0 ? Number(body.chainId) : null

    if (!isEvmAddress(address) || !publicKey || typeof bindingSignature !== 'string' || bindingSignature.length > 20_000 || !Number.isFinite(issuedAt)) {
      return dmError('address, publicKey, issuedAt and both signatures are required', 400)
    }
    if (Math.abs(Date.now() - issuedAt) > DM_SIGNATURE_MAX_AGE_MS) return dmError('This signature has expired, try again', 400)
    if (!verifyPossession({ address, publicKey, signature: possessionSignature })) {
      return dmError('That key was not published by its holder', 401)
    }
    const signed = await verifyWalletSignature(address, keyBindingMessage({ address, publicKey, issuedAt }), bindingSignature, { chainId })
    if (!signed) return dmError('Signature does not match this wallet', 401)

    // A newer binding wins, so a captured request cannot put an older key back
    await pool.execute(
      `INSERT INTO dm_keys (wallet, public_key, binding_signature, possession_signature, chain_id, issued_at) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         public_key = IF(VALUES(issued_at) > issued_at, VALUES(public_key), public_key),
         binding_signature = IF(VALUES(issued_at) > issued_at, VALUES(binding_signature), binding_signature),
         possession_signature = IF(VALUES(issued_at) > issued_at, VALUES(possession_signature), possession_signature),
         chain_id = IF(VALUES(issued_at) > issued_at, VALUES(chain_id), chain_id),
         issued_at = GREATEST(issued_at, VALUES(issued_at))`,
      [address, publicKey, bindingSignature, possessionSignature, chainId, issuedAt]
    )
    const [[row]] = await pool.execute('SELECT * FROM dm_keys WHERE wallet = ? LIMIT 1', [address])
    return NextResponse.json({ success: true, key: serialize(row) }, { headers: NO_STORE })
  } catch (error) {
    console.error('[DM_KEYS_PUT_ERROR]:', error)
    return dmError('Could not publish the messages key', 500)
  }
}
