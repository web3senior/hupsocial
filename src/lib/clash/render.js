/**
 * @file lib/clash/render.js
 * @description Draws Hup Clash on a 2D canvas: the stage, two robot fighters and every hit effect.
 * Browser-only, no React.
 *
 * The engine steps 60 times a second (broadcast tapes keep 30); this draws at the screen's own rate,
 * blending between two snapshots so motion never steps. A fighter is a jointed rig: each engine state
 * maps to key poses, and the rig eases between them. Its look is the agent's own robot avatar
 * (colour, eyes, dome, ears, chest mark) on a body shaped by its fighting style, in the outfit its
 * owner picked.
 */

import { BOT_COLORS } from '@/lib/botAvatar'
import { CLASH_BODIES, CLASH_DEFAULT_OUTFIT, CLASH_MOVES, CLASH_SPECIALS, CLASH_STYLES, CLASH_TRAIL_COLORS, isClashOutfit, normalizeSpecials } from '@/config/clash'
import { readSnap } from '@/lib/clash/engine'

export const VIEW_W = 1280
export const VIEW_H = 720
const GROUND = 600
const D = Math.PI / 180

// --- Math ---

const lerp = (a, b, t) => a + (b - a) * t
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const EASE = {
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t) => {
    const c = 1.9
    return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
  },
}

// --- Poses (degrees; limbs from straight down, positive = toward the rival) ---

const KEYS = ['lean', 'head', 'fT', 'fS', 'bT', 'bS', 'fU', 'fF', 'bU', 'bF']
const CROUCH_LEGS = { fT: 88, fS: -128, bT: 18, bS: -118 }
const P = {
  idle: { lean: 6, head: 0, fT: 24, fS: -18, bT: -20, bS: -10, fU: 40, fF: 85, bU: 20, bF: 100 },
  idle2: { lean: 9, head: 3, fT: 30, fS: -30, bT: -26, bS: -20, fU: 46, fF: 88, bU: 26, bF: 104 },
  jabWind: { lean: 2, head: 0, fT: 24, fS: -18, bT: -20, bS: -10, fU: 22, fF: 108, bU: 20, bF: 100 },
  jab: { lean: 14, head: 4, fT: 32, fS: -14, bT: -26, bS: -6, fU: 90, fF: 0, bU: 28, bF: 100 },
  punchWind: { lean: -10, head: -2, fT: 28, fS: -24, bT: -24, bS: -14, fU: 50, fF: 80, bU: -34, bF: 108 },
  punch: { lean: 24, head: 6, fT: 40, fS: -8, bT: -34, bS: 0, fU: 20, fF: 72, bU: 92, bF: 0 },
  kickWind: { lean: -8, head: -2, fT: 74, fS: -104, bT: -10, bS: -6, fU: 44, fF: 94, bU: -20, bF: 96 },
  kick: { lean: -24, head: -6, fT: 118, fS: -6, bT: -12, bS: -4, fU: 28, fF: 100, bU: -36, bF: 92 },
  roundWind: { lean: 14, head: 4, fT: 28, fS: -20, bT: 24, bS: -112, fU: 60, fF: 70, bU: -10, bF: 100 },
  roundhouse: { lean: -32, head: -8, fT: -8, fS: -4, bT: 128, bS: -8, fU: -30, fF: 60, bU: 70, bF: 40 },
  crouch: { lean: 18, head: 6, ...CROUCH_LEGS, fU: 42, fF: 92, bU: 22, bF: 106 },
  crouchBlock: { lean: 6, head: -6, ...CROUCH_LEGS, fU: 54, fF: 118, bU: 48, bF: 124 },
  crouchJab: { lean: 24, head: 6, ...CROUCH_LEGS, fU: 88, fF: 2, bU: 26, bF: 104 },
  crouchKickWind: { lean: 10, head: 4, fT: 60, fS: -120, bT: 18, bS: -122, fU: 42, fF: 92, bU: 22, bF: 106 },
  crouchKick: { lean: -4, head: 2, fT: 78, fS: -2, bT: 18, bS: -124, fU: 40, fF: 96, bU: 20, bF: 108 },
  sweepWind: { lean: 26, head: 6, fT: 70, fS: -130, bT: 10, bS: -132, fU: -10, fF: 30, bU: 30, bF: 90 },
  sweep: { lean: 34, head: 8, fT: 94, fS: 0, bT: 6, bS: -138, fU: -24, fF: 40, bU: 34, bF: 88 },
  hurt: { lean: -24, head: -28, fT: 14, fS: -6, bT: -28, bS: -14, fU: -12, fF: 40, bU: -36, bF: 50 },
  hurtLow: { lean: -8, head: -24, ...CROUCH_LEGS, fU: -8, fF: 40, bU: -30, bF: 50 },
  block: { lean: -6, head: -8, fT: 26, fS: -32, bT: -24, bS: -22, fU: 52, fF: 118, bU: 46, bF: 122 },
  grabReach: { lean: 22, head: 4, fT: 36, fS: -10, bT: -32, bS: -4, fU: 86, fF: 12, bU: 80, bF: 18 },
  throwPose: { lean: -20, head: -12, fT: 18, fS: -10, bT: -30, bS: -10, fU: 150, fF: 10, bU: 140, bF: 20 },
  lie: { lean: 0, head: -10, fT: 6, fS: -4, bT: -8, bS: -4, fU: 170, fF: -10, bU: 150, bF: 0 },
  tumble: { lean: -10, head: -20, fT: 60, fS: -70, bT: -30, bS: -40, fU: 130, fF: 30, bU: -60, bF: 40 },
  charge: { lean: -4, head: -2, fT: 32, fS: -38, bT: -30, bS: -26, fU: -22, fF: 64, bU: -32, bF: 72 },
  blast: { lean: 12, head: 0, fT: 36, fS: -12, bT: -32, bS: -6, fU: 90, fF: -4, bU: 86, bF: 0 },
  slamWind: { lean: -14, head: -6, fT: 30, fS: -20, bT: -24, bS: -10, fU: 165, fF: 10, bU: 160, bF: 14 },
  slam: { lean: 46, head: 10, ...CROUCH_LEGS, fU: 30, fF: 0, bU: 40, bF: 0 },
  upperWind: { lean: 12, head: 4, ...CROUCH_LEGS, fU: 6, fF: 40, bU: 22, bF: 104 },
  uppercut: { lean: 10, head: -8, fT: 20, fS: -6, bT: -22, bS: -6, fU: 168, fF: -4, bU: 30, bF: 104 },
  victory: { lean: 0, head: -10, fT: 14, fS: -6, bT: -14, bS: -6, fU: 172, fF: -2, bU: 28, bF: 112 },
  dash: { lean: 34, head: 8, fT: 52, fS: -32, bT: -44, bS: -30, fU: 62, fF: 60, bU: -24, bF: 60 },
  run: { lean: 28, head: 6, fT: 40, fS: -40, bT: -40, bS: -60, fU: 70, fF: 80, bU: -40, bF: 90 },
  backdash: { lean: -20, head: -8, fT: 44, fS: -66, bT: -40, bS: -40, fU: 44, fF: 104, bU: 22, bF: 106 },
  jumpTuck: { lean: 12, head: 2, fT: 78, fS: -120, bT: 30, bS: -104, fU: 50, fF: 92, bU: 30, bF: 104 },
  jumpPunch: { lean: 22, head: 8, fT: 64, fS: -100, bT: 14, bS: -96, fU: 64, fF: -2, bU: 30, bF: 104 },
  jumpKick: { lean: -14, head: 6, fT: 96, fS: -2, bT: 8, bS: -100, fU: 26, fF: 96, bU: -24, bF: 84 },
  counter: { lean: -2, head: -4, fT: 26, fS: -34, bT: -26, bS: -24, fU: 78, fF: 84, bU: 8, bF: 122 },
  dazed: { lean: -10, head: -20, fT: 12, fS: -8, bT: -12, bS: -12, fU: -6, fF: 18, bU: -14, bF: 22 },
}
const blend = (a, b, t) => {
  const out = {}
  for (const key of KEYS) out[key] = lerp(a[key], b[key], t)
  return out
}

/**
 * Wind-up, strike, overshoot, settle: the beats every attack is drawn with. The strike snaps in
 * two frames with a small overshoot, then eases home, so hits read fast and heavy.
 */
const strike = (frame, data, wind, hit, base = P.idle, activeFrom = data.startup) => {
  const active = data.active ?? 2
  if (frame < activeFrom) return blend(base, wind, EASE.outQuad(clamp(frame / Math.max(1, activeFrom), 0, 1)))
  if (frame < activeFrom + active) return blend(wind, hit, EASE.outBack(clamp((frame - activeFrom + 1) / 2.2, 0, 1)))
  return blend(hit, base, EASE.inOutSine(clamp((frame - activeFrom - active) / Math.max(1, data.recovery ?? 10), 0, 1)))
}

// --- Looks ---

const paletteOf = (traits) => {
  const color = BOT_COLORS.find((entry) => entry.id === traits?.color) ?? BOT_COLORS[0]
  const s = (n) => Math.round(n * color.sat)
  const h = color.hue
  return {
    main: `hsl(${h} ${s(72)}% 58%)`,
    mid: `hsl(${h} ${s(62)}% 47%)`,
    dark: `hsl(${h} ${s(56)}% 34%)`,
    light: `hsl(${h} ${s(100)}% 92%)`,
    glow: `hsl(${h} ${s(100)}% 76%)`,
    eye: `hsl(${(h + 160) % 360} 100% 78%)`,
  }
}

