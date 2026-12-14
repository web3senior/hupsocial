/**
 * @file components/island/clubDance.js
 * @description How the Hup Club's dancers and DJ move (islanderFigure's rig), on the music's beat
 * (clubLive `clubBeat`). A move is a pose worked out from the beat. Hers are slow and sultry, led
 * by the hips: a sway with a hand up through her hair, hip circles, a body roll, a hair flip, a drop
 * down low and a shimmy. His are bouncy and punchy: a two-step groove, a fist pump, shoulder rocks,
 * knees up, pointing at the lights and the twist. Each dancer changes move every few bars, easing
 * from one to the next over a beat, so the ones side by side are rarely doing the same thing. The DJ nods
 * along, one hand on the decks and the other holding a headphone to an ear or punching the air.
 * Pure pose: every joint used is set outright each call, so it can run every frame.
 */

const TAU = Math.PI * 2

/** A pose: each joint's turn, plus how far the knees' bend lowers the body. */
const blank = () => ({
  drop: 0,
  spin: 0,
  pelvis: [0, 0, 0],
  torso: [0, 0, 0],
  head: [0, 0, 0],
  legs: [
    { thigh: [0, 0, 0], knee: 0, ankle: 0 },
    { thigh: [0, 0, 0], knee: 0, ankle: 0 },
  ],
  arms: [
    { arm: [0, 0], elbow: [0, 0] },
    { arm: [0, 0], elbow: [0, 0] },
  ],
})

/**
 * Bends both knees by `q` (radians at the hip), feet flat and under the hips, so the body sinks
 * (thigh and shin about 0.45 m each); `lean` sends the bend more into one leg (+1 the right).
 */
function squat(pose, q, lean = 0) {
  pose.legs.forEach((leg, i) => {
    const side = i ? 1 : -1
    const bend = Math.max(0, q * (1 + lean * side))
    leg.thigh[0] = -bend
    leg.knee = bend * 2
    leg.ankle = -bend
  })
  pose.drop = 0.9 * (1 - Math.cos(q))
}

// 0 to 1, high on the beat and quickly falling away: the bounce in a step
const pulse = (beat) => Math.exp(-((beat % 1) * 5))

// --- Arm shapes ---

/** A hand resting on the hip, elbow out. */
const onHip = (limb, side) => {
  limb.arm = [0.3, side * 0.5]
  limb.elbow = [-0.45, -side * 1.5]
}
/** A hand up behind the head, elbow high. */
const behindHead = (limb, side, lift = 0) => {
  limb.arm = [-0.3, side * (2.7 + lift)]
  limb.elbow = [-1.9, 0]
}

// --- Her moves: slow, hip-led and sultry, on the half bar ---

/** A slow hip sway, a beat each way: the weight sinking into one hip, one hand running up through her hair, the other on the hip. */
function hipSway(pose, beat) {
  const sway = Math.sin((beat * TAU) / 4)
  const ease = Math.sin((beat * TAU) / 8)
  squat(pose, 0.13, sway * 0.9)
  pose.pelvis = [-0.06, sway * 0.18, sway * 0.26]
  pose.torso = [-0.08, -sway * 0.14, -sway * 0.2]
  pose.head = [-0.12 + 0.06 * ease, sway * 0.2, sway * 0.18]
  const up = Math.floor(beat / 8) % 2
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    if (i === up) {
      // Sliding up from the neck over the top of the head and back
      const lift = 0.5 + 0.5 * Math.sin((beat * TAU) / 4 + side)
      limb.arm = [-0.25, side * (2.2 + 0.6 * lift)]
      limb.elbow = [-1.4 - 0.6 * lift, 0]
    } else onHip(limb, side)
  })
}

