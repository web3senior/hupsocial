/** Shared joint transforms for players' pets, the shop pen and the adoption preview. */
import { MathUtils } from 'three'

const { damp, clamp, smoothstep } = MathUtils

/**
 * Poses a pet for one frame. `act` is what the server says it's doing, `speed` how fast it's
 * really going (metres a second), `s` its running state (gait phase and how far into each pose).
 * Each pet has independent transforms, even when two share the same model.
 */
export function posePet(rig, dims, { act, speed, joy, time, delta, s, lookYaw, carrying }) {
  const { hips, head, eyes, tail, legs, carry } = rig
  if (!hips || !head || !eyes || !tail || !legs?.length) return
  const { hipsY, seal, legLength, toShoulders } = dims
  const neckY = dims.neck[1]
  const ease = (key, on, rate = 6) => {
    s[key] = damp(s[key] ?? 0, on ? 1 : 0, rate, delta)
    return s[key]
  }
  const sit = ease('sit', act === 'sit' || act === 'listen' || act === 'bark')
  const beg = ease('beg', act === 'beg')
  const lie = ease('lie', act === 'lie' || act === 'sleep' || act === 'roll', 4)
  const sleep = ease('sleep', act === 'sleep', 2)
  const dig = ease('dig', act === 'dig')
  const nose = ease('nose', act === 'sniff' || act === 'eat' || act === 'dig')
  const roll = ease('roll', act === 'roll', 3)
  const tilt = ease('tilt', act === 'listen', 5)

  // The gait: steps quicken with speed; a gallop past a trot
  const moving = Math.min(1, speed / 1.2)
  const gallop = smoothstep(speed, 5.5, 8)
  s.phase = (s.phase ?? 0) + delta * (5 + speed * 1.6) * Math.min(1, speed * 2)
  const swing = (0.35 + 0.25 * gallop) * moving

  // The body: the hip pivot drops to sit, beg or lie, and tips up to sit and beg (- is nose up)
  const bounce = Math.abs(Math.sin(s.phase)) * 0.03 * moving * (1 + gallop * 2)
  // Keep the chest above the ground and the front paws planted, even for a dachshund.
  const drop = Math.max(0, hipsY - neckY * 1.2)
  const pitch = Math.asin(Math.min(1, drop / toShoulders)) * sit
  const rest = Math.min(1, sit + beg + lie)
  hips.position.y = hipsY - drop * rest + bounce
  hips.rotation.x = -pitch - 1.05 * beg + 0.22 * dig + Math.sin(s.phase * 2) * 0.06 * gallop
  if (seal) {
    // A seal galumphs: its body humps up and down along its length as it hauls itself forward
    hips.rotation.x = Math.sin(s.phase) * 0.16 * moving - 0.1 * sit - 0.19 * beg
    hips.position.y += Math.max(0, Math.sin(s.phase)) * 0.05 * moving
  }
  // Tuck the chin and lift the shoulders as the pet rolls onto its back.
  hips.rotation.z = roll * Math.PI * 0.5 * (1 - Math.cos(time * 2.4))
  const upsideDown = (1 - Math.cos(hips.rotation.z)) / 2
  hips.position.y += (seal ? 0.14 : 0.18) * upsideDown + 0.034 * Math.sin(hips.rotation.z)
  // Breathing, slower asleep
  hips.scale.setScalar(1 + Math.sin(time * (sleep > 0.5 ? 1.4 : 3)) * 0.012)
  // A spin: round and round on the spot, then settling on the nearest whole turn
  s.spin = act === 'spin' ? (s.spin ?? 0) + delta * 9 : damp(s.spin ?? 0, Math.round((s.spin ?? 0) / (Math.PI * 2)) * Math.PI * 2, 6, delta)

  // Legs: diagonal pairs at a walk and trot, front and back pairs together at a gallop
  const tuck = Math.acos(clamp((hipsY - drop - 0.05) / legLength, 0, 1))
  dims.legRoots.forEach(({ front, side }, i) => {
    const group = legs[i]
    if (seal) {
      group.rotation.y = side * (0.76 + Math.sin(time * 2.8) * 0.06) * (1 - roll)
      group.rotation.x = (Math.sin(s.phase) * 0.6 - 0.2) * moving - 0.25 * beg
      return
    }
    const pair = front ? 0 : Math.PI
    const offset = gallop > 0.5 ? (front ? 0 : Math.PI * 0.6) + (side > 0 ? 0.25 : 0) : (side > 0 ? Math.PI : 0) + pair
    let angle = Math.sin(s.phase + offset) * swing
    // Sitting: front legs straight down (against the body's tip), hind legs folded forward
    angle += front ? pitch : pitch - tuck * sit
    // Begging: front paws held up and forward, hind legs folded under
    angle += front ? 0.35 * beg : (1.05 - tuck) * beg
    // Lying: front legs stretched ahead, hind legs tucked forward along the ground
    angle -= tuck * lie * (1 - Math.max(sit, beg))
    // Digging: the front paws paddle fast in turn
    if (front) angle += dig * (Math.sin(time * 16 + i * Math.PI) * 0.6 - 0.35)
    group.rotation.x = angle
    // Rolled over, legs paddle in the air
    group.rotation.z = roll * Math.sin(time * 5 + i) * 0.3
  })

  // Head: down to sniff, eat or dig; resting on the paws asleep; up and barking; on one side to listen
  const bark = act === 'bark' ? Math.max(0, Math.sin(time * 11)) : 0
  const lift = seal ? 0 : pitch * 0.78 + 0.8 * beg
  head.rotation.x = lift + 0.75 * nose + 0.35 * sleep * lie - 0.3 * bark + (act === 'eat' ? Math.sin(time * 9) * 0.12 : 0) + (act === 'sniff' ? Math.sin(time * 14) * 0.05 : 0)
  head.rotation.y = damp(head.rotation.y, lookYaw * (1 - sleep), 5, delta)
  head.rotation.z = 0.38 * tilt + Math.sin(time * 1.6) * 0.045 * (1 - sleep) * (1 - moving)
  head.position.y = neckY - 0.12 * sleep * lie - neckY * upsideDown
  // Closing around the eye centre leaves a slim dark line when asleep.
  const blink = Math.abs((time + (eyes.id % 17) * 0.1) % 4.1 - 2.6)
  eyes.scale.y = 0.06 + 0.94 * smoothstep(blink, 0.015, 0.105) * (1 - sleep)

  // Tail: up and wagging as happily as it feels; low and still asleep
  const wag = (0.25 + 0.6 * joy) * (1 - sleep)
  tail.rotation.y = seal ? Math.sin(time * 3) * wag * 0.28 : Math.sin(time * (5 + joy * 6)) * wag + (act === 'spin' ? 0.6 : 0)
  tail.rotation.x = seal ? 0.06 + Math.sin(time * 4) * wag * 0.09 : 0.1 - 0.3 * moving - 0.45 * sleep + pitch + beg

  carry.visible = Boolean(carrying)
}

