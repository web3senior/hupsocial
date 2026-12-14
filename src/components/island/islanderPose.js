/**
 * @file components/island/islanderPose.js
 * @description A hero stance for a player's figure (islanderFigure's rig), for the look panel's
 * preview: hands on the hips, elbows out. She stands with her weight on one leg, hip popped, the
 * other knee eased and its foot turned out; he stands square and wide, chest up. A slow breath
 * runs through it so the figure never looks frozen. Pure pose: every joint it touches is set
 * outright each call, so it can run every frame.
 */

// The joints' rest values, read once from the freshly built rig: the pose is laid over them
const REST = new WeakMap()

const restOf = (rig) => {
  if (!REST.has(rig)) REST.set(rig, { pelvisY: rig.pelvis.position.y })
  return REST.get(rig)
}

// --- Stances ---

// `hip` tips the pelvis up toward the standing leg (+x); the arms are the same on both sides:
// `arm` [swing back, out to the side], `elbow` [bend forward, fold in toward the hip], `wrist`
// [bend back, turn out] so the palm lies against the hip
const STANCE = {
  girl: {
    hip: 0.11,
    pelvisYaw: -0.1,
    torso: [-0.02, 0.12, -0.12],
    head: [0.02, 0.1, 0.09],
    arm: [0.32, 0.5],
    elbow: [-0.45, 1.5],
    wrist: [0.2, 0.7],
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
    arm: [0.3, 0.55],
    elbow: [-0.4, 1.5],
    wrist: [0.15, 0.7],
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
  const rest = restOf(rig)
  const breath = Math.sin(time * 1.7)

  // The hips: tipped up toward the standing leg, the figure lowered so that foot stays on the ground
  const { hip } = stance
  pelvis.rotation.set(0, stance.pelvisYaw, hip)
  const standing = legs.find((leg) => leg.side === 1)
  const drop = Math.abs(standing.thigh.position.x) * Math.sin(hip) + 0.82 * (1 - Math.cos(stance.standOut))
  pelvis.position.y = rest.pelvisY - drop + breath * 0.0015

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
      ankle.rotation.set(0, 0.12, 0)
    } else {
      const { swing, out, knee: bend, turn } = stance.eased
      thigh.rotation.set(swing, 0, -out - hip)
      knee.rotation.set(bend, 0, 0)
      // The foot flat on the ground, turned out
      ankle.rotation.set(-(swing + bend), -turn, 0)
    }
  }

  // Hands on the hips: upper arms out and back, forearms folding in to the waist
  const [swing, out] = stance.arm
  const [bend, fold] = stance.elbow
  const [flex, flare] = stance.wrist
  for (const { side, arm, elbow, hand } of arms) {
    arm.rotation.set(swing, 0, side * (out + breath * 0.01))
    elbow.rotation.set(bend, 0, -side * fold)
    hand?.rotation.set(flex, 0, side * flare)
  }
}