/** Hips drawn round in a slow circle, wrists crossed high over her head, swaying with them. */
function hipCircle(pose, beat) {
  const round = (beat * TAU) / 2
  squat(pose, 0.17 + 0.04 * Math.sin(round), Math.cos(round) * 0.5)
  pose.pelvis = [0.2 * Math.sin(round), 0.1 * Math.cos(round), 0.24 * Math.cos(round)]
  pose.torso = [-0.14 * Math.sin(round) - 0.05, -0.05 * Math.cos(round), -0.18 * Math.cos(round)]
  pose.head = [0.08 * Math.sin(round), 0.06 * Math.cos(round), 0.1 * Math.cos(round)]
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    limb.arm = [-0.1, side * (2.85 + 0.12 * Math.cos(round))]
    limb.elbow = [-0.7, -side * 0.35]
  })
}

/** Down low and back up over four beats: hands sliding down her thighs as she sinks, chest leading the roll on the way up. */
function dropLow(pose, beat) {
  const at = (beat % 4) / 4
  const low = Math.sin(at * Math.PI) ** 2
  const roll = Math.sin(at * TAU)
  squat(pose, 0.12 + 0.62 * low, Math.sin((beat * TAU) / 8) * 0.25)
  pose.pelvis = [-0.15 * roll - 0.1 * low, 0, 0.12 * Math.sin(beat * Math.PI)]
  pose.torso = [0.25 * low + 0.22 * Math.max(0, -roll), 0, -0.08 * Math.sin(beat * Math.PI)]
  pose.head = [-0.15 * low + 0.1 * Math.max(0, roll), 0, 0.1 * Math.sin(beat * Math.PI)]
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    // On the knees at the bottom, sweeping up over the head as she rises
    const rise = Math.max(0, Math.sin(at * TAU - Math.PI / 2)) * (at > 0.5 ? 1 : 0)
    limb.arm = [-0.55 * low - 0.2 * rise, side * (0.25 + 2.3 * rise)]
    limb.elbow = [-0.2 - 0.5 * rise, 0]
  })
}

/** Head rolling round, the hair swinging, both hands running through it; a toss back at the end of each bar. */
function hairFlip(pose, beat) {
  const round = (beat * TAU) / 4
  const toss = Math.max(0, Math.sin(((beat % 4) - 3) * Math.PI)) * ((beat % 4) >= 3 ? 1 : 0)
  squat(pose, 0.12 + 0.06 * pulse(beat), Math.sin(round) * 0.5)
  pose.pelvis = [0, 0.08 * Math.sin(round), 0.18 * Math.sin(round)]
  pose.torso = [0.12 * Math.cos(round) - 0.25 * toss, 0.06 * Math.sin(round), -0.14 * Math.sin(round)]
  pose.head = [0.25 * Math.cos(round) - 0.35 * toss, 0.1 * Math.sin(round), 0.25 * Math.sin(round)]
  pose.arms.forEach((limb, i) => behindHead(limb, i ? 1 : -1, -0.15 * Math.sin(round + i * Math.PI)))
}

/** A shoulder shimmy: the shoulders shaking quick against still hips, leaning back a little, arms low and loose. */
function shimmy(pose, beat) {
  const shake = Math.sin(beat * TAU * 2)
  const sway = Math.sin((beat * TAU) / 4)
  squat(pose, 0.2, sway * 0.6)
  pose.pelvis = [0.05, sway * 0.12, sway * 0.18]
  pose.torso = [-0.12, shake * 0.16, -sway * 0.08]
  pose.head = [-0.08, -shake * 0.08, sway * 0.12]
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    limb.arm = [-0.3 + shake * side * 0.12, side * 0.75]
    limb.elbow = [-1.1, 0]
  })
}

