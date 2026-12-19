/**
 * One stride is a full turn, starting when the left heel lands. The
 * pelvis follows a smooth path. Each knee solves for a moving ankle
 * target so changing the supporting foot never jolts the upper body.
 */
import { MathUtils } from 'three'

const { clamp, damp, lerp, smoothstep } = MathUtils
const TAU = 2 * Math.PI
export const WALK_SPEED = 4.2
const SNAP = 12

// Presence sends positions roughly ten times a second. A critically damped
// spring carries velocity across packets without extrapolating past a stop.
// Return the distance actually drawn, excluding map trips and server resets.
export function followWalker(p, target, delta) {
  const dx = target.x - p.x
  const dz = target.z - p.z
  if (dx * dx + dz * dz > SNAP * SNAP) {
    Object.assign(p, { x: target.x, y: target.y, z: target.z, f: target.f, vx: 0, vz: 0 })
    return 0
  }
  const rate = 18
  const decay = Math.exp(-rate * delta)
  const ax = (p.vx ?? 0) - rate * dx
  const az = (p.vz ?? 0) - rate * dz
  const x = target.x + (ax * delta - dx) * decay
  const z = target.z + (az * delta - dz) * decay
  const distance = Math.hypot(x - p.x, z - p.z)
  p.vx = (rate * dx + ax * (1 - rate * delta)) * decay
  p.vz = (rate * dz + az * (1 - rate * delta)) * decay
  p.x = x
  p.z = z
  p.y = damp(p.y, target.y, 9, delta)
  const turn = target.f - p.f
  p.f += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * delta))
  return distance
}

// Use measured travel so a blocked walker stops stepping. Ease the cadence
// separately from the weight of the pose to finish the last step on release.
export function advanceStride(stride, distance, delta, swimming, size = 1) {
  const dt = Math.min(delta, 0.1)
  if (dt <= 0) return
  const speed = distance / dt
  const previous = stride.speed ?? 0
  stride.speed = damp(previous, speed, 10, dt)
  const average = (previous + stride.speed) / 2
  // A stroll uses smaller steps. Keep the walk and sprint on one continuous
  // phase as both the length and the frequency of the steps change.
  const brisk = smoothstep(average, 1.3, WALK_SPEED)
  const moving = speed > 0.12
  const amount = swimming ? 1 : lerp(0.7, 1, brisk)
  stride.amount = damp(stride.amount, moving ? amount : 0, moving ? 14 : 10, dt)
  const run = smoothstep(stride.speed, WALK_SPEED * 1.15, WALK_SPEED * 1.95)
  stride.run = damp(stride.run ?? 0, run, 14, dt)
  const walk = lerp(5.6, 8, brisk) * Math.min(1, average / 1.3)
  const pace = swimming ? average * 2.2 : lerp(walk, 11.6, stride.run)
  stride.phase += dt * pace / size
}

// Constant backward speed while planted. During recovery a cubic brings
// the foot forward with matching position and velocity at both ends.
function footTravel(t, stance) {
  if (t <= stance) return 1 - 2 * t / stance
  const u = (t - stance) / (1 - stance)
  const tangent = -2 * (1 - stance) / stance
  return -1 + 2 * u * u * (3 - 2 * u) + tangent * u * (1 - u) * (1 - 2 * u)
}

