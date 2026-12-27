/**
 * @file api/v1/users/intro/route.js
 * @description A wallet's talking intro. POST puts a new one on its profile or takes it off, with a
 * signed message (EOA or smart account through ERC-1271): a form with the request as `claim` and, for
 * an intro in one's own voice, the MP3 as `recording`. Profiles carry the intro as `intro`, so there
 * is nothing to read here.
 */

import { NextResponse } from 'next/server'
import { INTRO_RECORDING_MAX_BYTES } from '@/config/intro'
import pool from '@/lib/db'
import { IntroError } from '@/lib/intro/claim'
import { saveIntro } from '@/lib/intro/server'
import { moderateContent } from '@/lib/moderation'
import { deleteStorageAsset, hostedStorageConfigured, putHostedObject } from '@/lib/postStorageServer'
import { readPremium } from '@/lib/premiumServer'
import { secondsToWait } from '@/lib/requestLimits'
import { verifyWalletSignature } from '@/lib/walletSignature'

export const runtime = 'nodejs'
// A voice of Hup's own is made and stored while the wallet waits
export const maxDuration = 90

const headers = { 'Cache-Control': 'private, no-store' }
// The recording and the words around it
const LARGEST_REQUEST = INTRO_RECORDING_MAX_BYTES + 32_000
// Saving words that were not listened to first costs Hup a reading
const CAPS = { perMinute: 6, perDay: 40 }

const store = (sound) => {
  if (!hostedStorageConfigured()) throw new IntroError('Recordings cannot be kept on this deployment yet', 503)
  return putHostedObject(sound, 'intro.mp3', 'audio/mpeg')
}

export async function POST(request) {
  try {
    if (Number(request.headers.get('content-length')) > LARGEST_REQUEST) throw new IntroError('That recording is too large', 413)
    if (secondsToWait(request, 'intro-save', CAPS) > 0) throw new IntroError('That is a lot of changes. Wait a little and save again', 429)
    const form = await request.formData().catch(() => null)
    const file = form?.get('recording')
    let body = null
    try {
      body = JSON.parse(form?.get('claim'))
    } catch {
      throw new IntroError('A signed request is required')
    }

    const intro = await saveIntro(pool, body, file instanceof Blob ? Buffer.from(await file.arrayBuffer()) : null, {
      verifySignature: verifyWalletSignature,
      moderate: moderateContent,
      readPremium,
      store,
      discard: deleteStorageAsset,
    })
    return NextResponse.json({ success: true, data: intro }, { headers })
  } catch (error) {
    if (!(error instanceof IntroError)) console.error('[INTRO_SAVE_ERROR]:', error.message)
    return NextResponse.json(
      { success: false, error: error instanceof IntroError ? error.message : 'Could not save your intro' },
      { status: error instanceof IntroError ? error.status : 500, headers },
    )
  }
}