/** A slow body roll: the chest and the hips taking turns, one hand up behind the head, the other trailing down. */
function bodyRoll(pose, beat) {
  const wave = (beat * TAU) / 4
  squat(pose, 0.14 + 0.08 * Math.sin(wave + 1), Math.sin(wave) * 0.5)
  pose.pelvis = [-0.22 * Math.sin(wave), 0.15 * Math.sin(wave / 2), 0.2 * Math.cos(wave)]
  pose.torso = [0.26 * Math.sin(wave + 1.2), -0.1 * Math.sin(wave / 2), -0.14 * Math.cos(wave)]
  pose.head = [-0.15 * Math.sin(wave + 2), 0.1, 0.12 * Math.cos(wave)]
  const up = Math.floor(beat / 16) % 2
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    if (i === up) behindHead(limb, side)
    else {
      limb.arm = [-0.4 - 0.4 * Math.sin(wave), side * (0.35 + 0.3 * Math.cos(wave))]
      limb.elbow = [-0.3 - 0.3 * Math.sin(wave + 1), 0]
    }
  })
}

// --- His moves: bouncy and punchy, on every beat ---

/** A two-step groove: the weight rocking from foot to foot each beat, knees pumping, arms swinging bent, head nodding. */
function groove(pose, beat) {
  const rock = Math.sin(beat * Math.PI)
  const hit = pulse(beat)
  squat(pose, 0.16 + 0.14 * hit, rock * 0.8)
  pose.pelvis = [0, rock * 0.12, rock * 0.06]
  pose.torso = [0.12 + 0.06 * hit, -rock * 0.2, -rock * 0.05]
  pose.head = [0.2 * hit, rock * 0.1, 0]
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    limb.arm = [-0.5 - rock * side * 0.45, side * 0.35]
    limb.elbow = [-1.5, 0]
  })
}

/** A fist punching the air on every beat, the other hand on the hip, head nodding. */
function fistPump(pose, beat) {
  const hit = pulse(beat)
  const arm = Math.floor(beat / 8) % 2
  squat(pose, 0.12 + 0.16 * hit)
  pose.torso = [0.08 * hit, 0, 0]
  pose.head = [0.25 * hit - 0.05, 0, 0]
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    if (i === arm) {
      limb.arm = [-2.4 - 0.5 * hit, side * 0.25]
      limb.elbow = [-1.4 * (1 - hit) - 0.1, 0]
    } else onHip(limb, side)
  })
}

/** Knees up in turn on each beat, arms pumping against them like a runner, leaning into it. */
function kneeUp(pose, beat) {
  const which = Math.floor(beat) % 2
  const lift = Math.sin((beat % 1) * Math.PI)
  pose.drop = 0.04 + 0.05 * (1 - lift)
  pose.torso = [0.15, 0, 0]
  pose.head = [0.1 + 0.15 * pulse(beat), 0, 0]
  pose.legs.forEach((leg, i) => {
    const up = i === which ? lift : 0
    leg.thigh[0] = -0.08 - 1.05 * up
    leg.knee = 0.16 + 1.5 * up
    leg.ankle = -0.08 + 0.3 * up
  })
  pose.pelvis = [0, 0, (which ? 1 : -1) * 0.06 * lift]
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    // The arm opposite the knee comes forward
    const forward = i === which ? -0.2 : -1.1
    limb.arm = [forward * (0.3 + 0.7 * lift), side * 0.2]
    limb.elbow = [-1.5, 0]
  })
}

/** Shoulders rocking up in turn to the beat, fists low and forward, a deep bounce in the knees. */
function shoulderRock(pose, beat) {
  const rock = Math.sin(beat * Math.PI)
  const hit = pulse(beat)
  squat(pose, 0.26 + 0.12 * hit)
  pose.pelvis = [0.05, 0, -rock * 0.05]
  pose.torso = [0.18, rock * 0.12, rock * 0.2]
  pose.head = [0.18 * hit, -rock * 0.1, -rock * 0.12]
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    const up = Math.max(0, rock * side)
    limb.arm = [-0.9 - 0.25 * up, side * (0.3 + 0.4 * up)]
    limb.elbow = [-1.25, 0]
  })
}

