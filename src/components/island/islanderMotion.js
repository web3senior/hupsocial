/** Shared animation for players and islanders, independent of the camera and React. */
import * as THREE from 'three'
import { blinkEyes } from './islanderPose'
import { poseGait } from './islanderGait'

const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

// Keep the saddle fixed in boat space when a mushroom changes the rider's size.
export const JET_SEAT = {
  z: -0.15,
  pivotY: (woman, size) => 0.615 / size + (woman ? 0.255 : 0.235),
}

/** Layer expression, gestures and special actions on the shared gait. */
export function poseIslander(figure, motion) {
  const { phase, amount, run = 0, swim = 0, time, delta = 1 / 60, act = null, t = Infinity, w = 0, doze = 0, lie = 0, row = 0, pull = 0, jetSki = false } = motion
  const { rig } = figure
  const { arms, pelvis, torso, head } = rig
  blinkEyes(rig, time, Math.max(doze, act === 'sob' ? w : 0))
  poseGait(figure, motion)
  const walking = amount * (1 - swim)
  const still = (1 - amount) * (1 - swim)
  // The head stays facing ahead through all that; standing still they look about, and away the
  // head drops and nods now and then instead
  head.rotation.y = Math.sin(time * 0.37) * 0.28 * still * (1 - doze) - (pelvis.rotation.y + torso.rotation.y)
  head.rotation.z = -(pelvis.rotation.z + torso.rotation.z) + (act === 'kiss' ? 0.3 * w : 0)
  head.rotation.x = (0.32 + Math.max(0, Math.sin(time * 0.9)) * 0.08) * still * doze - torso.rotation.x * 0.75
  arms.forEach(({ arm, elbow, hand, side }, i) => {
    // Let the elbow and wrist follow the shoulder, flexing on the forward swing.
    const forward = side * Math.cos(phase - 0.42)
    const bend = -0.2 - walking * (0.17 + 0.86 * run + 0.18 * forward)
    elbow.rotation.x = THREE.MathUtils.damp(elbow.rotation.x, mix(bend, -0.1, swim), 20, delta)
    hand.rotation.x = walking * 0.13 * side * Math.sin(phase - 0.52)
    hand.rotation.y = 0
    hand.rotation.z = side * walking * (0.045 + 0.035 * forward)
    const hug = act === 'hug' ? w : 0
    // A hug: both forearms curl in toward the middle, round someone in front, squeezing gently
    // (only while hugging: with no emote `t` is Infinity, and sin(Infinity) would poison the elbow)
    elbow.rotation.z = hug ? -side * (1.25 + Math.sin(t * 5) * 0.08) * hug : 0
    const reach = 0.35 + run * 0.27
    let aim = walking * (0.1 + run * 0.14 - side * Math.cos(phase - 0.1) * reach)
    if (swim > 0.5) {
      // Front crawl: each arm wheels right round, half a turn behind the other; treading water,
      // they paddle under the chest
      aim = amount > 0.05 ? phase + i * Math.PI : -Math.PI * 0.55 + Math.sin(time * 3 + i * Math.PI) * 0.35
    }
    let raise = 0
    if (act === 'wave' && i === 1) raise = 2.7 + Math.sin(t * 12) * 0.35
    else if (act === 'cheer') raise = 2.6 + Math.sin(t * 10 + i) * 0.15
    else if (act === 'dance') raise = 1.3 + Math.sin(t * 8 + i * Math.PI) * 0.9
    // A hug holds both arms out in front, drawn a little in at the shoulders
    else if (hug) raise = -0.3
    aim *= 1 - (raise ? w : 0)
    if (hug) aim += -1.35 * hug
    arm.rotation.x += turnBetween(arm.rotation.x, aim) * (1 - Math.exp(-26 * delta))
    const open = walking * (0.035 + 0.03 * Math.cos(2 * phase - 0.3))
    arm.rotation.z = THREE.MathUtils.damp(arm.rotation.z, side * (raise * w + open), 14, delta)
  })
  if (w > 0.001 && GRUMPY.has(act)) grumpy(rig, act, t, w)
  if (lie > 0.001) sunbathe(rig, time, lie)
  if (row > 0.001) {
    if (jetSki) ridingJetSki(rig)
    else rowing(rig, pull, row)
  }
}