// Every new selection starts with a three-quarter view. The preview has its
// own clock so changing pets or pausing never skips ahead to a trick.
const STAGE_ACTS = ['stand', 'listen', 'stand', 'sit', 'beg', 'stand', 'turn', 'lie', 'roll', 'sit', 'bark']
const STAGE_BEAT = 2.8
export const PET_PREVIEW_DURATION = STAGE_ACTS.length * STAGE_BEAT
export const PET_PREVIEW_CAMERA = { position: [0, 1.23, 3.65], fov: 22 }

export function petPreviewFrame(dims) {
  return {
    scale: dims.seal ? 1.18 : Math.min(1.23, 0.96 / (dims.hipsY + dims.neck[1] + 0.32)),
    center: dims.seal ? 0.27 : dims.toShoulders * 0.56,
    depth: dims.seal ? -0.22 : 0,
  }
}

// Make room on narrow displays and for stretched-out breeds standing upright.
export function frameShopCamera(camera, dims, scale, state) {
  const upright = dims.seal ? 0 : Math.max(0, scale * (dims.toShoulders + 0.59) - 0.97)
  const room = 1 + 1.28 * upright * (state.beg ?? 0) + 0.1 * (state.roll ?? 0)
  const zoom = Math.min(1, camera.aspect / 1.54) / room
  if (Math.abs(camera.zoom - zoom) < 0.001) return
  camera.zoom = zoom
  camera.updateProjectionMatrix()
}

export function poseShopPet(rig, dims, turn, s, delta, playing) {
  if (!turn || !rig.head || (!playing && s.time !== undefined)) return
  const step = Math.min(delta, 0.06)
  const time = s.time === undefined ? 0 : s.time + step
  s.time = time
  const act = STAGE_ACTS[Math.floor(time / STAGE_BEAT) % STAGE_ACTS.length]
  const yaw = (dims.seal ? 0.87 : 0.72) + Math.sin(time * 0.7) * 0.33
  const lookYaw = -yaw * 0.58 + Math.sin(time * 1.7) * 0.1
  if (!time) rig.head.rotation.y = lookYaw
  posePet(rig, dims, { act, speed: 0, joy: 0.84, time, delta: step, s, lookYaw })
  // Give the visitor one slow look around the coat instead of a rapid trick spin.
  const turnProgress = act === 'turn' ? smoothstep(time % STAGE_BEAT, 0, STAGE_BEAT) : 0
  turn.rotation.y = yaw + turnProgress * Math.PI * 2
}