/** Pointing up at the lights and sweeping across, the other hand on the chest, stepping side to side. */
function pointUp(pose, beat) {
  const step = Math.sin((beat * TAU) / 2)
  const hit = pulse(beat)
  const arm = Math.floor(beat / 8) % 2
  squat(pose, 0.14 + 0.1 * hit, step * 0.8)
  pose.pelvis = [0, step * 0.1, step * 0.07]
  pose.torso = [-0.05, -step * 0.15, -step * 0.06]
  pose.head = [-0.2, step * 0.2, 0]
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    if (i === arm) {
      limb.arm = [-2.2 + 0.25 * step * side, side * (0.6 + 0.4 * step * side)]
      limb.elbow = [-0.1 - 0.25 * hit, 0]
    } else {
      limb.arm = [-0.6, side * 0.2]
      limb.elbow = [-2.1, side * 0.9]
    }
  })
}

/** The twist: hips one way and shoulders the other, elbows bent and swinging, low on bent knees. */
function twist(pose, beat) {
  const turn = Math.sin(beat * Math.PI)
  squat(pose, 0.3 + 0.06 * pulse(beat), turn * 0.3)
  pose.pelvis = [0, turn * 0.45, 0]
  pose.torso = [0.1, -turn * 0.65, 0]
  pose.head = [0, turn * 0.15, 0]
  pose.legs.forEach((leg) => {
    leg.thigh[1] = turn * 0.35
  })
  pose.arms.forEach((limb, i) => {
    const side = i ? 1 : -1
    limb.arm = [-0.75 + turn * side * 0.35, side * 0.5]
    limb.elbow = [-1.5, 0]
  })
}

// --- Special dances: the Hup Club bar's (config/islandClubBar), one each, for as long as it lasts ---

/** Salsa: a step forward and back on each side, hips swinging, arms up in a frame at the shoulders. */
function salsa(pose, beat, woman) {
  const bar = beat % 4
  const side = bar < 2 ? 1 : -1
  const step = Math.sin((bar % 2) * Math.PI)
  const sway = Math.sin(beat * Math.PI)
  squat(pose, 0.14 + 0.06 * pulse(beat), sway * 0.7)
  pose.legs.forEach((leg, i) => {
    if ((i ? 1 : -1) === side) {
      leg.thigh[0] -= 0.35 * step * (bar < 2 ? 1 : -1)
      leg.knee += 0.15 * step
    }
  })
  pose.pelvis = [0, sway * 0.16, sway * (woman ? 0.24 : 0.12)]
  pose.torso = [0.02, -sway * 0.12, -sway * 0.1]
  pose.head = [-0.05, sway * 0.2, 0]
  pose.arms.forEach((limb, i) => {
    const s = i ? 1 : -1
    limb.arm = [-0.9 + 0.2 * sway * s, s * (1.1 + 0.15 * sway * s)]
    limb.elbow = [-1.3, 0]
  })
}

/** The shuffle: fast heel-toe feet, two kicks a beat, arms pumping low and bent. */
function shuffle(pose, beat) {
  const half = (beat * 2) % 2
  const which = Math.floor(beat * 2) % 2
  const kick = Math.sin((half % 1) * Math.PI)
  pose.drop = 0.12 + 0.05 * pulse(beat * 2)
  pose.legs.forEach((leg, i) => {
    const out = i === which ? kick : 0
    leg.thigh = [-0.2 - 0.55 * out, 0, (i ? 1 : -1) * 0.25 * out]
    leg.knee = 0.4 + 0.6 * out
    leg.ankle = -0.2
  })
  pose.pelvis = [0, (which ? 1 : -1) * 0.12, 0]
  pose.torso = [0.18, (which ? -1 : 1) * 0.15, 0]
  pose.head = [0.15 * pulse(beat), 0, 0]
  pose.arms.forEach((limb, i) => {
    const s = i ? 1 : -1
    limb.arm = [-0.5 - (i === which ? 0.6 : 0) * kick, s * 0.3]
    limb.elbow = [-1.6, 0]
  })
}