function stepLeg(leg, pelvis, phase, weight, run, lean, drop, spread, swim, kick) {
  const { side, thigh, knee, ankle, sole } = leg
  const { y: yaw, z: roll } = pelvis.rotation
  const t = phase / TAU - Math.floor(phase / TAU)
  const stance = lerp(0.54, 0.37, run)
  const recovery = Math.max(0, (t - stance) / (1 - stance))
  const easy = Math.max(0, -side * lean)
  // The foot travels a little farther behind the hip than ahead of it.
  const reach = (footTravel(t, stance) * lerp(0.39, 0.35, run) - 0.05) * weight + easy * 0.045
  const clearance = 1.45 - recovery + 0.65 * run * recovery ** 3
  const lift = Math.sin(Math.PI * recovery) ** 2 * clearance * lerp(0.082, 0.26, run) * weight

  // Roll off the heel, over the ball and up onto the toes. Preserve the
  // height of the pivot on both a short bare foot and a longer shoe.
  const land = 1 - smoothstep(t, 0, stance * 0.22) + smoothstep(recovery, 0.68, 0.96)
  const push = smoothstep(t, stance * lerp(0.74, 0.6, run), stance + 0.055) * (1 - smoothstep(recovery, 0.17, 0.76))
  const pitch = (lerp(0.61, 0.95, run) * push - 0.17 * land) * weight + 0.06 * easy
  const pivot = pitch < 0 ? sole.min.z : sole.max.z
  const rise = lift + pivot * Math.sin(pitch) + sole.min.y * (1 - Math.cos(pitch))

  // Two-link inverse kinematics in the plane of travel. The ankle pivot
  // sits just behind the shin, so account for its resting angle as well.
  const upper = -knee.position.y
  const lower = Math.hypot(ankle.position.y, ankle.position.z)
  const offset = Math.atan2(-ankle.position.z, -ankle.position.y)
  const out = side * spread - (pelvis.position.x + reach * Math.sin(yaw)) / (upper + lower)
  const down = (upper - ankle.position.y - drop - rise + thigh.position.x * Math.sin(roll) + knee.position.x * Math.sin(out)) / Math.cos(out)
  const cosKnee = (down * down + reach * reach - upper * upper - lower * lower) / (2 * upper * lower)
  // Ease into full extension instead of snapping the knee straight when
  // a long running stride briefly takes the target beyond the leg's reach.
  const limit = cosKnee > 0.96 ? 0.992 - 0.032 * Math.exp((0.96 - cosKnee) / 0.032) : cosKnee
  const bend = Math.acos(clamp(limit, -1, 1))
  const swing = -Math.atan2(reach, down) - Math.atan2(lower * Math.sin(bend), upper + lower * Math.cos(bend))
  thigh.rotation.set(lerp(swing, kick, swim), 0, out - roll, 'ZXY')
  knee.rotation.x = (bend - offset) * (1 - swim)
  ankle.rotation.set(lerp(pitch - swing - bend + offset, 0.75 + kick * 0.3, swim), side * 0.08 * (1 - swim) - yaw, -out, 'XZY')
}

/** Base locomotion shared by the player, remote people and island regulars. */
export function poseGait({ root, rig }, { phase, amount, run = 0, time, swim = 0, lie = 0, row = 0 }) {
  const { legs, pelvis, torso, flow, woman } = rig
  const dry = 1 - swim
  const weight = amount * dry
  const idle = (1 - amount) * dry
  const lean = Math.tanh(Math.sin(time * 0.15) * 3) * idle
  const shift = Math.sin(phase - 0.12)
  const sway = -shift * weight * (woman ? 0.027 : 0.019) * (1 - run * 0.55)
  const roll = (-shift * weight + lean) * (woman ? 0.061 : 0.039)
  const yaw = Math.cos(phase - 0.08) * weight * (woman ? 0.115 : 0.095)
  const spread = (woman ? 0.008 : 0.044) * idle + (woman ? -0.008 : 0.015) * weight
  const walkDrop = 0.046 + 0.023 * Math.cos(2 * phase - 0.73)
  const runDrop = 0.062 + 0.048 * Math.cos(2 * phase - 1.4)
  const drop = lerp(walkDrop, runDrop, run) * weight + 0.003 * idle + Math.abs(lean) * 0.005
  root.position.y = -drop * root.scale.y * (1 - lie) * (1 - row)
  root.rotation.y = 0
  pelvis.position.x = sway * (1 - lie) * (1 - row)
  pelvis.rotation.set(0, yaw, roll)
  for (let i = 0; i < legs.length; i++) {
    const kick = Math.sin((amount > 0.05 ? phase * 2.6 : time * 3) + i * Math.PI) * (0.12 + 0.25 * amount)
    stepLeg(legs[i], pelvis, phase + i * Math.PI, weight, run, lean, drop, spread, swim, kick)
  }

  // The chest counter-rotates a little later, with a deeper forward lean
  // on a run. Keep the hair trailing the shoulders.
  const turn = Math.cos(phase - 0.24) * weight
  torso.rotation.set(weight * (0.042 + run * 0.14), -yaw - turn * (0.085 + run * 0.08), -roll * 0.72)
  flow.rotation.set(0.06 + Math.cos(2 * phase - 0.9) * 0.065 * weight + swim * 0.7, 0, turn * 0.065)
}
