import { DECKS, PLOTS, heightAt, plotPerks } from './terrain'
import { clearOfWalks } from './miniIslands'
import { beachKit } from './beachModels'

const TAU = Math.PI * 2
const radius = 5.2
const speed = 0.79
const gravity = 9.81
const launchSpeed = 5.7
export const flight = 2 * launchSpeed / gravity

/** Keep the whole pod out of shallow water and clear of all possible
 * docks and treasure sandbars, including ones unlocked after mount. */
export function dolphinRoutes() {
  const perks = PLOTS.map(p => plotPerks(p.id))
  const docks = [...DECKS, ...perks.map(p => p.dock).filter(Boolean)]
  const bars = perks.flatMap(p => p.sandbars)
  const routes = []
  for (const plot of PLOTS) {
    if (plot.id % 2 === 0) continue
    for (let k = 0; k < 32; k++) {
      const angle = Math.atan2(plot.z, plot.x) + 2.4 * k
      const reach = 25 + k % 5
      const x = plot.x + Math.cos(angle) * reach
      const z = plot.z + Math.sin(angle) * reach
      const away = p => Math.hypot(p.x - x, p.z - z)
      if (routes.some(p => away(p) < 27) || bars.some(p => away(p) < p.radius + 8)) continue
      if (!clearOfWalks({ x, z }, docks, 8)) continue
      let deep = true
      for (let j = 0; j < 20 && deep; j++) {
        const a = j * TAU / 20
        deep = heightAt(x + Math.cos(a) * 7, z + Math.sin(a) * 7) < -1.6
      }
      if (!deep) continue
      routes.push({ x, z, angle, phase: (plot.id * 3.8) % 8 })
      break
    }
  }
  return routes
}

/** Travel along a chord while airborne. The jump meets the swimming
 * loop again at sea level, with the nose following the velocity. */
export function dolphinPose(point, route, time, jump, calf = false) {
  const r = calf ? radius + 1.53 : radius
  const a = route.angle + time * speed
  const inFlight = jump >= 0 && jump <= flight
  const middle = inFlight ? a + (flight / 2 - jump) * speed : a
  const side = inFlight ? r * Math.cos(speed * flight / 2) : r
  const along = inFlight ? r * Math.sin(speed * flight / 2) * (2 * jump / flight - 1) : 0
  point.x = route.x + side * Math.cos(middle) - along * Math.sin(middle)
  point.z = route.z + side * Math.sin(middle) + along * Math.cos(middle)
  point.yaw = -middle
  if (inFlight) {
    point.y = jump * (launchSpeed - 0.5 * gravity * jump)
    point.pitch = -Math.atan2(launchSpeed - gravity * jump, r * speed)
  } else {
    const before = jump < 0
    const signed = before ? -jump : jump - flight
    const near = Math.max(0, 1 - signed * 3)
    point.pitch = (before ? -1 : 1) * near * 0.93 + 0.09 * Math.sin(4 * time)
    point.y = (-0.68 + 0.27 * Math.cos(time * 2.5)) * (1 - near * near)
  }
  return point
}

export function dolphinShape() {
  const { put, finish } = beachKit()
  const back = '#457da9'
  const fin = '#315f91'
  const pale = '#cfecf1'
  put('ball', back, 0, 0, 0.22, 0.34, 0.38, 0.94)
  put('ball', pale, 0, -0.164, 0.25, 0.311, 0.248, 0.88)
  put('bud', back, 0, -0.075, 1.09, 0.146, 0.102, 0.36)
  put('bud', pale, 0, -0.132, 1.12, 0.135, 0.072, 0.35)
  put('bud', back, 0, -0.058, -0.59, 0.193, 0.228, 0.74, -0.22)
  put('cone', fin, 0, 0.43, -0.15, 0.165, 0.57, 0.305, -0.49)
  for (const side of [-1, 1]) {
    put('bud', fin, 0.395 * side, -0.17, 0.15, 0.37, 0.064, 0.167, 0, 0.64 * side, -0.41 * side)
    put('bud', fin, 0.218 * side, -0.19, -1.18, 0.358, 0.06, 0.146, 0, 0.45 * side)
    put('bud', '#163345', 0.256 * side, 0.022, 0.802, 0.055)
    put('bud', '#ffffff', 0.294 * side, 0.041, 0.822, 0.019)
  }
  return finish()
}