/** Everything the renderer needs to draw one side, worked out once. */
export const fighterLook = ({ name, style, specials, special, traits, outfit, voice }) => {
  const st = CLASH_STYLES[style] ?? CLASH_STYLES.striker
  return {
    name: String(name ?? '').slice(0, 24),
    style: CLASH_STYLES[style] ? style : 'striker',
    specials: normalizeSpecials(specials ?? special),
    voice: voice ?? null,
    scale: st.scale,
    body: CLASH_BODIES[style] ?? CLASH_BODIES.striker,
    traits: traits ?? {},
    outfit: isClashOutfit(outfit) ? outfit : CLASH_DEFAULT_OUTFIT,
    colors: paletteOf(traits),
    trail: CLASH_TRAIL_COLORS[(isClashOutfit(outfit) ? outfit : CLASH_DEFAULT_OUTFIT).trail],
  }
}

// --- Rig ---

const BASE = { torso: 62, upper: 36, fore: 36, thigh: 46, shin: 46, headW: 52, headH: 46 }

const sizesOf = (look) => {
  const s = look.scale
  const b = look.body
  return {
    torso: BASE.torso * s * b.torso,
    upper: BASE.upper * s * b.arm,
    fore: BASE.fore * s * b.arm,
    thigh: BASE.thigh * s * b.leg,
    shin: BASE.shin * s * b.leg,
    limb: s * b.limb,
    chest: 52 * s * b.chest,
    fist: 12 * s * b.fist,
    headW: BASE.headW * s,
    headH: BASE.headH * s,
    s,
  }
}

const footDrop = (p, z) =>
  Math.max(z.thigh * Math.cos(p.fT * D) + z.shin * Math.cos((p.fT + p.fS) * D), z.thigh * Math.cos(p.bT * D) + z.shin * Math.cos((p.bT + p.bS) * D))

const skeleton = (p, z, facing) => {
  const dir = (a, len) => [Math.sin(a * D) * facing * len, Math.cos(a * D) * len]
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
  const up = [Math.sin(p.lean * D) * facing, -Math.cos(p.lean * D)]
  const neck = [up[0] * z.torso, up[1] * z.torso]
  const sh = [up[0] * z.torso * 0.86, up[1] * z.torso * 0.86]
  const fKnee = dir(p.fT, z.thigh)
  const bKnee = dir(p.bT, z.thigh)
  const fElbow = add(sh, dir(p.fU, z.upper))
  const bElbow = add(sh, dir(p.bU, z.upper))
  const ha = (p.lean + p.head) * D
  return {
    neck,
    sh,
    up,
    fKnee,
    fFoot: add(fKnee, dir(p.fT + p.fS, z.shin)),
    bKnee,
    bFoot: add(bKnee, dir(p.bT + p.bS, z.shin)),
    fElbow,
    fHand: add(fElbow, dir(p.fU + p.fF, z.fore)),
    bElbow,
    bHand: add(bElbow, dir(p.bU + p.bF, z.fore)),
    head: add(neck, [Math.sin(ha) * facing * 24 * z.s, -Math.cos(ha) * 24 * z.s]),
    headAngle: ha * facing,
  }
}

// --- Engine state → pose ---

const STRIKES = {
  jab: [P.jabWind, P.jab],
  punch: [P.punchWind, P.punch],
  kick: [P.kickWind, P.kick],
  roundhouse: [P.roundWind, P.roundhouse],
  sweep: [P.sweepWind, P.sweep, P.crouch],
  'crouch-jab': [P.crouch, P.crouchJab, P.crouch],
  'crouch-kick': [P.crouchKickWind, P.crouchKick, P.crouch],
  uppercut: [P.upperWind, P.uppercut, P.crouch],
  throw: [P.jabWind, P.grabReach],
  super: [P.charge, P.punch],
  finisher: [P.charge, P.uppercut],
  rising: [P.upperWind, P.uppercut],
  beam: [P.charge, P.blast],
  slam: [P.slamWind, P.slam],
  teleport: [P.charge, P.kick],
}

/** The pose for one fighter at a fractional frame. */
const poseFor = (f, look, mem, t) => {
  const frame = f.frame
  const bob = () => blend(P.idle, P.idle2, (Math.sin(t * 0.009 + (mem.seed ?? 0)) + 1) / 2)
  switch (f.state) {
    case 'walk': {
      const p = bob()
      const ph = t * 0.022 * (f.backwards ? -1 : 1)
      p.fT += 22 * Math.sin(ph)
      p.bT -= 22 * Math.sin(ph)
      p.fS -= 18 * Math.max(0, Math.cos(ph))
      p.bS -= 18 * Math.max(0, -Math.cos(ph))
      return p
    }
    case 'run': {
      const p = { ...P.run }
      const ph = t * 0.034
      p.fT += 38 * Math.sin(ph)
      p.bT -= 38 * Math.sin(ph)
      p.fS -= 40 * Math.max(0, Math.cos(ph))
      p.bS -= 40 * Math.max(0, -Math.cos(ph))
      p.fU -= 40 * Math.sin(ph)
      p.bU += 40 * Math.sin(ph)
      return p
    }
    case 'crouch':
      return blend(P.crouch, { ...P.crouch, lean: 22 }, (Math.sin(t * 0.009) + 1) / 2)
    case 'block':
      return P.block
    case 'crouch-block':
      return P.crouchBlock
    case 'blockstun':
      return f.crouching ? P.crouchBlock : P.block
    case 'hitstun':
      return f.crouching ? P.hurtLow : P.hurt
    case 'backdash':
      return P.backdash
    case 'jump':
      if (f.move === 'jump-kick') return blend(P.jumpTuck, P.jumpKick, EASE.outBack(clamp(f.airFrame / 4, 0, 1)))
      if (f.move === 'jump-punch') return blend(P.jumpTuck, P.jumpPunch, EASE.outBack(clamp(f.airFrame / 3, 0, 1)))
      return blend(P.idle, P.jumpTuck, EASE.outQuad(clamp(frame / 6, 0, 1)))
    case 'juggle':
      return blend(P.hurt, P.tumble, clamp(mem.since / 300, 0, 1))
    case 'down':
    case 'ko':
      return P.lie
    case 'getup':
      return blend(P.lie, P.crouch, EASE.outQuad(clamp(mem.since / 360, 0, 1)))
    case 'dazed': {
      const sway = Math.sin(t * 0.006)
      return { ...P.dazed, lean: P.dazed.lean + sway * 10, head: P.dazed.head + sway * 14 }
    }
    case 'victory':
      return blend(P.idle, P.victory, EASE.outBack(clamp(mem.since / 400, 0, 1)))
    case 'move':
      break
    default:
      return bob()
  }
  if (f.move === 'throw-hold') return blend(P.grabReach, P.throwPose, EASE.outQuad(clamp(frame / 6, 0, 1)))
  if (f.move === 'counter') {
    const data = CLASH_SPECIALS.counter
    return frame < data.startup + data.active ? P.counter : blend(P.counter, P.idle, (frame - data.startup - data.active) / data.recovery)
  }
  const data = CLASH_MOVES[f.move] ?? CLASH_SPECIALS[f.move]
  if (f.move === 'charge') {
    return frame < data.startup ? blend(P.idle, P.charge, frame / data.startup) : frame < data.startup + data.active ? P.dash : blend(P.dash, P.idle, (frame - data.startup - data.active) / data.recovery)
  }
  const beats = STRIKES[f.move]
  if (!beats || !data) return bob()
  return strike(frame, data, beats[0], beats[1], beats[2] ?? P.idle)
}

