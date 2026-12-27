/**
 * @file lib/music/http.js
 * @description What the music routes share: who is asking, one JSON envelope, and the outside world a
 * song is made with. The sign-in is the one chat, Apps and Stocks use, so a wallet signs once for all
 * of them. Server-only.
 */

import { NextResponse } from 'next/server'
import { PICTURE_MAX_BYTES } from '@/config/music'
import { isWalletAddress, normalizeAddress } from '@/lib/address'
import { chatAddressFromRequest } from '@/lib/chatSession'
import pool from '@/lib/db'
import { moderateContent, moderateImages } from '@/lib/moderation'
import { MusicError } from '@/lib/music/error'
import { makeSong } from '@/lib/music/server'
import { askForSong, checkOriginal, fetchSong, orderSong } from '@/lib/music/studio'
import { PaymentError } from '@/lib/onchainPayment'
import { deleteStorageAsset, hostedStorageConfigured, putHostedObject } from '@/lib/postStorageServer'

const PRIVATE = { 'Cache-Control': 'private, no-store' }
/** For lists everyone sees alike. */
export const PUBLIC = { 'Cache-Control': 'public, max-age=0, s-maxage=20, stale-while-revalidate=60' }

/**
 * The wallet whose music is asked for with ?owner=: null when everybody's is, and false when what was
 * given is no wallet, which has no music rather than everybody's.
 */
export const readOwner = (query) => {
  const owner = query.get('owner')
  if (!owner) return null
  return isWalletAddress(owner) && owner
}

export const ok = (data, headers = PRIVATE) => NextResponse.json({ success: true, data }, { headers })

/**
 * @param {unknown} error
 * @param {string} tag Log tag for an unexpected failure.
 */
export const failFrom = (error, tag) => {
  const isKnown = error instanceof MusicError || error instanceof PaymentError
  if (!isKnown) console.error(`[MUSIC_${tag}]:`, error?.message ?? error)
  return NextResponse.json(
    { success: false, error: isKnown ? error.message : 'Something went wrong. Try again in a moment', ...(isKnown && error.problems && { problems: error.problems }) },
    { status: isKnown ? error.status : 500, headers: PRIVATE },
  )
}

export const readBody = (request) => request.json().catch(() => null)

/** The signed-in wallet, or a refusal. */
export const requireWallet = (request) => {
  const address = chatAddressFromRequest(request)
  if (!address) throw new MusicError('Sign in first', 401)
  return normalizeAddress(address)
}

/** Refuses the first thing a form got wrong. */
export const requireValues = ({ values, problems }) => {
  if (problems) throw new MusicError(Object.values(problems)[0], 400, problems)
  return values
}

/** Refuses words Hup does not publish, real musicians, and other people's lyrics. */
export const checkWords = async (text, { original = true } = {}) => {
  const [verdict] = await Promise.all([moderateContent({ elements: [{ type: 'text', data: { text } }] }), original && checkOriginal(text)])
  if (verdict?.flagged || verdict?.blocked) throw new MusicError('Hup cannot publish these words. Change them and try again', 422)
}

export const checkPicture = async (picture) => {
  const verdict = picture && (await moderateImages([picture]))
  if (!verdict) return
  if (verdict.unreadable.length) throw new MusicError(`That picture could not be opened. Use a PNG, JPEG or WebP of up to ${PICTURE_MAX_BYTES / 1024 / 1024} MB`, 422, { picture: 'That picture could not be opened.' })
  if (verdict.rejected) throw new MusicError('Hup cannot publish this picture. Pick another one', 422, { picture: 'Hup cannot publish this picture.' })
}

export const requireStorage = () => {
  if (!hostedStorageConfigured()) throw new MusicError('Songs cannot be kept on this Hup yet', 503)
}

export const store = (song) => putHostedObject(song, 'song.mp3', 'audio/mpeg')
export const discard = deleteStorageAsset

/** Makes a started song with the real music model and the real storage. */
export const make = (id) => makeSong(pool, id, { order: orderSong, ask: askForSong, fetchSong, store, discard })
