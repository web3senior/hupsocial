/**
 * @file app/api/v1/dm/vault/route.js
 * @description A wallet's sealed contacts list. It is filed under an address derived from the
 * wallet's messages key, which nobody else can compute, so being able to sign as that address is
 * the whole authorization: there is no owner argument and no session, and neither may be added.
 */

import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { DM_VAULT_MAX_CHARS, KEY_ADDRESS_PATTERN } from '@/lib/dm/dmSignature'
import { NO_STORE, dmError, dmOverLimit, dmUnavailable, positiveId, verifyDmAction } from '@/lib/dm/dmServer'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const owner = (new URL(request.url).searchParams.get('owner') || '').toLowerCase()
    if (!KEY_ADDRESS_PATTERN.test(owner)) return dmError('owner is required', 400)

    const [[row]] = await pool.execute('SELECT ciphertext, version FROM dm_vaults WHERE owner_key = ? LIMIT 1', [owner])
    return NextResponse.json({ success: true, ciphertext: row?.ciphertext ?? null, version: Number(row?.version) || 0 }, { headers: NO_STORE })
  } catch (error) {
    console.error('[DM_VAULT_GET_ERROR]:', error)
    return dmError('Could not load your contacts', 500)
  }
}

export async function PUT(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const body = await request.json().catch(() => ({}))
    const ciphertext = typeof body?.ciphertext === 'string' ? body.ciphertext : ''
    const version = positiveId(body?.version)
    if (!ciphertext || ciphertext.length > DM_VAULT_MAX_CHARS || !version) return dmError('ciphertext and version are required', 400)

    const owner = verifyDmAction({
      action: 'vault',
      fields: [version, createHash('sha256').update(ciphertext).digest('hex')],
      issuedAt: body?.issuedAt,
      signature: body?.signature,
      signer: body?.owner,
    })
    if (!owner) return dmError('The contacts list is not signed by its own key', 401)
    const limited = dmOverLimit('vault', request, owner)
    if (limited) return limited

    // Only ever forward: a save made from a stale copy loses, and its device merges and tries again
    const [result] = await pool.execute(
      `INSERT INTO dm_vaults (owner_key, ciphertext, version) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE ciphertext = IF(VALUES(version) > version, VALUES(ciphertext), ciphertext), version = GREATEST(version, VALUES(version))`,
      [owner, ciphertext, version]
    )
    const [[row]] = await pool.execute('SELECT ciphertext, version FROM dm_vaults WHERE owner_key = ? LIMIT 1', [owner])
    if (row.ciphertext !== ciphertext) {
      return NextResponse.json({ success: false, error: 'A newer contacts list was saved from another device', version: Number(row.version) }, { status: 409, headers: NO_STORE })
    }
    return NextResponse.json({ success: true, version: Number(row.version), changed: result.affectedRows > 0 }, { headers: NO_STORE })
  } catch (error) {
    console.error('[DM_VAULT_PUT_ERROR]:', error)
    return dmError('Could not save your contacts', 500)
  }
}