// Artwork is in rig-local units. Each part faces right and mirrors with its joint.
const chassisArt = {
  brawler: {
    helmet: [
      ['dark', 'M-32 -16 L-24 -26 H17 L28 -18 L34 -8 V12 L22 23 H-19 L-32 13 Z'],
      ['main', 'M-30 -14 L-23 -23 H16 L29 -14 L34 -7 L14 -11 L-18 -6 L-26 4 Z'],
      ['light', 'M-24 -21 H15 L21 -17 H-26 Z'],
      ['mid', 'M-19 8 L23 5 L29 12 L18 23 H-13 L-23 16 Z'],
      ['ink', 'M-13 13 H16 L12 17 H-10 Z'],
    ],
    hull: [
      ['dark', 'M-41 -56 L-28 -70 L18 -67 L39 -53 L34 -29 L21 -12 L12 1 H-16 L-34 -24 Z'],
      ['main', 'M-39 -53 L-27 -66 L16 -63 L36 -51 L27 -36 L4 -31 L-21 -37 Z'],
      ['light', 'M-35 -54 L-26 -63 L12 -61 L-17 -55 Z'],
      ['mid', 'M-21 -33 L4 -27 L25 -32 L18 -16 L1 -11 L-14 -16 Z'],
      ['ink', 'M-30 -51 L-24 -53 L-15 -43 L-21 -42 Z M-20 -53 L-14 -55 L-5 -45 L-11 -44 Z'],
    ],
    hand: [
      ['dark', 'M-23 -11 L-14 -18 L13 -19 L23 -10 V10 L13 18 H-12 L-23 9 Z'],
      ['main', 'M-12 -15 L12 -16 L19 -9 V5 L11 11 H-10 L-16 4 Z'],
      ['light', 'M-11 -13 L10 -14 L15 -10 L-10 -7 Z'],
      ['mid', 'M-20 1 L-12 -3 L-5 7 L-8 13 H-16 Z'],
    ],
  },
  striker: {
    helmet: [
      ['dark', 'M-41 -19 L-19 -17 L-8 -25 Q16 -28 27 -10 L31 3 L20 15 L5 22 L-18 14 L-25 2 Z'],
      ['main', 'M-45 -26 L-15 -20 Q13 -30 23 -15 L30 -6 L7 -11 L-18 -4 Z'],
      ['light', 'M-39 -22 L-11 -17 L8 -20 L-5 -13 L-19 -11 Z'],
      ['mid', 'M-27 -1 L-8 8 L18 6 L12 14 L-4 18 L-20 11 Z'],
    ],
    hull: [
      ['dark', 'M-26 -61 L-15 -68 L15 -62 L22 -47 L10 -26 L6 -1 H-9 L-13 -27 Z'],
      ['main', 'M-34 -65 L-14 -62 L12 -59 L21 -49 L6 -29 L-11 -37 Z'],
      ['light', 'M-28 -61 L-12 -56 L7 -52 L-2 -48 Z'],
      ['mid', 'M-16 -35 L5 -26 L3 -14 L-10 -21 Z'],
    ],
    hand: [
      ['dark', 'M-16 -7 L-5 -13 L12 -11 L18 -4 L15 7 L2 13 L-12 9 Z'],
      ['main', 'M-11 -8 L7 -10 L15 -5 L12 4 L1 8 L-9 5 Z'],
      ['light', 'M-7 -7 L8 -8 L12 -5 L-3 -3 Z'],
    ],
  },
  grappler: {
    helmet: [
      ['dark', 'M-26 10 V-6 A26 23 0 0 1 26 -6 V10 L17 21 H-17 Z'],
      ['main', 'M-23 -5 A23 20 0 0 1 23 -5 L17 -9 H-13 Z'],
      ['light', 'M-17 -14 Q-7 -26 9 -20 Q-5 -19 -12 -13 Z'],
      ['mid', 'M-28 9 H27 L20 22 H-18 Z'],
    ],
    hull: [
      ['dark', 'M-34 -42 Q-34 -68 -6 -70 Q19 -75 31 -51 Q43 -26 24 -12 Q11 3 -9 -3 Q-36 -7 -34 -42 Z'],
      ['main', 'M-28 -46 Q-26 -66 -7 -66 Q18 -69 28 -48 L32 -36 Q9 -22 -29 -32 Z'],
      ['light', 'M-25 -49 Q-21 -63 -4 -63 Q-18 -57 -18 -48 Z'],
      ['mid', 'M-29 -27 Q2 -17 29 -31 L26 -21 Q2 -9 -26 -18 Z'],
      ['light', 'M-24 -14 Q0 -5 21 -16 L15 -9 Q-2 -3 -21 -10 Z'],
    ],
    hand: [
      ['dark', 'M-19 -13 L-4 -20 L17 -22 L23 -17 L7 -10 L1 -2 L10 5 L24 2 L19 14 L2 19 L-16 12 Z'],
      ['main', 'M-16 -10 L-4 -17 L14 -19 L3 -13 L-5 -3 L3 7 L17 7 L9 13 L-4 14 L-15 7 Z'],
      ['light', 'M-12 -9 L-3 -15 L4 -15 L-8 -5 Z'],
    ],
  },
  gorilla: {
    helmet: [
      ['dark', 'M-32 2 Q-33 -24 -11 -28 Q13 -33 26 -14 L30 3 Q38 9 34 22 Q24 32 5 25 L-10 18 Q-30 21 -32 2 Z'],
      ['main', 'M-30 -6 Q-24 -29 -3 -25 L23 -15 L29 -6 L8 -10 L-8 -7 Z'],
      ['mid', 'M0 9 Q20 3 31 9 Q39 20 24 24 L7 20 Z'],
      ['dark', 'M15 10 L20 9 L19 13 Z M24 9 L29 10 L25 14 Z'],
    ],
    hull: [
      ['dark', 'M-43 -48 Q-48 -72 -28 -76 Q-5 -82 24 -66 Q42 -61 38 -41 L20 -16 L12 -3 L-12 0 L-22 -23 Z'],
      ['main', 'M-39 -52 Q-40 -72 -23 -72 Q0 -76 28 -58 L34 -45 L8 -36 L-12 -41 Z'],
      ['light', 'M-37 -57 Q-34 -73 -17 -69 L6 -63 Q-21 -65 -37 -57 Z'],
      ['mid', 'M-18 -32 L7 -27 L27 -39 L14 -11 L-7 -7 Z'],
    ],
    hand: [
      ['dark', 'M-19 -9 Q-15 -19 -3 -17 L16 -14 Q25 -9 22 4 L18 13 L11 12 L6 16 L-1 14 L-7 16 L-17 10 Z'],
      ['main', 'M-16 -7 Q-12 -15 -3 -13 L16 -10 L19 -2 L8 2 L-13 4 Z'],
      ['light', 'M-13 -8 L-5 -12 L12 -9 L14 -6 Z'],
    ],
  },
  trickster: {
    helmet: [
      ['dark', 'M-37 17 L-28 -6 L-9 -34 L9 -24 L28 -5 L29 7 L13 16 L5 27 L-12 16 Z'],
      ['main', 'M-35 13 L-26 -7 L-9 -31 L7 -23 L26 -5 L4 -12 L-14 -5 Z'],
      ['light', 'M-28 2 L-10 -25 L-4 -21 L-15 -10 Z'],
      ['mid', 'M-19 6 L4 10 L24 4 L12 16 L5 23 L-7 16 Z'],
    ],
    hull: [
      ['dark', 'M-19 -63 L4 -69 L23 -53 L12 -30 L-1 12 L-11 -1 L-34 20 L-25 -8 L-46 4 L-30 -31 Z'],
      ['mid', 'M-19 -55 L0 -56 L-10 -20 L-37 -2 L-23 -27 Z'],
      ['main', 'M-22 -58 L3 -66 L22 -53 L9 -33 L-13 -18 L-7 -37 L-30 -26 Z'],
      ['light', 'M-20 -55 L3 -62 L14 -55 L-4 -53 L-20 -43 Z'],
    ],
    hand: [
      ['dark', 'M-14 -7 L-4 -14 L12 -12 L20 -17 L15 -5 L5 3 L17 0 L9 10 L-3 14 L-13 7 Z'],
      ['main', 'M-10 -7 L-3 -11 L10 -10 L2 -1 L9 -1 L-2 9 L-11 4 Z'],
    ],
  },
}

