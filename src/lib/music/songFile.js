/**
 * @file lib/music/songFile.js
 * @description Makes the file somebody picked ready to be sent to Hup: an MP3 goes as it is, and whatever
 * else the browser can play becomes one first. In the browser only.
 */

import { UPLOAD_KBPS, UPLOAD_MAX_BYTES, UPLOAD_SOURCE_MAX_BYTES } from '@/config/music'
import { readMp3 } from '@/lib/mp3'
import { encodeMp3, openSound } from '@/lib/mp3Encode'
import { lengthProblem } from '@/lib/music/rules'

const UNREADABLE = 'Your browser cannot read that file. Save it as an MP3 and pick it again.'

const refuse = (problem) => {
  throw new Error(problem)
}

/** How long a file plays, from its first bytes alone. Not a finite number when the browser cannot tell. */
const lengthOfFile = (file) =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const player = new Audio()
    player.onloadedmetadata = player.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(player.duration)
    }
    player.preload = 'metadata'
    player.src = url
  })

const requireLength = (seconds) => {
  const problem = lengthProblem(seconds)
  if (problem) refuse(problem)
}

/** What a file is called, as the start of a title: "my_song (final).wav" is "my song (final)". */
export const titleOf = (name) => name.replace(/\.[^.]+$/, '').replaceAll('_', ' ').trim()

/**
 * Throws with what is wrong with the file, for the person who picked it.
 * @param {File} file
 * @param {{ onProgress?: (share: number) => void, signal?: AbortSignal }} [options] `onProgress` hears how much
 *   of it is an MP3 by now, 0 to 1, when it has to be made into one.
 * @returns {Promise<{ file: Blob, seconds: number }>}
 */
export const prepareSong = async (file, { onProgress, signal } = {}) => {
  if (file.size > UPLOAD_SOURCE_MAX_BYTES) refuse('That file is too large. Save it as an MP3 and pick it again.')
  const bytes = await file.arrayBuffer().catch(() => refuse('That file could not be opened. Pick it again.'))
  const isSmall = bytes.byteLength <= UPLOAD_MAX_BYTES
  const mp3 = isSmall ? readMp3(new Uint8Array(bytes)) : null
  if (mp3) {
    requireLength(mp3.seconds)
    return { file: new Blob([bytes], { type: 'audio/mpeg' }), seconds: mp3.seconds }
  }

  // Asked before it is opened: hours of sound would not fit into the memory of the page
  const length = await lengthOfFile(file)
  if (Number.isFinite(length)) requireLength(length)
  else if (!isSmall) refuse(UNREADABLE)
  const sound = await openSound(bytes).catch(() => refuse(UNREADABLE))
  requireLength(sound.duration)
  return { file: await encodeMp3(sound, { kbps: UPLOAD_KBPS, onProgress, signal }), seconds: sound.duration }
}
