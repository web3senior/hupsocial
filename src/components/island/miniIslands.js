/** Stable beach dressing. Never consume the shared terrain or digging random streams. */
import { DECKS, PLOTS, PLOT_RADIUS, alongSegment, heightAt, islandProps, miniGround, plotPerks } from './terrain'

const TAU = Math.PI * 2
export const THEMES = [
  { scene: 'surf', accent: '#16c9c1', trim: '#12698c', grass: '#8cc759' },
  { scene: 'juice', accent: '#ff8238', trim: '#ba4934', grass: '#a8cb56' },
  { scene: 'pearl', accent: '#c592ff', trim: '#7054c5', grass: '#70c499' },
  { scene: 'castle', accent: '#ffc540', trim: '#df6138', grass: '#b1c952' },
  { scene: 'hammock', accent: '#ff6392', trim: '#b93267', grass: '#88cc6c' },
  { scene: 'windmill', accent: '#54baff', trim: '#3657a7', grass: '#78bc7a' },
]
export const themeFor = id => THEMES[(id - 1) % THEMES.length]

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const at = (p, angle, r) => ({ x: p.x + Math.cos(angle) * r, z: p.z + Math.sin(angle) * r })
const turnTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)

export function clearOfWalks(point, decks, margin) {
  return decks.every(({ start, end, width }) => alongSegment(point.x, point.z, start, end).distance > width / 2 + margin)
}

// Only the unclaimed islands have a picnic spot on the grass. Leave the centre
// clear for arrivals and keep a straight line from each landing to the centre.
function picnic(plot, walks, sign, first) {
  let best = null
  let score = -Infinity
  const approaches = walks.flatMap(({ start, end }) => [start, end]).filter(p => distance(plot, p) < 11)
  for (let k = 0; k < 48; k++) {
    const point = at(plot, plot.id * 2.4 + TAU * k / 48, first ? 5.85 : 5.35)
    const clearance = Math.min(distance(point, sign) - 1, ...approaches.map(p => alongSegment(point.x, point.z, plot, p).distance))
    const outward = Math.atan2(plot.x, plot.z)
    const inward = turnTo(point, plot)
    const side = Math.abs(Math.sin(inward - outward))
    const quality = clearance + Math.min(miniGround(point.x, point.z).turf, 4) * 0.35 + side * 2.8 + (first ? distance(first, point) * 0.85 : 0)
    if (quality <= score) continue
    score = quality
    const turn = inward + 0.62 * Math.sin(outward - inward)
    best = { ...point, y: heightAt(point.x, point.z), turn, size: first ? 0.96 : 1.15 }
  }
  return best
}

function coast(plot, rocks) {
  const { id } = plot
  const { dock, flag, tv, sign, gems, sandbars } = plotPerks(id)
  const walks = dock ? [...DECKS, dock] : DECKS
  const board = at(plot, sign, 7)
  const obstacles = [flag, tv, board, ...rocks.filter(p => distance(plot, p) < 20)]
  const scene = picnic(plot, walks, board)
  const cabana = picnic(plot, walks, board, scene)
  // Place the ball in front of the loungers, with room for a run-up.
  const ball = at(cabana, Math.PI / 2 - cabana.turn, 2.85)
  const spots = []
  const reefs = []
  // Sample the real irregular shore, favouring the broad spits for trees.
  const candidates = []
  for (let k = 0; k < 88; k++) {
    const angle = id * 2.399 + TAU * k / 88
    const radius = PLOT_RADIUS + 1.15
    const base = at(plot, angle, radius)
    const { inland } = miniGround(base.x, base.z)
    const point = at(plot, angle, radius + Math.max(0, inland - 1.6) * 0.5)
    if (inland > 0.72 && clearOfWalks(point, walks, 1.65) &&
        obstacles.every(o => distance(point, o) > 2.1) && gems.every(o => distance(point, o) > 0.85)) {
      candidates.push({ ...point, angle, inland, rank: inland + 0.45 * Math.sin(k * 23 + id) })
    }
    // A little fan coral just offshore. Keep it submerged even at the tips.
    const tip = at(plot, angle, radius + inland + 3.65)
    const bed = heightAt(tip.x, tip.z)
    if (reefs.length < 5 && bed < -0.85 && bed > -2.35 && clearOfWalks(tip, walks, 1.6) &&
        sandbars.every(p => distance(tip, p) > p.radius + 1.8) && reefs.every(p => distance(p, tip) > 12)) {
      reefs.push({ ...tip, y: bed - 0.12, size: Math.min(1.3, -bed * 0.92), turn: turnTo(tip, plot) })
    }
  }
  candidates.sort((a, b) => b.rank - a.rank)
  for (const point of candidates) {
    if (spots.length === 9) break
    if (spots.some(p => distance(point, p) < (spots.length < 3 ? 5.1 : 2.4))) continue
    const j = spots.length
    const size = 0.75 + 0.24 * Math.sin(id * 1.3 + j * 2.2)
    spots.push({ x: point.x, z: point.z, y: heightAt(point.x, point.z), turn: turnTo(plot, point), size })
  }
  const lawn = { x: plot.x, z: plot.z, y: plot.y, turn: turnTo(plot, scene), size: 1 }
  return { id, theme: themeFor(id), spots, reefs, scene, cabana, ball, lawn, board: { ...board, y: heightAt(board.x, board.z), turn: turnTo(board, plot) + Math.PI } }
}

let layout
export function miniIslands() {
  if (!layout) {
    const rocks = islandProps().shoreRocks
    layout = PLOTS.map(plot => coast(plot, rocks))
  }
  return layout
}
