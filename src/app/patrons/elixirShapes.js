/**
 * Geometry for the elixir machine. Every solid is a tapered prism seen from one raised angle:
 * `rim` wide at `top`, `foot` wide at `bottom`. Faces count up toward the left and down toward
 * the right. Face 0 looks straight at the viewer, or front left once a square is turned to
 * show its corner.
 */

// From this angle a ring on the ground is a little over half as tall as it is wide.
export const SQUASH = 0.54

const round = (value, places = 1) => Number(value.toFixed(places))

export const toPoints = (corners) => corners.map(([x, y]) => `${round(x)},${round(y)}`).join(' ')

/** Corner k of a ring; corners k and k + 1 bound face k. */
export function corner({ sides = 8, turn = 0 }, y, radius, k) {
  const angle = ((90 + turn + ((k - 0.5) * 360) / sides) * Math.PI) / 180
  return [radius * Math.cos(angle), y + radius * Math.sin(angle) * SQUASH]
}

export const ring = (solid, y, radius) =>
  toPoints(Array.from({ length: solid.sides ?? 8 }, (_, k) => corner(solid, y, radius, k)))

/** A point on face k: `across` from its right edge (0) to its left (1), `down` from rim to foot. */
function onFace(solid, k, across, down) {
  const at = (y, radius) => {
    const [right, left] = [corner(solid, y, radius, k), corner(solid, y, radius, k + 1)]
    return right.map((value, axis) => value + (left[axis] - value) * across)
  }
  const [rim, foot] = [at(solid.top, solid.rim), at(solid.bottom, solid.foot)]
  return rim.map((value, axis) => value + (foot[axis] - value) * down)
}

/** The part of face k between two `across` and two `down` positions; the whole face by default. */
export const facePart = (solid, k, [right, left] = [0, 1], [top, bottom] = [0, 1]) =>
  toPoints([onFace(solid, k, right, top), onFace(solid, k, left, top), onFace(solid, k, left, bottom), onFace(solid, k, right, bottom)])

/** The transform that lays flat artwork on face k: x from its middle, y from its rim downward. */
export function plane(solid, k) {
  const width = (solid.rim + solid.foot) * Math.sin(Math.PI / (solid.sides ?? 8))
  const height = solid.bottom - solid.top
  const [right, left] = [onFace(solid, k, 0, 0.5), onFace(solid, k, 1, 0.5)]
  const [rim, foot] = [onFace(solid, k, 0.5, 0), onFace(solid, k, 0.5, 1)]
  const values = [
    (right[0] - left[0]) / width, (right[1] - left[1]) / width,
    (foot[0] - rim[0]) / height, (foot[1] - rim[1]) / height,
    rim[0], rim[1],
  ]
  return `matrix(${values.map((value) => round(value, 3)).join(' ')})`
}

/** The rippled top of a liquid, one wavelength longer than it looks so it can slide and loop. */
export function crest(half, length, height) {
  const start = -half - length
  const waves = Math.ceil((half - start) / length)
  return `M${start} 0${`q${length / 4} ${-height} ${length / 2} 0t${length / 2} 0`.repeat(waves)}`
}
