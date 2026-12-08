/**
 * @file components/island/season.js
 * @description The season or holiday on the island's look, shared the way daylight.js shares the
 * hour: SeasonScene sets the theme's goal (setSeason), DayNight eases toward it each frame
 * (stepSeason) and lays its tint over the light, fog, sky and sea (tintLook), and every material
 * that can whiten under snow reads SEASON_UNIFORMS.uSnow: the land (Scenery) and toon materials
 * made with `snow` (toon.js). A theme coming or going fades in over a few seconds.
 */

import * as THREE from 'three'

/** How much snow lies, 0 to 1, shared by every material that shows it. */
export const SEASON_UNIFORMS = {
  uSnow: { value: 0 },
}

const WHITE = new THREE.Color('#ffffff')
const goal = { snow: 0, tint: WHITE.clone(), tintAmount: 0 }
const shown = { tint: WHITE.clone(), tintAmount: 0 }
const scratch = new THREE.Color()

// How strongly the tint reaches each part of the look: the sea only half, so it stays sea-coloured
const REACH = { top: 1, horizon: 1, fog: 1, hemiSky: 1, hemiGround: 0.8, light: 0.9, water: 0.5, deep: 0.5, foam: 0.3 }

/** Sets the look a theme's settings (config/islandThemes.js) ask for; null for the island's own. */
export function setSeason(config) {
  goal.snow = config?.snowCover ?? 0
  goal.tint.set(config?.tint ?? '#ffffff')
  goal.tintAmount = config?.tintAmount ?? 0
}

/** Eases the shown look toward the goal; called once a frame. */
export function stepSeason(delta) {
  const k = Math.min(1, delta * 0.7)
  SEASON_UNIFORMS.uSnow.value += (goal.snow - SEASON_UNIFORMS.uSnow.value) * k
  shown.tint.lerp(goal.tint, k)
  shown.tintAmount += (goal.tintAmount - shown.tintAmount) * k
}

/**
 * Lays the season over a look (daylight.js's lookAt output), in place: each colour moves toward
 * itself filtered through the tint, and snow on the ground lightens the light bounced up from it.
 */
export function tintLook(look) {
  const amount = shown.tintAmount
  if (amount > 0.001) {
    for (const [name, reach] of Object.entries(REACH)) {
      scratch.copy(look[name]).multiply(shown.tint)
      look[name].lerp(scratch, amount * reach)
    }
  }
  const snow = SEASON_UNIFORMS.uSnow.value
  if (snow > 0.001) look.hemiGround.lerp(WHITE, snow * 0.35)
  return look
}
