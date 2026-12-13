/**
 * @file components/island/visitor.js
 * @description Where the person playing is standing, for scenery that reacts to them (the swamp's
 * reptiles, the ducks, the seals). The walker is the scene object named `visitor`; looking it up
 * walks the whole scene, so the object is kept and only looked for again, at most once a second,
 * while it is missing (before the walker mounts, or in map mode).
 */

const found = { object: null, lookedAt: -Infinity }

/**
 * The visitor's world position, or null when there is no walker.
 * @param {import('three').Scene} scene
 * @param {number} time The frame clock, in seconds
 * @returns {import('three').Vector3|null}
 */
export const visitorPosition = (scene, time) => {
  const stale = !found.object || !found.object.parent
  if (stale && Math.abs(time - found.lookedAt) >= 1) {
    found.lookedAt = time
    found.object = scene.getObjectByName('visitor') ?? null
  }
  return found.object?.parent ? found.object.position : null
}

/** Ground distance from the visitor to (x, z), or Infinity when there is no walker. */
export const visitorDistance = (visitor, x, z) => (visitor ? Math.hypot(visitor.x - x, visitor.z - z) : Infinity)