function ridingJetSki({ legs, arms, pelvis, torso, head, woman }) {
  pelvis.rotation.set(0, 0, 0)
  torso.rotation.set(0.23, 0, 0)
  head.rotation.set(-0.15, 0, 0)
  for (const { side, thigh, knee, ankle } of legs) {
    // Turn the thighs out from the hips so the knees clear the fairing.
    thigh.rotation.set(-1.446, side * 0.37, side * 0.242, 'YXZ')
    knee.rotation.x = 1.67
    ankle.rotation.set(-0.224, -side * 0.025, -side * 0.088, 'XZY')
  }
  for (const { side, arm, elbow, hand } of arms) {
    arm.rotation.set(-1.11, 0, side * (woman ? 0.118 : 0.054))
    elbow.rotation.set(-0.715, 0, 0)
    hand.rotation.set(0.42, -side * 1.36, 0)
  }
}

/**
 * Rowing, blended in by `row` (0 to 1): sat on the middle seat facing the stern, knees up and feet on
 * the boards, swinging through a stroke by `pull` (0 leaning forward with the arms out, 1 leaning
 * back with the oar handles in at the ribs).
 */
function rowing({ legs, arms, pelvis, torso, head }, pull, row) {
  legs.forEach(({ side, thigh, knee, ankle }) => {
    thigh.rotation.x = mix(thigh.rotation.x, -1.85, row)
    thigh.rotation.z = mix(thigh.rotation.z, side * 0.1, row)
    knee.rotation.x = mix(knee.rotation.x, 1.6, row)
    ankle.rotation.x = mix(ankle.rotation.x, 0.25, row)
  })
  pelvis.rotation.set(mix(pelvis.rotation.x, 0, row), mix(pelvis.rotation.y, 0, row), mix(pelvis.rotation.z, 0, row))
  torso.rotation.set(mix(torso.rotation.x, ROW_LEAN[0] + (ROW_LEAN[1] - ROW_LEAN[0]) * pull, row), mix(torso.rotation.y, 0, row), mix(torso.rotation.z, 0, row))
  head.rotation.set(mix(head.rotation.x, -0.5 * (ROW_LEAN[0] + (ROW_LEAN[1] - ROW_LEAN[0]) * pull), row), mix(head.rotation.y, 0, row), mix(head.rotation.z, 0, row))
  arms.forEach(({ arm, elbow }, i) => {
    const side = i ? 1 : -1
    arm.rotation.x = mix(arm.rotation.x, -1.2 + 1.55 * pull, row)
    arm.rotation.z = mix(arm.rotation.z, side * (0.18 + 0.12 * pull), row)
    elbow.rotation.x = mix(elbow.rotation.x, -0.1 - 1.4 * pull, row)
    elbow.rotation.z = mix(elbow.rotation.z, 0, row)
  })
}

const mix = THREE.MathUtils.lerp

// The grumpy emotes' moves (islandSocial's EMOTES)
const GRUMPY = new Set(['stomp', 'sob', 'boo', 'facepalm'])

/**
 * The grumpy emotes, blended in by `w` over whatever pose the frame had. Stomp (Angry): arms held
 * stiff down at the sides, one foot stamping, head down and shaking. Sob (Cry): slumped forward,
 * both hands to the face, shoulders shaking. Boo (Thumbs down): one arm held out in front, the
 * head shaking no. Facepalm: one hand up to the forehead and the head dropping into it.
 */
