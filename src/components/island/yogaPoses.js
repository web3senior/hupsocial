/**
 * @file components/island/yogaPoses.js
 * @description The yoga girls' practice (propBuilders' `yogaGirl`, placed by YogaClass): a table of
 * poses for the beach-goer's rig and the animator that flows through them. A sun salutation
 * (mountain, upward salute, forward fold, plank, upward dog, downward dog and back up), warrior II
 * and tree on each side, child's pose, then a quiet sit. Every frame she rests on the mat by her
 * lowest part, so a hand or a heel never sinks in or floats while she moves between poses.
 */

import * as THREE from 'three'

/** Seconds to move from one pose into the next. */
const BLEND = 1.8

// Each joint is an [x, y, z] Euler turn in radians. Limbs list the right side (the rig's side -1,
// at -x) first, then the left. `turn` spins her on the mat; `shift` [x, z] keeps her on it.
const REST = {
  turn: 0,
  shift: [0, 0],
  pelvis: [0, 0, 0],
  torso: [0, 0, 0],
  head: [0, 0, 0],
  thigh: [[0, 0, 0], [0, 0, 0]],
  knee: [[0, 0, 0], [0, 0, 0]],
  ankle: [[0, 0, 0], [0, 0, 0]],
  arm: [[0, 0, -0.13], [0, 0, 0.13]],
  elbow: [[-0.18, 0, 0], [-0.18, 0, 0]],
}

/** A limb held the same on both sides, given for the left: the right is its mirror image. */
const both = ([x, y, z]) => [[x, -y, -z], [x, y, z]]

/** A pose: the joints it names, the rest of her at rest. */
const pose = (joints) => ({ ...REST, ...joints })

/** The same pose on the other side: the limbs swap, and turns about y and z reverse. */
const mirrored = (p) => {
  const flip = ([x, y, z]) => [x, -y, -z]
  const limbs = (pair) => [flip(pair[1]), flip(pair[0])]
  return {
    turn: -p.turn,
    shift: [-p.shift[0], p.shift[1]],
    pelvis: flip(p.pelvis),
    torso: flip(p.torso),
    head: flip(p.head),
    thigh: limbs(p.thigh),
    knee: limbs(p.knee),
    ankle: limbs(p.ankle),
    arm: limbs(p.arm),
    elbow: limbs(p.elbow),
  }
}

// Solved offline against the rig's own proportions (limb lengths, joint offsets), so hands, feet,
// knees and forehead land on the mat where each pose puts them, and the parts that should clear
// it do
const POSES = {
  // Standing tall, palms together at the heart
  mountain: pose({
    shift: [0, -0.08],
    head: [0.12, 0, 0],
    arm: both([-0.21, -0.58, -0.18]),
    elbow: both([-2.23, -0.53, 0]),
  }),
  // Arms up overhead, a gentle lean back, eyes up
  reach: pose({
    shift: [0, 0.01],
    torso: [-0.1, 0, 0],
    head: [-0.35, 0, 0],
    arm: both([-2.95, 0, 0.12]),
    elbow: both([0, 0, 0]),
  }),
  // Folded over straight legs, palms on the mat just past her toes
  fold: pose({
    shift: [0, -0.28],
    pelvis: [1.79, 0, 0],
    torso: [0.45, 0, 0],
    head: [0.2, 0, 0],
    thigh: both([-1.79, 0, 0]),
    arm: both([-1.93, 0, 0.07]),
    elbow: both([0, 0, 0]),
  }),
  // A straight line from heels to head on straight arms, toes tucked
  plank: pose({
    shift: [0, 0.03],
    pelvis: [1.23, 0, 0],
    head: [-0.25, 0, 0],
    ankle: both([-0.3, 0, 0]),
    arm: both([-1.22, 0, 0.05]),
    elbow: both([0, 0, 0]),
  }),
  // Chest lifted between straight arms, hips low, the tops of her feet on the mat
  updog: pose({
    shift: [0, 0.1],
    pelvis: [1.26, 0, 0],
    torso: [-0.31, 0, 0],
    head: [-0.4, 0, 0],
    ankle: both([1.45, 0, 0]),
    arm: both([-0.94, 0, 0.08]),
    elbow: both([0, 0, 0]),
  }),
  // Hips high, one long line from her hands to her hips, heels down
  downdog: pose({
    shift: [0, -0.18],
    pelvis: [2.19, 0, 0],
    torso: [0.12, 0, 0],
    head: [0.35, 0, 0],
    thigh: both([-1.64, 0, 0]),
    ankle: both([-0.55, 0, 0]),
    arm: both([-3.17, 0, 0.12]),
    elbow: both([0, 0, 0]),
  }),
  // Knees wide, sitting back on her heels, forehead down and arms stretched out ahead
  child: pose({
    shift: [0, -0.46],
    pelvis: [1.55, 0, 0],
    torso: [0.15, 0, 0],
    head: [0.9, 0, 0],
    thigh: both([-2.62, 0, 0.45]),
    knee: both([2.62, 0, 0]),
    ankle: both([1.36, 0, 0]),
    arm: both([-2.98, 0, 0.1]),
    elbow: both([0, 0, 0]),
  }),
  // Warrior II across the mat, the right knee bent over the right ankle, arms wide, gaze over the
  // right hand
  warrior: pose({
    turn: Math.PI / 2,
    shift: [0, 0.03],
    head: [0, -1.3, 0],
    thigh: [[-1.58, -0.11, -1.61], [-0.02, 0, 1.01]],
    knee: [[1.38, 0, 0], [0, 0, 0]],
    arm: both([0, 0, 1.57]),
    elbow: both([0, 0, 0]),
  }),
  // Tree, standing on the right leg, the left sole against the inner thigh, palms together overhead
  tree: pose({
    shift: [0, -0.03],
    thigh: [[0, 0, 0], [-1.57, 0.51, 1.46]],
    knee: [[0, 0, 0], [2.31, 0, 0]],
    ankle: [[0, 0, 0], [0.31, 0, 0]],
    arm: both([-2.41, 0.89, -0.48]),
    elbow: both([-1.21, -0.96, -0.9]),
  }),
  // Upright on her knees, palms together: her way down to the mat and back up
  kneel: pose({
    shift: [0, 0.08],
    head: [0.12, 0, 0],
    thigh: both([-0.08, 0, 0]),
    knee: both([1.58, 0, 0]),
    ankle: both([1.36, 0, 0]),
    arm: both([-0.21, -0.58, -0.18]),
    elbow: both([-2.23, -0.53, 0]),
  }),
  // Sitting cross-legged, hands resting on her knees
  seated: pose({
    shift: [0, -0.22],
    pelvis: [0.04, 0, 0],
    head: [0.12, 0, 0],
    thigh: [[-2.74, -0.84, -1.28], [-3.06, 0.87, 1.52]],
    knee: [[2.41, 0, 0], [2, 0, 0]],
    ankle: both([-0.7, 0, 0]),
    arm: both([-0.55, -0.05, 0.24]),
    elbow: both([0, 0, 0]),
  }),
}
POSES.warriorLeft = mirrored(POSES.warrior)
POSES.treeLeft = mirrored(POSES.tree)

