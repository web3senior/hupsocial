/**
 * @file components/music/light.js
 * @description Gives an element the colours of a song: --glow and --accent as they are, --label under
 * white words, --ink for words and lines on the page.
 */

import { LIGHTS } from '@/config/music'
import styles from './light.module.scss'

export const lightClass = styles.light

/** @param {number} [songId] Without one, as for a song that is not made yet, the first colours. */
export const lightStyle = (songId = 0) => {
  const { glow, accent } = LIGHTS[songId % LIGHTS.length]
  return { '--glow': glow, '--accent': accent }
}
