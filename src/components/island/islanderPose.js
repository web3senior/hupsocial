/**
 * @file components/island/islanderPose.js
 * @description A hero stance for a player's figure (islanderFigure's rig), for the look panel's
 * preview: hands on the hips, elbows out. She stands with her weight on one leg, hip popped, the
 * other knee eased and its foot turned out; he stands square and wide, chest up. A slow breath
 * runs through it so the figure never looks frozen. Pure pose: every joint it touches is set
 * outright each call, so it can run every frame.
 */

import { Box3, MathUtils, Matrix4 } from 'three'

/** Leave the pad in frame and allow extra headroom for taller hats. */
export function framePreview(camera, height) {
  const extra = Math.max(0, height - 2.09)
  const distance = 5 + extra / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)))
  camera.position.set(0, 1.4 + extra / 2, distance)
  camera.lookAt(0, 0.88 + extra / 2, 0)
}

// Project the two sole footprints through the joint rotations in figure
// space. No scene traversal or per-frame allocations, even in a crowd.
const transform = new Matrix4()
const footprint = new Box3()
export function soleHeight({ pelvis, legs }) {
  pelvis.updateMatrix()
  let lowest = Infinity
  for (const { thigh, knee, ankle, sole } of legs) {
    thigh.updateMatrix()
    knee.updateMatrix()
    ankle.updateMatrix()
    transform.copy(pelvis.matrix).multiply(thigh.matrix).multiply(knee.matrix).multiply(ankle.matrix)
    lowest = Math.min(lowest, footprint.copy(sole).applyMatrix4(transform).min.y)
  }
  return lowest
}

// One short blink at a time, with an occasional second blink. Walker
// offsets the clock per player, so a group doesn't blink in unison.
export function blinkEyes({ eyes, lids }, time, closed = 0) {
  const cycle = time % 9
  const distance = Math.min(Math.abs(cycle - 2.4), Math.abs(cycle - 6.8), Math.abs(cycle - 7.12))
  const blink = Math.max(0, 1 - distance / 0.105)
  eyes.scale.y = 1 - 0.92 * Math.max(closed, blink * blink * (3 - 2 * blink))
  lids.visible = eyes.scale.y < 0.28
  eyes.visible = !lids.visible
}

/** A diagonal recline on the flamingo. The inflated neck is directly ahead,
 * so both legs rest on the same side of it. All angles are local to the rig. */
export function poseFlamingoRider(rig, time) {
  const { pelvis, torso, head, flow, legs, arms } = rig
  const breath = Math.sin(time * 1.38)
  const drift = Math.sin(time * 0.49)
  blinkEyes(rig, time, 0.13)

  pelvis.position.x = 0.085
  pelvis.rotation.set(0, 0.16, 0.36)
  torso.rotation.set(0.12 + 0.009 * breath, -0.24, -0.125)
  head.rotation.set(-0.15 + 0.014 * breath, -0.41 + 0.06 * drift, 0.11)
  flow.rotation.set(0.12, -0.12, -0.1)

  for (const { side, thigh, knee, ankle } of legs) {
    if (side < 0) {
      // Rest the raised leg across the other shin.
      thigh.rotation.set(-0.89 + 0.006 * drift, -0.05, 0.205, 'ZXY')
      knee.rotation.set(1.35, 0, 0)
      ankle.rotation.set(0.23, 0.12, -0.1)
    } else {
      thigh.rotation.set(-0.15, 0.12, -0.04, 'ZXY')
      knee.rotation.set(0.22, 0, 0)
      ankle.rotation.set(0.71 + 0.034 * drift, 0.08, 0.04)
    }
  }

  for (const { side, arm, elbow, hand } of arms) {
    if (side > 0) {
      // One hand tucked into the hair, elbow out over the headrest.
      arm.rotation.set(-0.26, 0.04, 2.4)
      elbow.rotation.set(-0.07, 0.15, 2.13)
      hand.rotation.set(0.09, -0.28, 0.22)
    } else {
      // The other arm follows the curve of the ring.
      arm.rotation.set(0.06, -0.23, -1.23)
      elbow.rotation.set(-0.15, -0.24, 0.96)
      hand.rotation.set(0.10 + 0.025 * drift, -0.54, 0.14)
    }
  }
}