/** The hula: hips drawn round in big slow circles, arms flowing out to one side like waves. */
function hula(pose, beat, woman) {
  const round = (beat * TAU) / 2
  const side = Math.sin((beat * TAU) / 8)
  squat(pose, 0.24, Math.cos(round) * 0.6)
  pose.pelvis = [0.18 * Math.sin(round), 0.12 * Math.cos(round), (woman ? 0.3 : 0.22) * Math.cos(round)]
  pose.torso = [-0.08 * Math.sin(round), side * 0.15, -0.2 * Math.cos(round)]
  pose.head = [0, side * 0.25, 0.08 * Math.cos(round)]
  pose.arms.forEach((limb, i) => {
    const s = i ? 1 : -1
    const wave = Math.sin((beat * TAU) / 2 + i * 1.2)
    // Both arms reach out the way she sways, the near one high, the far one across the chest
    const toward = s * side > 0
    limb.arm = [toward ? -0.3 : -1.2, s * (toward ? 1.5 + 0.2 * wave : 0.5)]
    limb.elbow = [toward ? -0.3 - 0.3 * wave : -1.6, toward ? 0 : -s * 0.6]
  })
}

/** No gravity: dancing at half speed, lifting off the floor, arms drifting like weed under water. */
function float(pose, beat) {
  const slow = beat / 2
  const drift = Math.sin((slow * TAU) / 4)
  pose.drop = -0.22 - 0.12 * Math.sin((slow * TAU) / 2)
  pose.legs.forEach((leg, i) => {
    const swing = Math.sin((slow * TAU) / 4 + i * Math.PI)
    leg.thigh = [-0.25 * swing - 0.1, 0, 0]
    leg.knee = 0.5 + 0.3 * swing
    leg.ankle = 0.4
  })
  pose.pelvis = [0, drift * 0.2, drift * 0.12]
  pose.torso = [-0.1 + 0.1 * drift, -drift * 0.15, -drift * 0.1]
  pose.head = [-0.2, drift * 0.3, drift * 0.15]
  pose.arms.forEach((limb, i) => {
    const s = i ? 1 : -1
    const wave = Math.sin((slow * TAU) / 2 + i * 1.7)
    limb.arm = [-0.6 * wave, s * (1.6 + 0.6 * wave)]
    limb.elbow = [-0.5 - 0.4 * Math.sin((slow * TAU) / 2 + i), 0]
  })
}

/** The robot: stiff poses that snap from one to the next on every half beat, a pop through the body on each. */
function robot(pose, beat) {
  const tick = Math.floor(beat * 2)
  const pop = pulse(beat * 2)
  const pick = (list) => list[tick % list.length]
  squat(pose, 0.12 + 0.05 * pop)
  pose.torso = [0.04 * pop, pick([0, 0.4, 0, -0.4]), 0]
  pose.head = [0, pick([0.5, 0.5, -0.5, -0.5, 0, 0]), 0]
  const shapes = [
    [[-1.57, 0.2], [-1.57, 0]],
    [[0, 1.57], [-1.57, 0]],
    [[-1.57, 0.2], [0, 0]],
    [[-0.3, 1.2], [-1.57, 0]],
    [[-2.9, 0.2], [0, 0]],
  ]
  pose.arms.forEach((limb, i) => {
    const s = i ? 1 : -1
    const [arm, elbow] = shapes[(tick + i * 2) % shapes.length]
    limb.arm = [arm[0], s * arm[1]]
    limb.elbow = [elbow[0], 0]
  })
}

