/**
 * @file components/island/islandFont.js
 * @description The handwriting traced into Hup Island's sand ("hup.social" on the beach). next/font
 * self-hosts Caveat, so no viewer's browser asks Google for it; the scene draws on a canvas, which
 * can't wait on CSS, so loadIslandFont() fetches the face first and hands back its family name.
 */

import { Caveat } from 'next/font/google'

const caveat = Caveat({ subsets: ['latin'], weight: '700', display: 'swap', preload: false })

// How long the island waits for the font before drawing without the writing
const FONT_TIMEOUT_MS = 2500

let fontPromise = null

/**
 * The family to draw the sand writing in, or null if the font couldn't load in time (the
 * island then draws without it rather than in some system cursive).
 * @returns {Promise<string|null>}
 */
export function loadIslandFont() {
  if (!fontPromise) {
    const family = caveat.style.fontFamily
    const load = document.fonts
      .load(`700 96px ${family}`)
      .then((faces) => (faces.length ? family : null))
      .catch(() => null)
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), FONT_TIMEOUT_MS))
    fontPromise = Promise.race([load, timeout]).then((result) => {
      // A slow first load shouldn't cost every later visit its writing
      if (!result) fontPromise = null
      return result
    })
  }
  return fontPromise
}
