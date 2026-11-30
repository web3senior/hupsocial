/**
 * @file lib/globeFont.js
 * @description The handwriting the globe scene traces into the sand. next/font self-hosts
 * Caveat, so no viewer's browser asks Google for it; the scene draws on a canvas, which can't
 * wait on CSS, so loadGlobeFont() fetches the face first and hands back its family name.
 */

import { Caveat } from 'next/font/google'

const caveat = Caveat({ subsets: ['latin'], weight: '700', display: 'swap', preload: false })

// How long a globe waits for the font before drawing without the writing
const FONT_TIMEOUT_MS = 2500

let fontPromise = null

/**
 * The family to draw the sand writing in, or null if the font couldn't load in time (the
 * globe then draws without it rather than in some system cursive).
 * @returns {Promise<string|null>}
 */
export function loadGlobeFont() {
  if (!fontPromise) {
    const family = caveat.style.fontFamily
    const load = document.fonts
      .load(`700 96px ${family}`)
      .then((faces) => (faces.length ? family : null))
      .catch(() => null)
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), FONT_TIMEOUT_MS))
    fontPromise = Promise.race([load, timeout]).then((result) => {
      // A slow first load shouldn't cost every later globe its writing
      if (!result) fontPromise = null
      return result
    })
  }
  return fontPromise
}