/** The rave: a jump on every beat, both hands pumping high over the head, head banging. */
function rave(pose, beat) {
  const air = Math.sin((beat % 1) * Math.PI)
  pose.drop = -0.22 * air + 0.1 * pulse(beat)
  pose.legs.forEach((leg) => {
    leg.thigh = [-0.3 * air, 0, 0]
    leg.knee = 0.25 + 0.5 * air
    leg.ankle = 0.3 * air
  })
  pose.torso = [0.1 * pulse(beat), 0, 0]
  pose.head = [0.35 * pulse(beat) - 0.1, 0, 0]
  pose.arms.forEach((limb, i) => {
    const s = i ? 1 : -1
    limb.arm = [-0.3, s * (2.4 + 0.4 * air)]
    limb.elbow = [-0.2 - 0.9 * pulse(beat), 0]
  })
}

/** Spinning like a star: a full turn every other bar, arms flung out wide, then a pose with a hand up. */
function spin(pose, beat, woman) {
  const at = (beat % 8) / 8
  const turning = at < 0.5
  const k = turning ? at * 2 : 1
  const eased = k * k * (3 - 2 * k)
  // A whole turn ends where it began, so holding still after it is the same as no turn at all
  pose.spin = turning ? eased * TAU : 0
  squat(pose, turning ? 0.08 : 0.16, turning ? 0 : 0.6)
  pose.pelvis = [0, 0, turning ? 0 : woman ? 0.18 : 0.08]
  pose.torso = [turning ? -0.12 : 0, 0, turning ? 0 : -0.1]
  pose.head = [turning ? -0.25 : -0.1, 0, 0]
  pose.arms.forEach((limb, i) => {
    const s = i ? 1 : -1
    if (turning) {
      limb.arm = [0, s * 1.45]
      limb.elbow = [-0.15, 0]
    } else if (i) {
      limb.arm = [-0.3, s * 2.7]
      limb.elbow = [-0.3, 0]
    } else onHip(limb, s)
  })
}

/** The bar's special dances, by the name config/islandClubBar gives them. */
export const SPECIAL_DANCES = { salsa, shuffle, hula, float, robot, rave, spin }

const HER_MOVES = [hipSway, bodyRoll, hipCircle, hairFlip, dropLow, shimmy]
const HIS_MOVES = [groove, fistPump, shoulderRock, kneeUp, pointUp, twist]
// How many beats a dancer keeps a move, and how many it takes to ease into the next
const MOVE_BEATS = 16
const EASE_BEATS = 1.5

const mix = (a, b, k) => a + (b - a) * k
const mixArray = (a, b, k) => a.map((value, i) => mix(value, b[i], k))

/** Pose `a` eased toward `b` by `k`, into `a`. */
function blend(a, b, k) {
  a.drop = mix(a.drop, b.drop, k)
  a.spin = mix(a.spin, b.spin, k)
  a.pelvis = mixArray(a.pelvis, b.pelvis, k)
  a.torso = mixArray(a.torso, b.torso, k)
  a.head = mixArray(a.head, b.head, k)
  a.legs.forEach((leg, i) => {
    leg.thigh = mixArray(leg.thigh, b.legs[i].thigh, k)
    leg.knee = mix(leg.knee, b.legs[i].knee, k)
    leg.ankle = mix(leg.ankle, b.legs[i].ankle, k)
  })
  a.arms.forEach((arm, i) => {
    arm.arm = mixArray(arm.arm, b.arms[i].arm, k)
    arm.elbow = mixArray(arm.elbow, b.arms[i].elbow, k)
  })
  return a
}

/** Sets the figure's joints (and its root's height) to `pose`. */
function apply({ root, rig }, pose) {
  root.position.y = -pose.drop
  root.rotation.y = pose.spin
  rig.pelvis.rotation.set(...pose.pelvis)
  rig.torso.rotation.set(...pose.torso)
  rig.head.rotation.set(...pose.head)
  if (rig.flow) rig.flow.rotation.set(0.06 - pose.torso[0] * 0.5, 0, -pose.torso[2] * 0.8)
  rig.legs.forEach(({ thigh, knee, ankle }, i) => {
    const leg = pose.legs[i]
    thigh.rotation.set(...leg.thigh)
    knee.rotation.set(leg.knee, 0, 0)
    ankle.rotation.set(leg.ankle, 0, 0)
  })
  rig.arms.forEach(({ arm, elbow }, i) => {
    const limb = pose.arms[i]
    arm.rotation.set(limb.arm[0], 0, limb.arm[1])
    elbow.rotation.set(limb.elbow[0], 0, limb.elbow[1])
  })
}