function grumpy({ legs, arms, torso, head }, act, t, w) {
  if (act === 'stomp') {
    const stamp = Math.max(0, Math.sin(t * 9))
    legs.forEach(({ side, thigh, knee }) => {
      if (side !== 1) return
      thigh.rotation.x = mix(thigh.rotation.x, -0.55 * stamp, w)
      knee.rotation.x = mix(knee.rotation.x, 0.9 * stamp, w)
    })
    torso.rotation.x = mix(torso.rotation.x, 0.12, w)
    head.rotation.x = mix(head.rotation.x, 0.22, w)
    head.rotation.y = mix(head.rotation.y, Math.sin(t * 14) * 0.12, w)
    arms.forEach(({ arm, elbow }, i) => {
      const side = i ? 1 : -1
      arm.rotation.x = mix(arm.rotation.x, 0.15, w)
      arm.rotation.z = mix(arm.rotation.z, side * 0.28, w)
      elbow.rotation.x = mix(elbow.rotation.x, -0.9, w)
    })
  } else if (act === 'sob') {
    const shake = Math.sin(t * 16) * 0.035
    torso.rotation.x = mix(torso.rotation.x, 0.3 + shake, w)
    head.rotation.x = mix(head.rotation.x, 0.4, w)
    arms.forEach(({ arm, elbow }, i) => {
      const side = i ? 1 : -1
      arm.rotation.x = mix(arm.rotation.x, -1.25 + shake, w)
      arm.rotation.z = mix(arm.rotation.z, -side * 0.28, w)
      elbow.rotation.x = mix(elbow.rotation.x, -2.1, w)
    })
  } else if (act === 'boo') {
    head.rotation.y = mix(head.rotation.y, Math.sin(t * 9) * 0.35, w)
    const [, right] = arms
    right.arm.rotation.x = mix(right.arm.rotation.x, -1.35, w)
    right.arm.rotation.z = mix(right.arm.rotation.z, 0.1, w)
    right.elbow.rotation.x = mix(right.elbow.rotation.x, -0.15, w)
  } else if (act === 'facepalm') {
    head.rotation.x = mix(head.rotation.x, 0.38, w)
    head.rotation.y = mix(head.rotation.y, Math.sin(t * 5) * 0.08, w)
    const [, right] = arms
    right.arm.rotation.x = mix(right.arm.rotation.x, -1.5, w)
    right.arm.rotation.z = mix(right.arm.rotation.z, -0.35, w)
    right.elbow.rotation.x = mix(right.elbow.rotation.x, -2.2, w)
  }
}
// A rower leans forward to reach out (first) and back as the oars come in (second), radians
const ROW_LEAN = [0.32, -0.22]
// How far a sunbather's forearm folds back towards the head, along the ground (by arm side)
const ELBOW_FOLD = 2.3

/**
 * Sunbathing, blended in by `lie` (0 to 1) over whatever pose the frame had: on their back (Person
 * tips the figure flat), hands folded behind the head, one knee raised and swaying lazily side to
 * side, the other leg long with the toes pointed, the chin tipped up to the sun.
 */
function sunbathe({ legs, arms, pelvis, torso, head, woman }, time, lie) {
  const sway = Math.sin(time * 0.55)
  legs.forEach(({ side, thigh, knee, ankle }) => {
    const raised = side === 1
    thigh.rotation.x = mix(thigh.rotation.x, raised ? -1.05 : -0.04, lie)
    thigh.rotation.z = mix(thigh.rotation.z, raised ? -0.12 + sway * 0.22 : side * -0.06, lie)
    knee.rotation.x = mix(knee.rotation.x, raised ? 1.85 : 0.08, lie)
    ankle.rotation.x = mix(ankle.rotation.x, raised ? -0.55 : 0.85, lie)
  })
  // Hips rolled a touch towards the raised knee, the chest lifted
  pelvis.rotation.set(0, mix(pelvis.rotation.y, 0, lie), mix(pelvis.rotation.z, (woman ? 0.12 : 0.06) + sway * 0.04, lie))
  torso.rotation.set(mix(torso.rotation.x, -0.08, lie), mix(torso.rotation.y, 0, lie), mix(torso.rotation.z, -0.05, lie))
  head.rotation.set(mix(head.rotation.x, -0.22, lie), mix(head.rotation.y, 0.15 + sway * 0.05, lie), mix(head.rotation.z, 0, lie))
  arms.forEach(({ arm, elbow }, i) => {
    const side = i ? 1 : -1
    // Raised up past the head, and folded at the elbow flat along the ground (an elbow bent the
    // usual way would bring the hands over the face), so the hands meet under the head
    arm.rotation.x = mix(arm.rotation.x, 0.12, lie)
    arm.rotation.z = mix(arm.rotation.z, side * 2.75, lie)
    elbow.rotation.x = mix(elbow.rotation.x, -0.15, lie)
    elbow.rotation.z = ELBOW_FOLD * side * lie
  })
}