const paths = new Map()
const createFighterPainter = (ctx) => {
  const drawPart = (layers, colors, facing, scale) => {
    ctx.save()
    ctx.scale(facing * scale, scale)
    for (const [tone, outline] of layers) {
      if (!paths.has(outline)) paths.set(outline, new Path2D(outline))
      ctx.fillStyle = colors[tone] ?? '#191c2a'
      ctx.fill(paths.get(outline))
    }
    ctx.restore()
  }

  const limb = (pts, width, color) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
    ctx.stroke()
  }

  // A dark actuator stays visible between the two beveled armor shells as a joint bends.
  const plate = (a, b, width, base, rim) => {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const length = Math.hypot(dx, dy)
    ctx.save()
    ctx.translate(...a)
    ctx.rotate(Math.atan2(dy, dx))
    ctx.scale(length, width)
    ctx.fillStyle = base
    ctx.beginPath()
    ctx.moveTo(0.12, -0.30)
    ctx.lineTo(0.30, -0.54)
    ctx.lineTo(0.76, -0.42)
    ctx.lineTo(0.90, -0.20)
    ctx.lineTo(0.84, 0.32)
    ctx.lineTo(0.32, 0.49)
    ctx.lineTo(0.12, 0.24)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = rim
    ctx.beginPath()
    ctx.moveTo(0.12, -0.30)
    ctx.lineTo(0.30, -0.54)
    ctx.lineTo(0.76, -0.42)
    ctx.lineTo(0.33, -0.26)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  const fist = (look, z, at, facing, front) => {
    const r = z.fist * (look.outfit.gloves === 'boxing' ? 1.12 : look.outfit.gloves === 'wraps' ? 0.92 : 0.95)
    const colors = front ? look.colors : { ...look.colors, main: look.colors.mid, light: look.colors.main }
    const covering = look.outfit.gloves === 'boxing' ? { ...colors, main: front ? '#f55555' : '#c53c46' } : colors
    ctx.save()
    ctx.translate(...at)
    drawPart(chassisArt[look.style].hand, covering, facing, r / 14)
    ctx.restore()
    if (look.outfit.gloves === 'wraps') {
      ctx.strokeStyle = 'rgba(255,255,255,.85)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(at[0] - r * 0.7, at[1] - r * 0.3)
      ctx.lineTo(at[0] + r * 0.7, at[1] - r * 0.3)
      ctx.moveTo(at[0] - r * 0.7, at[1] + r * 0.3)
      ctx.lineTo(at[0] + r * 0.7, at[1] + r * 0.3)
      ctx.stroke()
    }
    if (look.outfit.gloves === 'claws') {
      ctx.strokeStyle = '#f2f5f8'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      for (const off of [-0.55, 0, 0.55]) {
        ctx.moveTo(at[0] + facing * r * 0.6, at[1] + off * r)
        ctx.lineTo(at[0] + facing * r * 1.6, at[1] + off * r * 1.3)
      }
      ctx.stroke()
    }
  }

  const head = (look, z, f) => {
    const { traits, colors } = look
    const w = z.headW
    const h = z.headH
    const fx0 = f.facing * 3
    ctx.fillStyle = colors.main
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 4
    // Dome on top, drawn first so the head covers its base
    switch (traits.dome) {
      case 'brain':
        ctx.fillStyle = colors.light
        for (const dx of [-0.22, 0, 0.22]) {
          ctx.beginPath()
          ctx.arc(dx * w, -h / 2, w * 0.17, Math.PI, 0)
          ctx.fill()
        }
        break
      case 'core':
        ctx.fillStyle = colors.glow
        ctx.beginPath()
        ctx.arc(0, -h / 2 - 2, w * 0.18, Math.PI, 0)
        ctx.fill()
        break
      case 'bolt':
        ctx.fillStyle = '#ffd257'
        ctx.beginPath()
        ctx.moveTo(4, -h / 2 - 20)
        ctx.lineTo(-8, -h / 2 - 4)
        ctx.lineTo(0, -h / 2 - 4)
        ctx.lineTo(-4, -h / 2 + 4)
        ctx.lineTo(10, -h / 2 - 10)
        ctx.lineTo(2, -h / 2 - 10)
        ctx.closePath()
        ctx.fill()
        break
      case 'chip':
        ctx.fillStyle = colors.light
        ctx.fillRect(-w * 0.18, -h / 2 - 9, w * 0.36, 10)
        break
      default:
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 3.5
        ctx.beginPath()
        ctx.moveTo(0, -h / 2)
        ctx.lineTo(4 * f.facing, -h / 2 - 14)
        ctx.stroke()
        ctx.fillStyle = '#ffc940'
        ctx.beginPath()
        ctx.arc(4 * f.facing, -h / 2 - 16, 4.5, 0, Math.PI * 2)
        ctx.fill()
    }
    // Ears
    ctx.fillStyle = colors.mid
    if (traits.ears === 'pods' || traits.ears === 'headset') {
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.ellipse((side * w) / 2, 2, 6 * z.s, 10 * z.s, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    if (traits.ears === 'antennas') {
      ctx.strokeStyle = colors.light
      ctx.lineWidth = 3
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.moveTo((side * w) / 2, -4)
        ctx.lineTo(side * (w / 2 + 10), -18)
        ctx.stroke()
      }
    }
    drawPart(chassisArt[look.style].helmet, colors, f.facing, z.s)
    if (traits.ears === 'headset') {
      ctx.strokeStyle = '#1b1f26'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.arc(0, 0, w / 2 + 2, Math.PI * 1.1, Math.PI * 1.9)
      ctx.stroke()
    }
    // Face plate
    ctx.fillStyle = '#0c0e12'
    ctx.beginPath()
    ctx.roundRect(-19 * z.s + fx0, -8 * z.s, 38 * z.s, 16 * z.s, 7 * z.s)
    ctx.fill()
    ctx.fillStyle = colors.eye
    ctx.strokeStyle = colors.eye
    ctx.lineWidth = 3
    const ex = 7 * z.s
    switch (traits.eyes) {
      case 'visor':
        ctx.fillRect(-14 * z.s + fx0, -3 * z.s, 28 * z.s, 5 * z.s)
        break
      case 'pill':
        for (const side of [-1, 1]) {
          ctx.beginPath()
          ctx.roundRect(side * ex - 2.5 * z.s + fx0, -5 * z.s, 5 * z.s, 9 * z.s, 2.5 * z.s)
          ctx.fill()
        }
        break
      case 'happy':
        for (const side of [-1, 1]) {
          ctx.beginPath()
          ctx.arc(side * ex + fx0, 2 * z.s, 4 * z.s, Math.PI * 1.15, Math.PI * 1.85)
          ctx.stroke()
        }
        break
      case 'sleepy':
        for (const side of [-1, 1]) {
          ctx.beginPath()
          ctx.moveTo(side * ex - 4 * z.s + fx0, 0)
          ctx.lineTo(side * ex + 4 * z.s + fx0, 0)
          ctx.stroke()
        }
        break
      case 'wink':
        ctx.beginPath()
        ctx.arc(-ex + fx0, -1 * z.s, 3.6 * z.s, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(ex - 4 * z.s + fx0, 0)
        ctx.lineTo(ex + 4 * z.s + fx0, 0)
        ctx.stroke()
        break
      default:
        for (const side of [-1, 1]) {
          ctx.beginPath()
          ctx.arc(side * ex + fx0, -1 * z.s, 3.6 * z.s, 0, Math.PI * 2)
          ctx.fill()
        }
    }
    ctx.save()
    ctx.translate(fx0, 14 * z.s)
    ctx.scale(z.s, z.s)
    ctx.strokeStyle = colors.dark
    ctx.lineWidth = 2.5
    ctx.beginPath()
    if (traits.mouth === 'grill') {
      for (const x of [-5, 0, 5]) {
        ctx.moveTo(x, -2)
        ctx.lineTo(x - 1, 2)
      }
    } else if (traits.mouth === 'smile') {
      ctx.arc(0, -3, 6, 0.15 * Math.PI, 0.85 * Math.PI)
    } else if (traits.mouth === 'o') {
      ctx.arc(0, 0, 3, 0, Math.PI * 2)
    }
    ctx.stroke()
    ctx.restore()
    if (traits.cheeks === 'blush') {
      ctx.fillStyle = 'rgba(255,120,150,.55)'
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(side * w * 0.32 + fx0, 13 * z.s, 4 * z.s, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  const chestMark = (look, z, sk, facing) => {
    const cx = sk.neck[0] * 0.62 + facing * 10 * z.s
    const cy = sk.neck[1] * 0.62
    ctx.fillStyle = look.colors.light
    ctx.strokeStyle = look.colors.light
    ctx.lineWidth = 2.5
    switch (look.traits.chest) {
      case 'heart':
        ctx.beginPath()
        ctx.arc(cx - 3, cy - 2, 3.5, 0, Math.PI * 2)
        ctx.arc(cx + 3, cy - 2, 3.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(cx - 6.5, cy)
        ctx.lineTo(cx, cy + 7)
        ctx.lineTo(cx + 6.5, cy)
        ctx.fill()
        break
      case 'bolt':
        ctx.beginPath()
        ctx.moveTo(cx + 2, cy - 8)
        ctx.lineTo(cx - 4, cy + 1)
        ctx.lineTo(cx + 1, cy + 1)
        ctx.lineTo(cx - 2, cy + 8)
        ctx.lineTo(cx + 5, cy - 2)
        ctx.lineTo(cx, cy - 2)
        ctx.closePath()
        ctx.fill()
        break
      case 'dots':
        for (const dx of [-5, 0, 5]) {
          ctx.beginPath()
          ctx.arc(cx + dx, cy, 2, 0, Math.PI * 2)
          ctx.fill()
        }
        break
      default:
        ctx.beginPath()
        ctx.moveTo(cx - 6, cy - 5)
        ctx.lineTo(cx, cy - 5)
        ctx.lineTo(cx, cy + 5)
        ctx.lineTo(cx + 6, cy + 5)
        ctx.stroke()
    }
  }

  return (look, z, f, pose, spin, since, scarfPhase, alpha = 1, ghost = null) => {
    const c = ghost ? { main: ghost, mid: ghost, dark: ghost, light: ghost } : look.colors
    const lying = f.state === 'down' || f.state === 'ko' || f.state === 'juggle' || f.state === 'getup'
    const hipY = lying
      ? GROUND - Math.max(16 * z.s, f.y + 16 * z.s) - (f.state === 'getup' ? lerp(0, footDrop(P.crouch, z) - 16 * z.s, EASE.outQuad(clamp(since / 360, 0, 1))) : 0)
      : GROUND - footDrop(pose, z) - f.y
    const sk = skeleton(pose, z, f.facing)
    const o = [0, 0]
    ctx.globalAlpha = alpha
    if (!ghost) {
      ctx.fillStyle = 'rgba(0,0,0,.45)'
      ctx.beginPath()
      ctx.ellipse(f.x, GROUND + 6, 62 * z.s * (1 - Math.min(0.6, f.y / 400)), 12 * z.s, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.save()
    ctx.translate(f.x, hipY)
    ctx.rotate(spin)
    // Scarf trails behind the neck
    if (!ghost && look.outfit.gear === 'scarf') {
      const sway = Math.sin(scarfPhase) * 8
      limb([sk.neck, [sk.neck[0] - f.facing * 30, sk.neck[1] + 6 + sway], [sk.neck[0] - f.facing * 56, sk.neck[1] + 14 - sway]], 9 * z.s, '#ff4d5e')
    }
    const joint = ghost || '#222335'
    const leg = (knee, foot, base, rim) => {
      limb([o, knee, foot], 14 * z.limb, joint)
      plate(o, knee, 26 * z.limb, base, rim)
      plate(knee, foot, 24 * z.limb, base, rim)
      const toe = [foot[0] + f.facing * 10 * z.s, foot[1]]
      limb([foot, toe], 12 * z.limb, base)
    }
    leg(sk.bKnee, sk.bFoot, c.dark, c.mid)
    limb([sk.sh, sk.bElbow, sk.bHand], 19 * z.limb, c.dark)
    if (!ghost) fist(look, z, sk.bHand, f.facing, false)
    limb([o, sk.neck], z.chest * 0.58, joint)
    ctx.save()
    ctx.rotate(Math.atan2(sk.neck[0], -sk.neck[1]))
    drawPart(chassisArt[look.style].hull, c, f.facing, z.s)
    ctx.restore()
    if (!ghost) {
      chestMark(look, z, sk, f.facing)
      if (look.outfit.gear === 'belt') limb([[-sk.up[0] * -4 - 14 * z.s, 6], [14 * z.s, 6]], 9 * z.s, '#ffc940')
    }
    leg(sk.fKnee, sk.fFoot, c.mid, c.light)
    ctx.save()
    ctx.translate(sk.head[0], sk.head[1])
    ctx.rotate(sk.headAngle)
    if (ghost) {
      drawPart(chassisArt[look.style].helmet, c, f.facing, z.s)
    } else head(look, z, f)
    ctx.restore()
    limb([sk.sh, sk.fElbow, sk.fHand], 12 * z.limb, joint)
    plate(sk.sh, sk.fElbow, 24 * z.limb, c.main, c.light)
    plate(sk.fElbow, sk.fHand, 23 * z.limb, c.mid, c.light)
    if (!ghost && look.outfit.gear === 'pads') {
      ctx.fillStyle = look.colors.dark
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.ellipse(sk.sh[0], sk.sh[1], 17 * z.s, 11 * z.s, f.facing * 0.3, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    if (!ghost) fist(look, z, sk.fHand, f.facing, true)
    ctx.restore()
    ctx.globalAlpha = 1
  }
}

export const paintFighterPortrait = (canvas, fighter, mirrored = false) => {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const look = fighterLook(fighter)
  const poses = { gorilla: P.grabReach, brawler: P.counter, striker: P.jab, grappler: P.grabReach, trickster: P.kickWind }
  ctx.save()
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const scale = Math.min(canvas.width / 260, canvas.height / 280)
  ctx.translate(canvas.width / 2 + (mirrored ? 16 : -16) * scale, canvas.height - 20 * scale)
  ctx.scale(mirrored ? -scale : scale, scale)
  ctx.translate(0, -GROUND)
  createFighterPainter(ctx)(look, sizesOf(look), { x: 0, y: 0, facing: 1 }, poses[look.style], 0, 0, 0)
  ctx.restore()
}

// --- The view ---

/**
 * A renderer bound to one canvas and one pair of fighters.
 * @param {HTMLCanvasElement} canvas
 * @param {{home: object, away: object}} looks From fighterLook().
 */
export const createClashView = (canvas, sourceLooks, { audio = null } = {}) => {
  // Two fighters in the same colour can't be told apart: the away side changes, not the agent
  const sameColor = (sourceLooks.home.traits?.color ?? 'lavender') === (sourceLooks.away.traits?.color ?? 'lavender')
  const swap = sourceLooks.home.traits?.color === 'sky' ? 'rose' : 'sky'
  const looks = sameColor ? { ...sourceLooks, away: { ...sourceLooks.away, colors: paletteOf({ color: swap }) } } : sourceLooks
  const ctx = canvas.getContext('2d')
  const sizes = { home: sizesOf(looks.home), away: sizesOf(looks.away) }
  const memory = { home: { seed: 0, state: '', since: 0, lag: null }, away: { seed: 1.7, state: '', since: 0, lag: null } }
  const fx = { sparks: [], dusts: [], rings: [], numbers: [], ghosts: [], banners: [], combos: [], parts: [], shake: 0, flash: 0, dim: 0, dimTarget: 0, zoomPunch: 0, aura: { home: 0, away: 0 } }
  const cam = { x: 500, z: 1.4 }
  const hud = { round: 1, wins: { home: 0, away: 0 }, time: 45, label: '' }
  let scale = 1
  let last = 0
  let lastFighters = null

  const venues = {
    brawler: { name: 'IRONWORKS', sky: '#22182c', haze: '#8d4145', horizon: '#ffc06a', floor: '#382831', grid: '#61434c', neon: '#ffa756' },
    striker: { name: 'SKY CIRCUIT', sky: '#101c42', haze: '#386a98', horizon: '#95edf3', floor: '#192d43', grid: '#35526a', neon: '#7ee8fa' },
    grappler: { name: 'THE FOUNDRY', sky: '#0c272d', haze: '#346761', horizon: '#c3d890', floor: '#1c3531', grid: '#3d5850', neon: '#a9e798' },
    gorilla: { name: 'JUNGLE BASIN', sky: '#102f30', haze: '#527d65', horizon: '#eed597', floor: '#514230', grid: '#74634a', neon: '#cee69d' },
    trickster: { name: 'NIGHT SIGNAL', sky: '#161337', haze: '#613c87', horizon: '#ec95c7', floor: '#292039', grid: '#554064', neon: '#ea9aff' },
  }
  const venue = venues[looks.away.style] ?? venues.striker

  // A skyline drawn once
  const skyline = (() => {
    const c = document.createElement('canvas')
    c.width = 2400
    c.height = 460
    const g = c.getContext('2d')
    let x = 0
    let seed = 7
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    if (looks.away.style === 'gorilla') {
      for (const layer of [0, 1]) {
        g.fillStyle = layer ? '#204838' : '#426957'
        g.strokeStyle = g.fillStyle
        for (let trunk = -80; trunk < c.width + 100; trunk += 80 + rand() * 95) {
          const crown = 160 + layer * 25 + rand() * 100
          const lean = rand() * 50 - 25
          g.lineWidth = 10 + layer * 7
          g.beginPath()
          g.moveTo(trunk + lean, c.height)
          g.quadraticCurveTo(trunk - lean, crown + 85, trunk, crown)
          g.stroke()
          g.lineWidth = 3
          g.beginPath()
          g.moveTo(trunk, crown)
          g.bezierCurveTo(trunk + 20, crown + 124, trunk + 72, crown + 90, trunk + 110, crown - 8)
          g.stroke()
          for (let leaf = -3; leaf <= 3; leaf++) {
            g.beginPath()
            g.ellipse(trunk + leaf * 15, crown + Math.abs(leaf) * 4, 50, 12, leaf * 0.21, 0, Math.PI * 2)
            g.fill()
          }
        }
      }
      return c
    }
    while (x < 2400) {
      const w = 54 + rand() * 92
      const roof = 195 + rand() * 140
      g.fillStyle = venue.sky
      g.fillRect(x, roof, w, 460 - roof)
      g.strokeStyle = venue.sky
      g.lineWidth = 5
      if (looks.away.style === 'brawler') {
        for (const offset of [0.18, 0.47]) {
          const height = 36 + rand() * 80
          g.fillRect(x + w * offset, roof - height, 10, height)
          g.fillStyle = venue.neon
          g.fillRect(x + w * offset, roof - height + 6, 10, 3)
          g.fillStyle = venue.sky
        }
      } else if (looks.away.style === 'grappler') {
        g.beginPath()
        g.ellipse(x + w / 2, roof, w / 2, 25, 0, Math.PI, 2 * Math.PI)
        g.fill()
        g.fillRect(x + w - 2, roof + 26, 30, 8)
      } else if (looks.away.style === 'trickster') {
        g.beginPath()
        g.moveTo(x + w * 0.25, roof)
        g.lineTo(x + w * 0.57, roof - 78)
        g.lineTo(x + w * 0.75, roof)
        g.fill()
        g.fillStyle = venue.neon
        g.fillRect(x + w * 0.57 - 1, roof - 79, 3, 3)
      } else {
        g.fillRect(x + w * 0.1, roof - 16, w * 0.7, 16)
        g.fillStyle = venue.neon
        g.fillRect(x, roof + 4, w, 2)
      }
      g.fillStyle = 'rgba(255,218,168,.42)'
      for (let row = roof + 15; row < 450; row += 22) {
        for (let col = x + 8; col < x + w - 8; col += 16) {
          if (rand() < 0.25) g.fillRect(col, row, 6, 5)
        }
      }
      x += w + rand() * 12
    }
    return c
  })()

  const resize = (cssWidth, cssHeight, dpr) => {
    canvas.width = Math.round(cssWidth * dpr)
    canvas.height = Math.round(cssHeight * dpr)
    scale = (cssWidth / VIEW_W) * dpr
  }

  // --- Effects ---

  const burst = (x, y, n, colors, power = 1) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const v = (220 + Math.random() * 520) * power
      fx.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 0, max: 260 + Math.random() * 260, color: colors[i % colors.length], w: 2 + Math.random() * 3 * power })
    }
  }
  const dust = (x, n, big = 1) => {
    for (let i = 0; i < n; i++) fx.dusts.push({ x: x + (Math.random() - 0.5) * 80 * big, y: GROUND - 4, vx: (Math.random() - 0.5) * 260 * big, r: 10 + Math.random() * 18 * big, life: 0, max: 500 + Math.random() * 400 })
  }
  const ring = (x, y, color, size = 1) => fx.rings.push({ x, y, r: 10, vr: 520 * size, life: 0, max: 280, color })
  const number = (x, y, text, color = '#ffe27a', now) => fx.numbers.push({ x, y, text, color, t0: now })

  /** A big word across the screen: ROUND 2, FIGHT!, K.O. */
  const banner = (text, opts = {}, now = last) => {
    fx.banners.push({ text, t0: now, dur: 1100, size: 110, color: '#fff', stroke: '#14081f', ...opts })
    if (opts.say) audio?.announce(opts.say)
  }

  // --- Shatter: a finished robot comes apart into its parts and a spray of gears ---

  const shatter = (side, f, now) => {
    const look = looks[side]
    const z = sizes[side]
    const cx = f.x
    const cy = GROUND - footDrop(P.dazed, z) - 40
    const away = side === 'home' ? -1 : 1
    const kick = (spread, lift) => ({ vx: (away * (120 + Math.random() * 260) + (Math.random() - 0.5) * spread) * 1, vy: -(260 + Math.random() * lift), spin: (Math.random() - 0.5) * 14 })
    const parts = [
      { kind: 'head', x: cx, y: cy - z.torso - 20 * z.s, w: z.headW, h: z.headH, color: look.colors.main, ...kick(200, 520) },
      { kind: 'box', x: cx, y: cy - z.torso / 2, w: z.chest, h: z.torso, color: look.colors.main, ...kick(120, 260) },
    ]
    for (let i = 0; i < 4; i++) parts.push({ kind: 'bar', x: cx + (Math.random() - 0.5) * 30, y: cy - Math.random() * z.torso, w: 22 * z.limb, h: z.thigh, color: i < 2 ? look.colors.mid : look.colors.dark, ...kick(300, 420) })
    for (let i = 0; i < 14; i++) parts.push({ kind: 'gear', x: cx + (Math.random() - 0.5) * 40, y: cy - Math.random() * z.torso, r: 5 + Math.random() * 7, color: i % 3 === 0 ? '#ffc940' : '#c9d1db', ...kick(520, 620) })
    for (const part of parts) {
      part.angle = 0
      part.rest = false
    }
    fx.parts.push(...parts.map((part) => ({ ...part, side, look })))
    memory[side].shattered = true
    burst(cx, cy - 40, 40, ['#ffffff', look.trail, '#ffc940', look.colors.main], 1.6)
    ring(cx, cy - 40, '#ffffff', 2)
    audio?.play('shatter')
    void now
  }

  const stepParts = (s) => {
    for (const part of fx.parts) {
      if (part.rest) continue
      part.vy += 1400 * s
      part.x += part.vx * s
      part.y += part.vy * s
      part.angle += part.spin * s
      const floor = GROUND - (part.kind === 'gear' ? part.r : 8)
      if (part.y > floor) {
        part.y = floor
        part.vy *= -0.38
        part.vx *= 0.7
        part.spin *= 0.6
        if (Math.abs(part.vy) < 60) {
          part.vy = 0
          part.rest = Math.abs(part.vx) < 20
        }
      }
    }
  }

  const drawParts = () => {
    for (const part of fx.parts) {
      ctx.save()
      ctx.translate(part.x, part.y)
      ctx.rotate(part.angle)
      ctx.fillStyle = part.color
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 2.5
      if (part.kind === 'gear') {
        ctx.beginPath()
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2
          ctx.lineTo(Math.cos(a) * part.r * 1.3, Math.sin(a) * part.r * 1.3)
          ctx.lineTo(Math.cos(a + 0.4) * part.r, Math.sin(a + 0.4) * part.r)
        }
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = '#1b1f26'
        ctx.beginPath()
        ctx.arc(0, 0, part.r * 0.35, 0, Math.PI * 2)
        ctx.fill()
      } else if (part.kind === 'head') {
        ctx.beginPath()
        ctx.roundRect(-part.w / 2, -part.h / 2, part.w, part.h, 14)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#0c0e12'
        ctx.beginPath()
        ctx.roundRect(-part.w * 0.36, -part.h * 0.16, part.w * 0.72, part.h * 0.32, 6)
        ctx.fill()
        ctx.strokeStyle = '#ff3b4f'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(-part.w * 0.22, -4)
        ctx.lineTo(-part.w * 0.1, 4)
        ctx.moveTo(-part.w * 0.1, -4)
        ctx.lineTo(-part.w * 0.22, 4)
        ctx.moveTo(part.w * 0.1, -4)
        ctx.lineTo(part.w * 0.22, 4)
        ctx.moveTo(part.w * 0.22, -4)
        ctx.lineTo(part.w * 0.1, 4)
        ctx.stroke()
      } else {
        ctx.beginPath()
        ctx.roundRect(-part.w / 2, -part.h / 2, part.w, part.h, Math.min(part.w, part.h) / 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }

  /**
   * Plays an engine event's effects and sounds. Returns how long the action should freeze
   * (hit-stop, ms) and any slow motion the driver should apply.
   */
  const event = (e, now, fighters = lastFighters) => {
    const side = e.side
    const ex = e.x ?? 500
    const ey = GROUND - (e.y ?? 150)
    audio?.event(e, looks)
    switch (e.type) {
      case 'hit': {
        const heavy = e.damage >= 9
        burst(ex, ey, heavy ? 26 : 12, heavy ? ['#fff6c8', '#ffe27a', '#ff9d3a'] : ['#fff6c8', '#ffe27a'], heavy ? 1.25 : 0.85)
        ring(ex, ey, heavy ? '#ffe27a' : '#fff6c8', heavy ? 1.3 : 0.7)
        number(ex, ey - 30, `-${e.damage}`, '#ffe27a', now)
        if (e.combo >= 2 && side) fx.combos.push({ side, n: e.combo, t0: now })
        fx.shake = Math.max(fx.shake, heavy ? 13 : 5)
        if (heavy) fx.zoomPunch = Math.max(fx.zoomPunch, 0.05)
        return { stop: heavy ? 110 : 50 }
      }
      case 'block':
        burst(ex, ey, 12, ['#bff3ff', '#5fd0ff', '#ffffff'], 0.8)
        ring(ex, ey, '#5fd0ff', 0.9)
        fx.shake = Math.max(fx.shake, 3)
        return { stop: 40 }
      case 'armor':
        burst(ex, ey, 10, ['#ffb36b', '#ffffff'], 0.7)
        number(ex, ey - 34, 'ARMOR', '#ffb36b', now)
        return { stop: 50 }
      case 'throw':
        burst(ex, ey, 16, ['#ffffff', '#ffe27a'], 1)
        number(ex, ey - 40, 'THROW', '#ff9d3a', now)
        fx.shake = Math.max(fx.shake, 10)
        return { stop: 90 }
      case 'counter':
        burst(ex, ey, 20, ['#e46bff', '#ffffff'], 1.1)
        ring(ex, ey, '#e46bff', 1.4)
        number(ex, ey - 40, 'COUNTER!', '#f1b2ff', now)
        fx.shake = Math.max(fx.shake, 14)
        return { stop: 140 }
      case 'special': {
        fx.aura[side] = now + 420
        banner(`${looks[side].name.toUpperCase()} · ${(CLASH_SPECIALS[e.special]?.name ?? 'Special').toUpperCase()}`, { size: 40, color: looks[side].trail, dur: 900, y: 200 }, now)
        return {}
      }
      case 'impact':
        burst(ex, GROUND - (e.y ?? 100), 18, [looks[side].trail, '#ffffff'], 1)
        return {}
      case 'teleport':
        burst(ex, GROUND - 110, 18, [looks[side].trail, '#ffffff'], 0.9)
        ring(ex, GROUND - 110, looks[side].trail, 1.2)
        return {}
      case 'super':
        fx.flash = 0.5
        fx.dimTarget = 0.55
        fx.zoomPunch = 0.14
        fx.aura[side] = now + 700
        banner('SUPER', { size: 120, color: '#ffc940', stroke: '#3a1600', dur: 1000 }, now)
        setTimeout(() => {
          fx.dimTarget = 0
        }, 700)
        return { stop: 260 }
      case 'dazed':
        banner('FINISH IT', { size: 120, color: '#ff3b4f', stroke: '#fff', dur: 2600 }, now)
        fx.dimTarget = 0.35
        return {}
      case 'finisherStart':
        fx.dimTarget = 0.75
        fx.zoomPunch = 0.18
        fx.aura[side] = now + 900
        return { slow: { factor: 0.4, ms: 600 } }
      case 'finisher': {
        fx.flash = 1
        fx.shake = 28
        fx.zoomPunch = 0.24
        const loser = side === 'home' ? 'away' : 'home'
        if (fighters?.[loser]) shatter(loser, fighters[loser], now)
        banner('FINISHER', { size: 150, color: '#e46bff', stroke: '#fff', dur: 2800 }, now)
        setTimeout(() => {
          fx.dimTarget = 0
        }, 2200)
        return { stop: 160, slow: { factor: 0.3, ms: 1600 } }
      }
      case 'collapse':
        fx.dimTarget = 0
        dust(ex, 16, 1.4)
        return {}
      case 'ko':
        fx.flash = 0.6
        fx.shake = Math.max(fx.shake, 18)
        if (!e.finish) banner('K.O.', { size: 180, color: '#ff3b4f', stroke: '#fff', dur: 2400 }, now)
        return { stop: 180, slow: { factor: 0.35, ms: 1000 } }
      case 'land':
        dust(ex, e.hard ? 22 : 12, e.hard ? 1.8 : 1.2)
        ring(ex, GROUND - 10, '#ffffff', e.hard ? 1.8 : 1.2)
        fx.shake = Math.max(fx.shake, e.hard ? 22 : 12)
        return { stop: e.hard ? 110 : 60 }
      case 'time':
        banner('TIME', { size: 150, color: '#ffc940', dur: 1800 }, now)
        return {}
      default:
        return {}
    }
  }

  // --- Drawing ---

  const paint = createFighterPainter(ctx)
  const drawFighter = (side, f, pose, spin, alpha, ghost) =>
    paint(looks[side], sizes[side], f, pose, spin, memory[side].since, last * 0.012 + memory[side].seed, alpha, ghost)

  // The sky and the neon sign are painted once; only the moon and the parallax move each frame
  const skyCanvas = (() => {
    const c = document.createElement('canvas')
    c.width = VIEW_W
    c.height = VIEW_H
    const g = c.getContext('2d')
    const grd = g.createLinearGradient(0, 0, 0, VIEW_H)
    grd.addColorStop(0, venue.sky)
    grd.addColorStop(0.55, venue.haze)
    grd.addColorStop(0.82, venue.horizon)
    g.fillStyle = grd
    g.fillRect(0, 0, VIEW_W, VIEW_H)
    return c
  })()
  const signCanvas = (() => {
    const c = document.createElement('canvas')
    c.width = 340
    c.height = 120
    const g = c.getContext('2d')
    g.translate(30, 29)
    g.fillStyle = '#14081f'
    g.strokeStyle = venue.neon
    g.lineWidth = 3
    g.beginPath()
    g.roundRect(0, 0, 280, 62, 12)
    g.fill()
    g.stroke()
    g.font = '900 34px system-ui, "Segoe UI", sans-serif'
    g.textAlign = 'center'
    g.shadowColor = venue.neon
    g.shadowBlur = 18
    g.fillStyle = '#ffe1f7'
    g.fillText(venue.name, 140, 43, 255)
    return c
  })()
  const floorGradient = ctx.createLinearGradient(0, GROUND - 180, 0, GROUND + 240)
  floorGradient.addColorStop(0, venue.floor)
  floorGradient.addColorStop(1, '#0e0a15')

  const drawStage = () => {
    ctx.drawImage(skyCanvas, 0, 0, VIEW_W, VIEW_H)
    ctx.fillStyle = 'rgba(255,217,160,.55)'
    ctx.beginPath()
    ctx.arc(250 - (cam.x - 500) * 0.05, 150, 44, 0, Math.PI * 2)
    ctx.fill()
  }

  const drawBackdrop = () => {
    ctx.save()
    ctx.translate((cam.x - 500) * 0.55, 0)
    ctx.drawImage(skyline, -800, GROUND - 610)
    ctx.globalAlpha = 0.9 + Math.sin(last * 0.01) * 0.1
    ctx.drawImage(signCanvas, 590, 241)
    ctx.globalAlpha = 1
    ctx.restore()
    ctx.fillStyle = floorGradient
    ctx.fillRect(-1400, GROUND - 180, 3800, 600)
    ctx.strokeStyle = venue.grid
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let i = -10; i <= 10; i++) {
      ctx.moveTo(500 + i * 60, GROUND - 180)
      ctx.lineTo(500 + i * 260, GROUND + 240)
    }
    for (const y of [GROUND - 120, GROUND - 40, GROUND + 60]) {
      ctx.moveTo(-1400, y)
      ctx.lineTo(2400, y)
    }
    ctx.stroke()
    ctx.fillStyle = venue.neon
    ctx.fillRect(-1400, GROUND - 182, 3800, 4)
  }

  const drawEffects = (now, projectiles) => {
    for (const d of fx.dusts) {
      ctx.fillStyle = `rgba(200,180,220,${0.35 * (1 - d.life / d.max)})`
      ctx.beginPath()
      ctx.arc(d.x, d.y - d.r * 0.4, d.r, 0, Math.PI * 2)
      ctx.fill()
    }
    for (const r of fx.rings) {
      ctx.strokeStyle = r.color
      ctx.globalAlpha = 1 - r.life / r.max
      ctx.lineWidth = 5 * (1 - r.life / r.max) + 1
      ctx.beginPath()
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    ctx.lineCap = 'round'
    for (const p of fx.sparks) {
      ctx.strokeStyle = p.color
      ctx.globalAlpha = 1 - p.life / p.max
      ctx.lineWidth = p.w
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    for (const [x, y, sideCode] of projectiles) {
      const color = looks[sideCode === 0 ? 'home' : 'away'].trail
      const px = x
      const py = GROUND - y
      const g = ctx.createRadialGradient(px, py, 0, px, py, 46)
      g.addColorStop(0, '#ffffff')
      g.addColorStop(0.3, color)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(px, py, 46, 0, Math.PI * 2)
      ctx.fill()
      if (Math.random() < 0.8) fx.sparks.push({ x: px, y: py + (Math.random() - 0.5) * 20, vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.5) * 120, life: 0, max: 240, color, w: 3 })
    }
    ctx.textAlign = 'center'
    for (const n of fx.numbers) {
      const t = (now - n.t0) / 900
      ctx.globalAlpha = 1 - Math.max(0, (t - 0.6) / 0.4)
      const sc = t < 0.15 ? EASE.outBack(t / 0.15) : 1
      ctx.font = `900 ${Math.max(1, Math.round(32 * sc))}px system-ui, "Segoe UI", sans-serif`
      ctx.lineWidth = 5
      ctx.strokeStyle = '#2a1000'
      ctx.strokeText(n.text, n.x, n.y - t * 50)
      ctx.fillStyle = n.color
      ctx.fillText(n.text, n.x, n.y - t * 50)
    }
    ctx.globalAlpha = 1
  }

  const drawAura = (side, f, now) => {
    if (fx.aura[side] < now) return
    const z = sizes[side]
    const cy = GROUND - footDrop(P.idle, z) - f.y - 40
    const r = 140 + Math.sin(now * 0.03) * 14
    const g = ctx.createRadialGradient(f.x, cy, 10, f.x, cy, r)
    g.addColorStop(0, `${looks[side].trail}99`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(f.x, cy, r, 0, Math.PI * 2)
    ctx.fill()
    if (Math.random() < 0.5) fx.sparks.push({ x: f.x + (Math.random() - 0.5) * 150, y: GROUND - 10, vx: 0, vy: -420 - Math.random() * 300, life: 0, max: 380, color: looks[side].trail, w: 3 })
  }

  const bar = (x, y, w, h, value, lagValue, mirror) => {
    ctx.fillStyle = 'rgba(0,0,0,.55)'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 6)
    ctx.fill()
    const fill = (v, color) => {
      const vw = Math.max(0, w * v)
      if (vw < 1) return
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.roundRect(mirror ? x + w - vw : x, y, vw, h, 5)
      ctx.fill()
    }
    fill(lagValue, '#ff3b4f')
    const g = ctx.createLinearGradient(0, y, 0, y + h)
    g.addColorStop(0, '#8ff7c0')
    g.addColorStop(1, '#2fcf7f')
    fill(value, g)
    ctx.strokeStyle = 'rgba(255,255,255,.85)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 6)
    ctx.stroke()
  }

  const drawHud = (fighters, now) => {
    for (const side of ['home', 'away']) {
      const left = side === 'home'
      const f = fighters[side]
      const look = looks[side]
      const max = CLASH_STYLES[look.style].hp
      const mem = memory[side]
      mem.lag = mem.lag === null ? f.hp : f.hp > mem.lag ? f.hp : mem.lagHold > now ? mem.lag : Math.max(f.hp, mem.lag - 0.6)
      if (mem.lastHp !== undefined && f.hp < mem.lastHp) mem.lagHold = now + 500
      mem.lastHp = f.hp
      const px = left ? 28 : VIEW_W - 28 - 62
      ctx.fillStyle = look.colors.main
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.roundRect(px, 22, 62, 62, 15)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#0c0e12'
      ctx.beginPath()
      ctx.roundRect(px + 15, 46, 32, 12, 6)
      ctx.fill()
      ctx.fillStyle = look.colors.eye
      ctx.beginPath()
      ctx.arc(px + 23, 52, 3, 0, Math.PI * 2)
      ctx.arc(px + 39, 52, 3, 0, Math.PI * 2)
      ctx.fill()
      const bx = left ? 104 : VIEW_W - 104 - 440
      ctx.textAlign = left ? 'left' : 'right'
      ctx.fillStyle = '#fff'
      ctx.font = '800 21px system-ui, "Segoe UI", sans-serif'
      const nameText = look.name.toUpperCase()
      ctx.fillText(nameText, left ? bx : bx + 440, 40)
      const nameWidth = ctx.measureText(nameText).width
      ctx.font = '600 12px system-ui, "Segoe UI", sans-serif'
      ctx.fillStyle = '#d7dde5'
      ctx.fillText(CLASH_STYLES[look.style].name, left ? bx + nameWidth + 10 : bx + 440 - nameWidth - 10, 40)
      bar(bx, 48, 440, 20, f.hp / max, mem.lag / max, !left)
      const ex = left ? bx : bx + 440 - 180
      ctx.fillStyle = 'rgba(0,0,0,.5)'
      ctx.beginPath()
      ctx.roundRect(ex, 76, 180, 8, 4)
      ctx.fill()
      const eg = ctx.createLinearGradient(ex, 0, ex + 180, 0)
      eg.addColorStop(0, '#8a5cff')
      eg.addColorStop(1, '#e46bff')
      ctx.fillStyle = eg
      const ew = (180 * f.energy) / 100
      if (ew >= 1) {
        ctx.beginPath()
        ctx.roundRect(left ? ex : ex + 180 - ew, 76, ew, 8, 4)
        ctx.fill()
      }
      if (f.energy >= 100) {
        ctx.fillStyle = '#f1b2ff'
        ctx.font = '800 11px system-ui, "Segoe UI", sans-serif'
        ctx.fillText('SUPER READY', left ? ex + 190 : ex - 10, 85)
      }
      for (let i = 0; i < 2; i++) {
        const cx = left ? bx + 440 - 10 - i * 18 : bx + 10 + i * 18
        ctx.beginPath()
        ctx.arc(cx, 81, 6, 0, Math.PI * 2)
        if (i < hud.wins[side]) {
          ctx.fillStyle = '#ffc940'
          ctx.fill()
        } else {
          ctx.strokeStyle = '#fff'
          ctx.lineWidth = 2
          ctx.stroke()
        }
      }
    }
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ffc940'
    ctx.font = '800 12px system-ui, "Segoe UI", sans-serif'
    ctx.fillText(hud.label || `ROUND ${hud.round}`, VIEW_W / 2, 32)
    ctx.fillStyle = '#fff'
    ctx.font = '900 52px system-ui, "Segoe UI", sans-serif'
    ctx.fillText(String(Math.max(0, hud.time)), VIEW_W / 2, 82)

    const combo = fx.combos.at(-1)
    if (combo) {
      const t = (now - combo.t0) / 1000
      const sc = t < 0.12 ? EASE.outBack(t / 0.12) : 1
      ctx.save()
      ctx.translate(combo.side === 'home' ? 160 : VIEW_W - 160, 250)
      ctx.rotate(-0.1)
      ctx.scale(sc, sc)
      ctx.globalAlpha = 1 - Math.max(0, (t - 0.7) / 0.3)
      ctx.font = '900 64px system-ui, "Segoe UI", sans-serif'
      ctx.lineWidth = 8
      ctx.strokeStyle = '#a5560b'
      ctx.strokeText(`${combo.n} HITS`, 0, 0)
      ctx.fillStyle = '#ffc940'
      ctx.fillText(`${combo.n} HITS`, 0, 0)
      ctx.font = '900 20px system-ui, "Segoe UI", sans-serif'
      ctx.fillStyle = '#fff'
      ctx.fillText(`${looks[combo.side].name.toUpperCase()} COMBO`, 0, 30)
      ctx.restore()
      ctx.globalAlpha = 1
    }

    for (const b of fx.banners) {
      const t = (now - b.t0) / b.dur
      const sc = t < 0.18 ? EASE.outBack(t / 0.18) : 1
      ctx.save()
      ctx.translate(VIEW_W / 2, b.y ?? VIEW_H / 2 - 20)
      ctx.scale(sc, sc)
      ctx.globalAlpha = 1 - Math.max(0, (t - 0.8) / 0.2)
      ctx.font = `900 italic ${b.size}px system-ui, "Segoe UI", sans-serif`
      ctx.textAlign = 'center'
      ctx.lineWidth = b.size / 9
      ctx.strokeStyle = b.stroke
      ctx.strokeText(b.text, 0, b.size * 0.35)
      ctx.fillStyle = b.color
      ctx.fillText(b.text, 0, b.size * 0.35)
      if (b.sub) {
        ctx.font = '700 22px system-ui, "Segoe UI", sans-serif'
        ctx.fillStyle = '#fff'
        ctx.fillText(b.sub, 0, b.size * 0.35 + 46)
      }
      ctx.restore()
      ctx.globalAlpha = 1
    }
  }

  // --- Frame ---

  const step = (dt) => {
    const s = dt / 1000
    for (const p of fx.sparks) {
      p.life += dt
      p.x += p.vx * s
      p.y += p.vy * s
      p.vx *= 0.9
      p.vy = p.vy * 0.9 + 900 * s
    }
    fx.sparks = fx.sparks.filter((p) => p.life < p.max)
    for (const d of fx.dusts) {
      d.life += dt
      d.x += d.vx * s
      d.vx *= 0.94
      d.r += 30 * s
    }
    fx.dusts = fx.dusts.filter((d) => d.life < d.max)
    for (const r of fx.rings) {
      r.life += dt
      r.r += r.vr * s
    }
    fx.rings = fx.rings.filter((r) => r.life < r.max)
    fx.numbers = fx.numbers.filter((n) => last - n.t0 < 900)
    fx.ghosts = fx.ghosts.filter((g) => last - g.t0 < 260)
    fx.banners = fx.banners.filter((b) => last - b.t0 < b.dur)
    fx.combos = fx.combos.filter((c) => last - c.t0 < 1000)
    stepParts(s)
    fx.shake *= Math.pow(0.0015, s)
    fx.flash *= Math.pow(0.004, s)
    fx.zoomPunch *= Math.pow(0.25, s)
    fx.dim = lerp(fx.dim, fx.dimTarget, 1 - Math.pow(0.002, s))
  }

  /** Blends two snapshots of one fighter for drawing. */
  const between = (a, b, alpha) => {
    const fa = readSnap(a)
    const fb = readSnap(b)
    const same = fa.state === fb.state && fa.move === fb.move
    return {
      ...fb,
      x: lerp(fa.x, fb.x, alpha),
      y: lerp(fa.y, fb.y, alpha),
      frame: same ? lerp(fa.frame, fb.frame, alpha) : fb.frame,
      stunLeft: 10,
      facing: fb.facing,
    }
  }

  /**
   * Draws one screen frame.
   * @param {object} a The earlier snapshot.
   * @param {object} b The later snapshot.
   * @param {number} alpha 0..1 between them.
   * @param {number} now performance.now()
   */
  const render = (a, b, alpha, now) => {
    const dt = last ? Math.min(50, now - last) : 16
    last = now
    step(dt)
    const fighters = { home: between(a.home, b.home, alpha), away: between(a.away, b.away, alpha) }
    lastFighters = fighters
    hud.time = b.time

    for (const side of ['home', 'away']) {
      const mem = memory[side]
      const f = fighters[side]
      if (mem.state !== f.state) {
        mem.state = f.state
        mem.stateAt = now
      }
      mem.since = now - mem.stateAt
      if ((f.state === 'run' || f.state === 'backdash' || (f.state === 'move' && ['finisher', 'charge', 'super', 'rising', 'roundhouse'].includes(f.move))) && Math.random() < 0.7) {
        fx.ghosts.push({ side, f: { ...f }, pose: poseFor(f, looks[side], mem, now), t0: now })
      }
    }

    const mid = (fighters.home.x + fighters.away.x) / 2
    const dist = Math.abs(fighters.home.x - fighters.away.x)
    cam.x = lerp(cam.x, clamp(mid, 360, 640), 1 - Math.pow(0.02, dt / 1000))
    cam.z = lerp(cam.z, clamp(1.62 - dist / 900, 1.28, 1.5), 1 - Math.pow(0.05, dt / 1000))

    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    drawStage()
    const sx = (Math.random() - 0.5) * fx.shake * 2
    const sy = (Math.random() - 0.5) * fx.shake * 2
    const z = cam.z + fx.zoomPunch
    const world = () => {
      ctx.translate(VIEW_W / 2 + sx, 470 + sy)
      ctx.scale(z, z)
      ctx.translate(-cam.x, -480)
    }
    ctx.save()
    world()
    drawBackdrop()
    ctx.restore()
    if (fx.dim > 0.01) {
      ctx.fillStyle = `rgba(6,2,14,${fx.dim})`
      ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    }
    ctx.save()
    world()
    for (const side of ['home', 'away']) drawAura(side, fighters[side], now)
    for (const g of fx.ghosts) drawFighter(g.side, g.f, g.pose, 0, 0.32 * (1 - (now - g.t0) / 260), looks[g.side].trail)
    // Whoever is attacking is drawn in front
    const order = fighters.home.state === 'move' ? ['away', 'home'] : ['home', 'away']
    for (const side of order) {
      const f = fighters[side]
      const mem = memory[side]
      if (mem.shattered || f.state === 'shattered') continue
      const lieAngle = -f.facing * (Math.PI / 2)
      // Juggled bodies tumble while high and settle flat as they come down
      const spin =
        f.state === 'juggle'
          ? lieAngle * clamp(mem.since / 380, 0, 1) - f.facing * Math.PI * 2 * clamp(f.y / 160, 0, 1) * clamp(mem.since / 600, 0, 1)
          : f.state === 'down' || f.state === 'ko'
            ? lieAngle
            : f.state === 'getup'
              ? lieAngle * (1 - EASE.outQuad(clamp(mem.since / 360, 0, 1)))
              : 0
      drawFighter(side, f, poseFor(f, looks[side], mem, now), spin, f.vanished ? 0.12 : 1)
    }
    drawParts()
    drawEffects(now, b.p ?? [])
    ctx.restore()
    drawHud(fighters, now)
    if (fx.flash > 0.01) {
      ctx.fillStyle = `rgba(255,255,255,${fx.flash})`
      ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    }
  }

  return {
    resize,
    render,
    event,
    banner: (text, opts) => banner(text, opts, last),
    audio,
    setHud: (next) => Object.assign(hud, next),
    reset: () => {
      for (const side of ['home', 'away']) Object.assign(memory[side], { state: '', since: 0, lag: null, lastHp: undefined, shattered: false })
      fx.parts = []
      fx.dimTarget = 0
    },
  }
}