/** The pose a figure's joints hold now (to ease a dance in from whatever they were doing). */
function readPose({ root, rig }) {
  const angles = (object) => [object.rotation.x, object.rotation.y, object.rotation.z]
  return {
    drop: -root.position.y,
    spin: root.rotation.y,
    pelvis: angles(rig.pelvis),
    torso: angles(rig.torso),
    head: angles(rig.head),
    legs: rig.legs.map(({ thigh, knee, ankle }) => ({ thigh: angles(thigh), knee: knee.rotation.x, ankle: ankle.rotation.x })),
    arms: rig.arms.map(({ arm, elbow }) => ({ arm: [arm.rotation.x, arm.rotation.z], elbow: [elbow.rotation.x, elbow.rotation.z] })),
  }
}

/**
 * Dances a figure (buildIslander's `{ root, rig }`) at `beat`: hers sultry and hip-led, his bouncy.
 * `order` is which move this dancer starts on, so dancers side by side are on different moves;
 * `weight` (0 to 1) eases the dance over the pose the figure already holds. `special` is a dance
 * from the club's bar (SPECIAL_DANCES), danced instead of the usual ones while it lasts.
 */
export function dance(figure, beat, order = 0, weight = 1, special = null) {
  const { woman } = figure.rig
  if (SPECIAL_DANCES[special]) {
    const pose = blank()
    SPECIAL_DANCES[special](pose, beat, woman)
    apply(figure, weight < 1 ? blend(readPose(figure), pose, Math.max(0, weight)) : pose)
    return
  }
  const moves = woman ? HER_MOVES : HIS_MOVES
  const count = moves.length
  const turn = Math.floor(beat / MOVE_BEATS)
  const into = (beat % MOVE_BEATS) / EASE_BEATS
  const now = blank()
  moves[(((turn + order) % count) + count) % count](now, beat)
  if (into < 1) {
    const before = blank()
    moves[(((turn + order - 1) % count) + count) % count](before, beat)
    const k = into * into * (3 - 2 * into)
    blend(before, now, k)
    Object.assign(now, before)
  }
  apply(figure, weight < 1 ? blend(readPose(figure), now, Math.max(0, weight)) : now)
}

/**
 * The DJ at the decks: nodding on every beat, a little bounce, one hand working the decks and the
 * other either holding a headphone to the ear or, now and then, punching the air.
 */
export function deejay(figure, beat) {
  const pose = blank()
  const hit = pulse(beat)
  squat(pose, 0.08 + 0.1 * hit)
  pose.torso = [0.18, 0.05 * Math.sin(beat * Math.PI), 0]
  pose.head = [0.25 + 0.2 * hit, 0, 0.05 * Math.sin((beat * TAU) / 4)]
  const cheer = Math.floor(beat / 8) % 4 === 3
  // The left hand on the decks, scratching back and forth
  pose.arms[0].arm = [-0.95 + 0.12 * Math.sin(beat * TAU), -0.2]
  pose.arms[0].elbow = [-0.75, 0]
  if (cheer) {
    pose.arms[1].arm = [-2.5 - 0.45 * hit, 0.2]
    pose.arms[1].elbow = [-1.2 * (1 - hit) - 0.1, 0]
  } else {
    // Up at the side of the head, holding the headphone on
    pose.arms[1].arm = [-0.35, 2.25]
    pose.arms[1].elbow = [-2.2, 0]
  }
  apply(figure, pose)
}