/** Her practice: each pose and how many seconds she holds it, round and round. */
const FLOW = [
  ['mountain', 4],
  ['reach', 2.5],
  ['fold', 3],
  ['plank', 2.5],
  ['updog', 3],
  ['downdog', 6],
  ['fold', 2.5],
  ['reach', 2.5],
  ['mountain', 2.5],
  ['warrior', 6],
  ['mountain', 1],
  ['warriorLeft', 6],
  ['mountain', 1],
  ['tree', 6],
  ['mountain', 1],
  ['treeLeft', 6],
  ['mountain', 1],
  ['kneel', 1.5],
  ['child', 8],
  ['seated', 9],
  ['kneel', 1.5],
]

/** How long one round of her practice takes, in seconds. */
const PRACTICE_SECONDS = FLOW.reduce((sum, [, hold]) => sum + hold + BLEND, 0)

const turn = (object, a, b, t) => object.rotation.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)

/** Puts the rig `t` of the way (0–1) from pose `a` to pose `b`, standing on y = 0 before settling. */
function posture(rig, a, b, t) {
  rig.body.rotation.set(0, a.turn + (b.turn - a.turn) * t, 0)
  rig.body.position.set(a.shift[0] + (b.shift[0] - a.shift[0]) * t, 0, a.shift[1] + (b.shift[1] - a.shift[1]) * t)
  turn(rig.pelvis, a.pelvis, b.pelvis, t)
  turn(rig.torso, a.torso, b.torso, t)
  turn(rig.head, a.head, b.head, t)
  rig.legs.forEach((leg, i) => {
    turn(leg.thigh, a.thigh[i], b.thigh[i], t)
    turn(leg.knee, a.knee[i], b.knee[i], t)
    turn(leg.ankle, a.ankle[i], b.ankle[i], t)
  })
  rig.arms.forEach((limb, i) => {
    turn(limb.arm, a.arm[i], b.arm[i], t)
    turn(limb.elbow, a.elbow[i], b.elbow[i], t)
  })
}

const frame = new THREE.Matrix4()

/**
 * How high, in the figure's frame, the lowest point of a round part of her is: a sphere or ellipsoid
 * of `radius` in its own frame, whose lowest point sits `radius` times the length of its frame's up
 * row below its middle.
 */
const lowestOf = (root, { node, radius }) => {
  frame.copy(node.matrix)
  for (let parent = node.parent; parent !== root; parent = parent.parent) frame.premultiply(parent.matrix)
  const e = frame.elements
  return e[13] - radius * Math.hypot(e[1], e[5], e[9])
}

const ease = (t) => t * t * (3 - 2 * t)

/**
 * The practice for one figure (propBuilders' yoga rig): `(time) => void`, holding and blending poses
 * round FLOW, then lowering or lifting her so the lowest of her resting parts touches the mat.
 */
export function yogaPractice(rig) {
  const steps = FLOW.map(([name, hold]) => ({ pose: POSES[name], hold }))
  // Every joint between a resting part and the figure, brought up to date before measuring
  const joints = [...new Set(rig.rests.flatMap(({ node }) => {
    const chain = []
    for (let n = node; n !== rig.root; n = n.parent) chain.push(n)
    return chain
  }))]
  const settle = () => {
    for (const node of joints) node.updateMatrix()
    let lowest = Infinity
    for (const part of rig.rests) lowest = Math.min(lowest, lowestOf(rig.root, part))
    rig.body.position.y -= lowest
  }
  return (time) => {
    let t = ((time % PRACTICE_SECONDS) + PRACTICE_SECONDS) % PRACTICE_SECONDS
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]
      if (t < step.hold) {
        posture(rig, step.pose, step.pose, 0)
        break
      }
      t -= step.hold
      if (t < BLEND) {
        posture(rig, step.pose, steps[(i + 1) % steps.length].pose, ease(t / BLEND))
        break
      }
      t -= BLEND
    }
    // A slow breath through the chest
    rig.torso.rotation.x += Math.sin(time * 1.3) * 0.012
    settle()
  }
}
