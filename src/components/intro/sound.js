/**
 * @file components/intro/sound.js
 * @description Recordings of intros in the browser: fetching one once it is asked for, and making a new
 * one ready to be sent.
 */

import { INTRO_RECORDING_KBPS } from '@/config/intro'
import { encodeMp3 } from '@/lib/mp3Encode'

export const fetchSound = async (url, options) => {
  const response = await fetch(url, options)
  if (!response.ok) {
    const answer = await response.json().catch(() => null)
    throw new Error(answer?.error ?? 'The intro did not load. Try again in a moment')
  }
  return response.blob()
}

/** The same work once, however often it is asked for. A failure is forgotten, so it can be tried again. */
export const once = (work) => {
  let result = null
  return () => {
    result ??= work().catch((error) => {
      result = null
      throw error
    })
    return result
  }
}

/**
 * A part of somebody's recording as an MP3.
 * @param {AudioBuffer} sound As openSound (lib/mp3Encode.js) gives it.
 * @param {number} from In seconds.
 * @param {number} seconds
 */
export const toMp3 = (sound, from, seconds) => encodeMp3(sound, { kbps: INTRO_RECORDING_KBPS, mono: true, from, seconds })
