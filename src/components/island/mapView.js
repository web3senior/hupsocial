import { VOLCANO } from './terrain'

// Look inland from the arrival beach. A little extra space to the east keeps the
// pool and the cave on either side of the summit, even on a portrait screen.
export function mapView(aspect, overview) {
  const width = Math.max(0.35, aspect)
  if (overview) {
    // Keep north up. Widen the lens on phones so even Skull Cove fits without
    // retreating so far that the distant islands disappear into the sea fog.
    const distance = Math.max(420, 220 / width)
    const slope = Math.max(0.58, 205 / (distance * width))
    return {
      target: [12, 0, 0],
      position: [12, distance * 0.96, distance * 0.28],
      fov: 2 * Math.atan(slope) * 180 / Math.PI,
    }
  }
  const distance = Math.max(93, 74 / width)
  const x = VOLCANO.x + 3
  return {
    target: [x, 10.5, 6],
    position: [x, 10.5 + distance * 0.52, 6 + distance * 0.854],
    fov: 42,
  }
}