// --- Stances ---

// The torso counter-rotates over the standing leg. Pose the shoulders,
// elbows and wrists independently (XYZ radians) to keep both palms on
// the front of the hips as the waist twists.
const STANCE = {
  girl: {
    hip: 0.11,
    pelvisYaw: -0.1,
    torso: [-0.02, 0.12, -0.12],
    head: [0.02, 0.1, 0.09],
    arms: [
      [[0.09, -0.39, -0.45], [-0.97, -0.08, 1.16], [0.23, 0.04, -0.16]],
      [[-0.06, -0.09, 0.47], [-1.24, 0.1, -1.14], [0.59, 0.22, 0.15]],
    ],
    // The eased leg (-x): forward, out a touch, knee bent, foot turned out
    eased: { swing: -0.16, out: 0.1, knee: 0.3, turn: 0.38 },
    // How far apart the standing leg sets its foot
    standOut: 0.02,
  },
  boy: {
    hip: 0.03,
    pelvisYaw: 0,
    torso: [-0.05, 0, -0.035],
    head: [-0.03, -0.08, 0.02],
    arms: [
      [[0, -0.18, -0.43], [-0.71, -0.17, 1.28], [0.34, 0.28, -0.34]],
      [[0.06, 0.13, 0.42], [-1.22, 0.09, -1.17], [0.43, 0.17, 0.22]],
    ],
    eased: { swing: -0.04, out: 0.115, knee: 0.08, turn: 0.22 },
    standOut: 0.11,
  },
}

/**
 * Sets the figure in its hero stance at `time` (seconds), for a slow breath.
 * @param {object} rig buildIslander's `rig`.
 * @param {number} [time] Seconds, for the breath.
 */
export function heroPose(rig, time = 0) {
  const { pelvis, torso, head, flow, legs, arms, woman } = rig
  const stance = woman ? STANCE.girl : STANCE.boy
  const breath = Math.sin(time * 1.7)
  blinkEyes(rig, time)

  // The hips tip up toward the standing leg.
  const { hip } = stance
  pelvis.rotation.set(0, stance.pelvisYaw, hip)

  // The upper body leans back over the hips, chest lifting a little with each breath
  const [tx, ty, tz] = stance.torso
  torso.rotation.set(tx - breath * 0.012, ty - stance.pelvisYaw, tz)
  head.rotation.set(stance.head[0] + breath * 0.01, stance.head[1], stance.head[2] - tz - hip)
  if (flow) flow.rotation.set(0.06 + breath * 0.01, 0, -(hip + tz) * 0.5)

  for (const { side, thigh, knee, ankle } of legs) {
    if (side === 1) {
      // The standing leg: straight up and down under the tipped hips, set a little out
      thigh.rotation.set(0, 0, stance.standOut - hip)
      knee.rotation.set(0, 0, 0)
      ankle.rotation.set(0, 0.12, -stance.standOut, 'ZXY')
    } else {
      const { swing, out, knee: bend, turn } = stance.eased
      thigh.rotation.set(swing, 0, -out - hip)
      knee.rotation.set(bend, 0, 0)
      // The foot flat on the ground, turned out
      ankle.rotation.set(-(swing + bend), -turn, out, 'XZY')
    }
  }

  pelvis.position.y -= soleHeight(rig)

  // Hands on the hips: upper arms out and back, forearms folding in to the waist
  arms.forEach(({ arm, elbow, hand }, i) => {
    const [shoulder, forearm, wrist] = stance.arms[i]
    arm.rotation.set(...shoulder)
    elbow.rotation.set(...forearm)
    hand.rotation.set(...wrist)
  })
}
