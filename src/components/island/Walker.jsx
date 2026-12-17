'use client'

/**
 * @file components/island/Walker.jsx
 * @description Getting around Hup Island, after Zentra's colony navigation. Two modes:
 *   walk  the visitor as a little beach-goer, WASD/arrows (or the touch pad) to move, Shift to
 *         run, Space to jump; the camera follows from behind and dragging swings it round. With
 *         auto camera on, it trails you as if on a string: walking off to a side swings it round
 *         after you, walking straight on or back leaves it be (and it waits a moment after a drag)
 *   map   an overview of the whole island to orbit, pan and zoom
 * Movement asks `footingAt` for every step: decks, land and shallow water carry you, deeper water
 * you swim (slower, no jumping, and a deck is too high to climb back onto from the sea), and the
 * edge of the world stops you. `Person` is the avatar, shared with other walkers. A magic mushroom
 * (mushroomWorld) changes how you move while it lasts: your size, pace and jump, steering you off
 * course or swapping the controls.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { PLOT_RADIUS } from '@/config/islandPlots'
import { CLUB, CLUB_FLOOR, SOLID_LISTS, SPAWN, deckAt, footingAt, groundAt, heightAt } from './terrain'
import { findDrink } from '@/config/islandClubBar'
import { emoteSeconds, findEmote } from './islandSocial'
import { buildIslander, islanderLook, parseStyle } from './islanderFigure'
import { findWear } from '@/config/islandWardrobe'
import { effectMotion, findMushroomEffect } from './mushroomWorld'
import { EffectShow } from './MushroomEffect'
import { CROWD, VISITOR } from './crowd'
import { takeKnock } from './coveDanger'
import { ROWBOAT, boardAt, boatFits, landingNear, nearDock } from './boatWorld'
import { RowboatModel, strokeAt } from './Rowboat'
import { dance } from './clubDance'
import { clubBeat } from './clubLive'

const MOVEMENT = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space'])
const WALK_SPEED = 4.2
const RUN = 2.2
const GRAVITY = 18
const JUMP = 6.5
const FOLLOW = 6
// How close and how far the follow camera zooms (wheel, pinch, + and -), in metres, and what it looks
// at: the head from the usual distance, sinking toward the waist as it closes in, so the whole figure
// (down to the flip-flops) stays in reach
const FOLLOW_NEAR = 1.3
const FOLLOW_FAR = 16
const LOOK_HEIGHT = 1.4
const LOOK_HEIGHT_NEAR = 0.8
// + and - zoom in and out; 0 goes back to the usual distance
const ZOOM_KEYS = { Equal: -1, NumpadAdd: -1, Minus: 1, NumpadSubtract: 1 }
const zoomed = (distance, factor) => Math.max(FOLLOW_NEAR, Math.min(FOLLOW_FAR, distance * factor))
// Swimming is slower than walking, and Shift is a sprint stroke rather than a run
const SWIM_SPEED = 0.7
const SWIM_SPRINT = 1.5
// While swimming the camera tilts this share of the way toward its steepest, so it looks down
// over bridge rails, yet every drag still moves it
const SWIM_LIFT = 0.3
const MAX_PITCH = 1.15
// Auto camera: how long it leaves the view alone after you drag it yourself
const AUTO_TURN_PAUSE_MS = 2000
// Stepping down further than this is a fall (off a deck into the sea, say), not a step
const DROP = 0.6
// How far the legs turn (radians of stride) per metre covered: walking, the same tempo as everyone
// else on the island (People's 9 a second at walking pace); running, longer strides rather than
// frantic ones; swimming, a slow kick
const STRIDE_WALK = 9 / WALK_SPEED
const STRIDE_RUN = 1.45
const STRIDE_SWIM = 2.2
// How quickly the body and the camera settle onto the ground's height, so a bump or a deck's edge is
// a step rather than a jolt, and how quickly the body turns to face the way it walks
const SETTLE = 25
const TURN = 12
// Rowing: top speed (m/s, half that astern), Shift for a harder pull, how fast the boat turns (rad/s),
// how quickly it gathers way while you row and loses it drifting, and the stroke rate (rad/s of phase)
const ROW_SPEED = 3.2
const ROW_SPRINT = 1.6
const ROW_TURN = 1.1
const ROW_GATHER = 1.4
const ROW_DRIFT = 0.6
const ROW_STROKE = [4, 5.5]
// How often the Walker says whether it's by the boat or in one (IslandWorld's Row / Get out button), s
const BOAT_CHECK = 0.2
const MAP_VIEW = new THREE.Vector3(72, 165, 190)
// A press on the map counts as a tap (go there) when it's this quick and moves no further, in ms and px
const TAP_MS = 450
const TAP_SLOP = 6
// What a walker holds while a panel has the keyboard
const NO_KEYS = new Set()
// How close two walkers' middles come before you bump (two bodies' worth, a little under so the
// others' slightly late positions don't stop you short), and how far apart in height they must be
// to pass over or under each other (a jump, a deck)
const PERSONAL_SPACE = 0.6
const OVERHEAD = 1.2

// --- The avatar ---

const hash = (text) => [...String(text)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
// The body tips flat around the hips to swim
export const HIP = 1.1
const SWIM_TILT = 1.25
// How high the hip rests over the ground lying on their back
const LIE_HIP = 0.14
/** The shortest turn from angle a to angle b. */
const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
/** The mushroom effect someone is under right now (`effect` as presence has it), or null once it's worn off. */
const effectNow = (effect) => (effect && Date.now() < effect.until ? findMushroomEffect(effect.e) : null)
// A hiccup: a little hop this often (seconds), lasting this long
const HICCUP_EVERY = 2.4
const HICCUP_HOP = 0.35

// Name tags: small, just over the head, fading out between these distances from the camera
const TAG_HEIGHT = 0.17
const TAG_FADE = [18, 28]
// The status dot on a name tag: here, or away
const HERE = '#4ade80'
const AWAY = '#fbbf24'

/**
 * A small name tag drawn once to a canvas, as a sprite that always faces the camera: a status dot
 * (green here, amber away), the name, and "Away" after it while they are. It fades out with
 * distance, so a crowd far off isn't a wall of names. `y` is its height over the feet (a dog's
 * is lower).
 */
export function NameTag({ name, away = false, y = 2.2 }) {
  const sprite = useRef(null)
  const here = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera }) => {
    if (!sprite.current) return
    sprite.current.getWorldPosition(here)
    const distance = camera.position.distanceTo(here)
    const [near, far] = TAG_FADE
    const opacity = Math.max(0, Math.min(1, (far - distance) / (far - near)))
    sprite.current.material.opacity = opacity
    sprite.current.visible = opacity > 0.01
  })
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    const scale = 2
    const font = `600 ${22 * scale}px system-ui, sans-serif`
    const context = canvas.getContext('2d')
    context.font = font
    const pad = 14 * scale
    const dot = 6 * scale
    const gap = 8 * scale
    const suffix = away ? ' · Away' : ''
    const nameWidth = context.measureText(name).width
    const width = Math.ceil(pad + dot * 2 + gap + nameWidth + context.measureText(suffix).width + pad)
    canvas.width = width
    canvas.height = 40 * scale
    const middle = canvas.height / 2
    context.font = font
    context.fillStyle = away ? 'rgba(48, 36, 12, 0.6)' : 'rgba(20, 24, 32, 0.45)'
    context.beginPath()
    context.roundRect(0, 0, width, canvas.height, 20 * scale)
    context.fill()
    context.fillStyle = away ? AWAY : HERE
    context.beginPath()
    context.arc(pad + dot, middle, dot, 0, Math.PI * 2)
    context.fill()
    context.textBaseline = 'middle'
    context.textAlign = 'left'
    const textX = pad + dot * 2 + gap
    context.fillStyle = '#ffffff'
    context.fillText(name, textX, middle + scale)
    if (suffix) {
      context.fillStyle = AWAY
      context.fillText(suffix, textX + nameWidth, middle + scale)
    }
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return { map, aspect: width / canvas.height }
  }, [name, away])
  useEffect(() => () => texture.map.dispose(), [texture])
  return (
    <sprite ref={sprite} position-y={y} scale={[TAG_HEIGHT * texture.aspect, TAG_HEIGHT, 1]} renderOrder={10}>
      <spriteMaterial map={texture.map} depthTest={false} transparent />
    </sprite>
  )
}

// Canvas pixels to metres for a speech bubble: big enough to read from the follow camera
const PX = 0.36 / 80

/** Breaks a line into rows that fit `width` on `context`, at most `rows` of them (the last one cut with …). */
function wrapLine(context, text, width, rows) {
  const lines = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (context.measureText(next).width <= width) {
      line = next
      continue
    }
    if (line) lines.push(line)
    line = word
    // A single word wider than the bubble is cut where it runs out
    while (context.measureText(line).width > width) {
      let cut = line.length - 1
      while (cut > 1 && context.measureText(line.slice(0, cut)).width > width) cut--
      lines.push(line.slice(0, cut))
      line = line.slice(cut)
    }
  }
  if (line) lines.push(line)
  if (lines.length <= rows) return lines
  const kept = lines.slice(0, rows)
  let last = kept[rows - 1]
  while (last && context.measureText(`${last}…`).width > width) last = last.slice(0, -1)
  kept[rows - 1] = `${last}…`
  return kept
}

// Between stacked speech bubbles, in world units
const BUBBLE_GAP = 0.05
// An older line in a stack, a little faded so the newest reads first
const OLDER_BUBBLE_OPACITY = 0.82

/** Draws one speech bubble: white and rounded, with a tail pointing down under it when `tail`. */
// How each kind of speaker's bubble looks: islanders in white, people's dogs in warm honey with a
// paw before their words and the island's regulars in pale sea blue, so nobody mistakes their lines
// for another player's
const BUBBLE_LOOKS = {
  person: { fill: 'rgba(255, 255, 255, 0.96)', ink: '#1b1b24', prefix: '', weight: 500 },
  local: { fill: 'rgba(212, 236, 255, 0.97)', ink: '#123a5c', prefix: '', weight: 500 },
  dog: { fill: 'rgba(255, 220, 150, 0.97)', ink: '#4a2a08', prefix: '🐾 ', weight: 600 },
  frog: { fill: 'rgba(206, 236, 160, 0.97)', ink: '#2f4a12', prefix: '🐸 ', weight: 600 },
}

function drawBubble(text, withTail, variant = 'person') {
  const look = BUBBLE_LOOKS[variant] ?? BUBBLE_LOOKS.person
  const canvas = document.createElement('canvas')
  const scale = 2
  const font = `${look.weight} ${16 * scale}px system-ui, sans-serif`
  const context = canvas.getContext('2d')
  context.font = font
  const pad = 13 * scale
  const lineHeight = 21 * scale
  const tail = withTail ? 8 * scale : 0
  const lines = wrapLine(context, `${look.prefix}${text}`, 240 * scale, 4)
  const width = Math.ceil(Math.max(...lines.map((line) => context.measureText(line).width))) + pad * 2
  const boxHeight = lines.length * lineHeight + pad * 1.3
  canvas.width = width
  canvas.height = boxHeight + tail
  context.font = font
  context.fillStyle = look.fill
  context.beginPath()
  context.roundRect(0, 0, width, boxHeight, 15 * scale)
  if (tail) {
    // The tail runs the same way round as the box (clockwise): drawn the other way, the strip
    // where they overlap cancels out under the nonzero rule and shows as a see-through seam
    context.moveTo(width / 2 + tail, boxHeight - 2)
    context.lineTo(width / 2, boxHeight + tail)
    context.lineTo(width / 2 - tail, boxHeight - 2)
    context.closePath()
  }
  context.fill()
  context.fillStyle = look.ink
  context.textBaseline = 'middle'
  context.textAlign = 'center'
  lines.forEach((line, i) => context.fillText(line, width / 2, pad * 0.65 + lineHeight * (i + 0.5) + scale))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return { map, width: (canvas.width / scale) * PX * 2, height: (canvas.height / scale) * PX * 2 }
}

// A bubble eases in over this long (fading, rising a little and growing from its tail), and fades
// out over its last FADE_MS
const APPEAR_MS = 320
const FADE_MS = 450
const APPEAR_RISE = 0.08
const APPEAR_GROW = 0.12
// How quickly a bubble glides to its new place when a newer line pushes it up (per second)
const GLIDE_RATE = 10

/** One bubble in a stack: eases in, glides when pushed up, fades out as its time runs out. */
function Bubble({ bubble, y }) {
  const sprite = useRef(null)
  // Where it's drawn now: starts at its place and follows it there smoothly when that changes
  const shownY = useRef(y)
  useFrame((_, dt) => {
    const node = sprite.current
    if (!node) return
    const now = Date.now()
    const t = Math.min(1, Math.max(0, (now - bubble.at) / APPEAR_MS))
    const ease = 1 - (1 - t) ** 3
    const fade = bubble.until ? Math.min(1, Math.max(0, (bubble.until - now) / FADE_MS)) : 1
    shownY.current += (y - shownY.current) * Math.min(1, dt * GLIDE_RATE)
    const grow = 1 - APPEAR_GROW * (1 - ease)
    node.position.y = shownY.current - APPEAR_RISE * (1 - ease)
    node.scale.set(bubble.width * grow, bubble.height * grow, 1)
    node.material.opacity = (bubble.newest ? 1 : OLDER_BUBBLE_OPACITY) * ease * fade
  })
  return (
    <sprite ref={sprite} position-y={y} center={[0.5, 0]} scale={[bubble.width, bubble.height, 1]} renderOrder={11}>
      <spriteMaterial map={bubble.map} depthTest={false} transparent opacity={0} />
    </sprite>
  )
}

/**
 * Someone's recent lines over their head, oldest first in `lines` ([{ text, at, until }]): the
 * newest sits just above the name tag with its tail pointing down (its tip at `y`), older ones
 * stacked above it, a little faded, until each one's time is up. `variant` is who's talking:
 * 'person', 'local' for the island's regulars, 'dog' for people's dogs, or 'frog' for the pond's frogs.
 */
export function SpeechStack({ lines, y = 2.33, variant = 'person' }) {
  const bubbles = useMemo(
    () => (lines ?? []).map((line, i, all) => ({ at: line.at, until: line.until, newest: i === all.length - 1, ...drawBubble(line.text, i === all.length - 1, variant) })),
    [lines, variant],
  )
  useEffect(() => () => bubbles.forEach((bubble) => bubble.map.dispose()), [bubbles])
  // From the newest up: each sits on top of the one below it
  let bottom = y
  const placed = []
  for (let i = bubbles.length - 1; i >= 0; i -= 1) {
    placed.push({ bubble: bubbles[i], y: bottom })
    bottom += bubbles[i].height + BUBBLE_GAP
  }
  return placed.map(({ bubble, y: at }) => <Bubble key={bubble.at} bubble={bubble} y={at} />)
}

/** An emote's emoji, floating up beside the head (from `x`, `y`) and fading as the emote ends. */
export function EmoteBadge({ emoji, at, seconds, x = 0.5, y = 2.0 }) {
  const sprite = useRef(null)
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.font = '96px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(emoji, 64, 72)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return map
  }, [emoji])
  useEffect(() => () => texture.dispose(), [texture])
  useFrame(() => {
    if (!sprite.current) return
    const t = Math.max(0, (Date.now() - at) / 1000)
    const k = Math.min(1, t / seconds)
    sprite.current.position.y = y + k * 0.5
    sprite.current.material.opacity = Math.min(1, t * 6, (seconds - t) * 3)
  })
  return (
    <sprite ref={sprite} position={[x, y, 0]} scale={[0.5, 0.5, 1]} renderOrder={12}>
      <spriteMaterial map={texture} depthTest={false} transparent />
    </sprite>
  )
}

// How long one 💤 takes to drift up and fade, over someone who's away
const DOZE_SECONDS = 2.6

/** A 💤 drifting up beside the head (from `x`, `y`), over and over, while someone is away or asleep. */
// A glowing ring round the feet, shared by every drink's glow
let glowRing = null
const ringGeometry = () => (glowRing ??= new THREE.RingGeometry(0.32, 0.62, 40).rotateX(-Math.PI / 2))

/**
 * The glow round someone's feet while a drink from the club's bar runs (`color`, until `until`
 * ms): pulsing on the club's beat, fading out over its last few seconds.
 */
function DrinkGlow({ color, until }) {
  const mesh = useRef(null)
  const material = useMemo(() => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), [color])
  useEffect(() => () => material.dispose(), [material])
  useFrame(() => {
    if (!mesh.current) return
    const left = (until - Date.now()) / 1000
    const hit = Math.exp(-((clubBeat() % 1) * 4))
    mesh.current.visible = left > 0
    mesh.current.scale.setScalar(1 + 0.18 * hit)
    mesh.current.material.opacity = (0.35 + 0.4 * hit) * Math.min(1, Math.max(0, left / 5))
  })
  return <mesh ref={mesh} geometry={ringGeometry()} material={material} position-y={0.04} renderOrder={2} />
}

export function AwayBadge({ x = -0.42, y = 2.05 }) {
  const sprite = useRef(null)
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.font = '96px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('💤', 64, 72)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return map
  }, [])
  useEffect(() => () => texture.dispose(), [texture])
  useFrame(({ clock }) => {
    if (!sprite.current) return
    const k = (clock.elapsedTime % DOZE_SECONDS) / DOZE_SECONDS
    sprite.current.position.y = y + k * 0.4
    sprite.current.position.x = x - Math.sin(k * Math.PI * 2) * 0.05
    sprite.current.material.opacity = Math.sin(k * Math.PI)
  })
  return (
    <sprite ref={sprite} position={[x, y, 0]} scale={[0.36, 0.36, 1]} renderOrder={12}>
      <spriteMaterial map={texture} depthTest={false} transparent />
    </sprite>
  )
}

// How far a leg swings either side of straight down, walking
const STRIDE = 0.6
// How far the body dips as the legs spread to change feet (lowest with both feet down)
const DIP = 0.06

/**
 * The foot's angle to the ground through a step (+ toe down), from where its leg is (`u`, -1
 * reaching forward to 1 trailing behind): flat underfoot, the heel peeling up behind as it pushes off,
 * the toe raised as it reaches forward to land heel first.
 */
const footAngle = (u) => 0.6 * Math.max(0, u) ** 3 - 0.22 * Math.max(0, -u) ** 2

/**
 * Moves a player's figure for one frame: the walk (legs swinging from the hip, the knee folding
 * through the swing and giving a little as the foot lands, the foot rolling heel to toe; the hips
 * rising over the standing leg and turning into each step, more so on her; the shoulders answering
 * and the head held steady, hair swinging), standing (weight settling on one leg then the other,
 * the other knee easy; a glance about, or a nod while away: `doze`, 0 to 1), the swim (flutter kick
 * on pointed toes, front crawl) and an emote's arms (`act` playing for `t` seconds, eased in by
 * `w`). Outside the component, so the figure React holds isn't changed in its body.
 */
export function poseIslander({ root, rig }, { phase, amount, swim, time, delta, act, t, w, doze, lie = 0, row = 0, pull = 0 }) {
  const { legs, arms, pelvis, torso, head, flow, woman } = rig
  const dry = 1 - swim
  const walking = amount * dry
  const still = (1 - amount) * dry
  const swing = Math.sin(phase) * amount
  // Standing, the weight rests on one leg (+1 the right), shifting to the other now and then
  const lean = Math.tanh(Math.sin(time * 0.15) * 3) * still
  // The hip over the weighted leg rises (+ lifts the right side): walking, the standing leg's;
  // standing, the one the weight rests on
  const roll = -Math.cos(phase) * (woman ? 0.085 : 0.04) * walking + lean * (woman ? 0.075 : 0.03)
  const yaw = swing * (woman ? 0.11 : 0.075) * dry
  legs.forEach(({ side, thigh, knee, ankle }, i) => {
    // This leg's own point in the stride: a half turn behind the other
    const p = phase + i * Math.PI
    const u = Math.sin(p)
    // A flutter kick while swimming, a lazy one while treading water
    const kick = Math.sin(amount > 0.05 ? phase * 2.6 + i * Math.PI : time * 3 + i * Math.PI) * (0.12 + 0.25 * amount)
    // Standing, the leg the weight is off rests a touch forward, easy at the knee, heel up
    const easy = Math.max(0, -side * lean)
    const stride = u * STRIDE * amount - easy * 0.12
    thigh.rotation.x = stride + (kick - stride) * swim
    thigh.rotation.y = 0
    // Walking, her feet come in toward one line
    thigh.rotation.z = -roll * dry - side * (woman ? 0.035 : 0.012) * walking
    // The knee folds most just after the foot leaves the ground, straightens to land, and gives a
    // little as it takes the weight
    const fold = Math.max(0, -Math.cos(p + 0.3))
    const give = Math.cos(p) > 0 ? Math.max(0, -Math.sin(2 * p)) : 0
    knee.rotation.x = ((fold * 0.85 + give * 0.18) * walking + easy * 0.32) * dry
    // The foot keeps its angle to the ground through the step (pointed in the water)
    const ground = footAngle(u) * amount + easy * 0.18 - stride - knee.rotation.x
    ankle.rotation.x = THREE.MathUtils.clamp(ground * dry + (0.75 + kick * 0.3) * swim, -0.6, 1)
  })
  pelvis.rotation.set(0, yaw, roll * dry)
  // The shoulders turn against the hips and stay about level
  const torsoYaw = -swing * 0.13 * dry
  const torsoRoll = -roll * 0.75 * dry
  torso.rotation.set(0, torsoYaw, torsoRoll)
  flow.rotation.set(0.06 + Math.cos(phase * 2) * 0.07 * amount + swim * 0.7, 0, swing * 0.05 * dry)
  // The head stays facing ahead through all that; standing still they look about, and away the
  // head drops and nods now and then instead
  head.rotation.y = Math.sin(time * 0.37) * 0.28 * still * (1 - doze) - (yaw + torsoYaw)
  // A kiss tips the head a little to one side
  head.rotation.z = -(roll * dry + torsoRoll) + (act === 'kiss' ? 0.3 * w : 0)
  head.rotation.x = (0.32 + Math.max(0, Math.sin(time * 0.9)) * 0.08) * still * doze
  // Highest over a straight standing leg, dipping as the feet change; settled a touch onto one hip
  root.position.y = -DIP * Math.sin(phase) ** 2 * walking - Math.abs(roll) * 0.09
  root.rotation.y = 0
  arms.forEach(({ arm, elbow }, i) => {
    // Elbows bend a little more at a run, straighten for the crawl
    elbow.rotation.x = THREE.MathUtils.damp(elbow.rotation.x, swim > 0.5 ? -0.1 : -0.2 - 0.35 * amount, 10, delta)
    // An emote lifts the arms out to the side (i 0 is the left arm, 1 the right)
    const side = i ? 1 : -1
    const hug = act === 'hug' ? w : 0
    // A hug: both forearms curl in toward the middle, round someone in front, squeezing gently
    // (only while hugging: with no emote `t` is Infinity, and sin(Infinity) would poison the elbow)
    elbow.rotation.z = hug ? -side * (1.25 + Math.sin(t * 5) * 0.08) * hug : 0
    const reach = woman ? 0.42 : 0.5
    let aim = i ? swing * reach : -swing * reach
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
    arm.rotation.x += turnBetween(arm.rotation.x, aim) * 0.35
    arm.rotation.z = THREE.MathUtils.damp(arm.rotation.z, side * raise * w, 14, delta)
  })
  if (w > 0.001 && GRUMPY.has(act)) grumpy(rig, act, t, w)
  if (lie > 0.001) sunbathe(rig, time, lie)
  if (row > 0.001) {
    rowing(rig, pull, row)
    root.position.y *= 1 - row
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

const mix = (from, to, k) => from + (to - from) * k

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
// Where the hip pivot sits on the rowboat's middle seat, over the waterline
const SEAT_PIVOT = 0.43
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

/**
 * A player on the island (islanderFigure): an adult in casual beachwear, everything about them
 * picked from `seed` (their presence id, so everyone sees the same person; their name if there's
 * none), a girl or a boy as they chose (`gender`; the seed picks for anyone who hasn't). Legs
 * stride and knees fold with `stride.current.amount` (0 standing, 1 walking), the hips and
 * shoulders sway and the hair swings; standing still, they glance about. `away` dozes them where
 * they stand, a 💤 drifting up and "Away" on their name tag. `stride.current.swim`
 * (0 to 1) tips them flat in the water: a front crawl while they move, sculling and bobbing while
 * they tread water. `emote` ({ e, at, seconds? }) plays a wave, a dance, a cheer or a hop with its emoji beside
 * the head; `says` ([{ text, at }]) shows their recent lines as stacked speech bubbles. `onPick` makes them tappable (others, not
 * yourself). `showName` puts a small name tag over them (others; you know who you are). `effect`
 * ({ e, at, until }) is a magic mushroom they ate: it grows or shrinks them (eased), rocks them,
 * nods them off or makes them hiccup, with its emoji circling their head and any glow round them.
 * `voice` is how their speech bubbles look (SpeechStack's variant: 'local' for the island's regulars).
 */
export function Person({ name, seed = name, gender = null, style = null, adult = false, away = false, body, stride, objectName = 'visitor', crown = false, emote = null, says = null, effect = null, drink = null, onPick = null, showName = true, hidden = false, voice = 'person', vessel = null }) {
  const tilt = useRef(null)
  // A mushroom's size, eased in and out: the figure grows round its feet, and what floats over the
  // head rises and sinks with it
  const grow = useRef(null)
  const size = useRef(1)
  const overhead = useRef(null)
  // Eases into and out of dozing, so going away (or coming back) isn't a jolt
  const doze = useRef(0)
  // Eases down onto the ground to sunbathe and back up. Walking (or swimming) off ends that
  // sunbathe for good: `gotUp` holds which one, so stopping again doesn't lay them back down
  const lie = useRef(0)
  const gotUp = useRef(null)
  // Eases into dancing on the club's floor while a drink from its bar is running, and out again
  const clubbing = useRef(0)
  const drinkInfo = drink ? findDrink(drink.d) : null
  const figure = useMemo(() => buildIslander(islanderLook(seed, gender, style, adult), { crown }), [seed, gender, style, adult, crown])
  // Their boat from the Closet (the presence server only passes on what they own), else the plain one
  const boat = useMemo(() => {
    const item = findWear(parseStyle(style).boat)
    return item?.slot === 'boat' ? item.boat : null
  }, [style])
  useEffect(() => () => figure.dispose(), [figure])
  const bob = useMemo(() => (hash(seed) % 628) / 100, [seed])
  const emoteInfo = emote ? findEmote(emote.e) : null
  useFrame(({ clock }, delta) => {
    const { phase, amount, swim = 0, row = 0, rowing: stroking = false } = stride.current
    const time = clock.elapsedTime + bob
    // The emote playing, eased in and out, and only on dry land
    const seconds = emoteInfo ? (emote.seconds ?? emoteSeconds(emoteInfo.id)) : 0
    const t = emoteInfo ? (Date.now() - emote.at) / 1000 : Infinity
    const act = t < seconds ? emoteInfo.move : null
    const w = act ? Math.max(0, Math.min(1, t * 5, (seconds - t) * 5)) * (1 - swim) : 0
    const hop = act === 'cheer' ? Math.abs(Math.sin(t * 6)) * 0.22 : act === 'hop' && t < 1.2 ? Math.abs(Math.sin(t * 7.5)) * 0.14 : 0
    if (act === 'lie' && (amount > 0.05 || swim > 0.1)) gotUp.current = emote.at
    lie.current = THREE.MathUtils.damp(lie.current, act === 'lie' && gotUp.current !== emote.at ? 1 : 0, 3.5, delta)
    const flat = lie.current
    const shroom = effectNow(effect)
    size.current = THREE.MathUtils.damp(size.current, effectMotion(shroom).scale, 4, delta)
    if (grow.current) grow.current.scale.setScalar(size.current)
    if (overhead.current) overhead.current.position.y = (size.current - 1) * 2.1
    // Dizzy rocks them round on their feet; hiccups hop them now and then
    const sway = (shroom?.sway ?? 0) * (1 - swim)
    const since = shroom ? (Date.now() - effect.at) / 1000 : 0
    const beat = since % HICCUP_EVERY
    const hiccup = shroom?.hiccup && beat < HICCUP_HOP ? Math.sin((beat / HICCUP_HOP) * Math.PI) * 0.28 * (1 - swim) : 0
    if (tilt.current) {
      // Sunbathing tips them onto their back round the hip, laid down to rest on the ground
      // A kiss leans them in from the hips
      tilt.current.rotation.x = swim * SWIM_TILT - flat * (Math.PI / 2) + Math.sin(time * 1.7) * 0.09 * sway + (act === 'kiss' ? 0.2 * w : 0)
      tilt.current.position.y = HIP - (HIP - LIE_HIP) * flat + Math.sin(time * 2.4) * 0.05 * swim + hop * w + hiccup
      tilt.current.rotation.z = Math.sin(time * 2.3) * 0.16 * sway
      tilt.current.rotation.y = 0
      // In a boat: sat on its middle seat, turned to face the stern as a rower does
      if (row > 0.001) {
        tilt.current.position.y = mix(tilt.current.position.y, SEAT_PIVOT, row)
        tilt.current.rotation.x *= 1 - row
        tilt.current.rotation.y = mix(tilt.current.rotation.y, Math.PI, row)
      }
    }
    doze.current = THREE.MathUtils.damp(doze.current, Math.max(away && !act ? 1 : 0, shroom?.doze ?? 0), 3, delta)
    poseIslander(figure, { phase, amount, swim, time, delta, act, t, w: act === 'lie' ? 0 : w, doze: doze.current, lie: flat, row, pull: stroking ? strokeAt(phase).pull : 0.35 })
    // Dancing: the club's moves (hers sultry, his bouncy) on the club's beat, so everyone dancing
    // anywhere is in time with the music; walking off eases out of it. With a drink from the club's
    // bar running it's that drink's special dance, and on the club's floor they dance whenever they
    // stand still
    const special = drinkInfo && drink.until > Date.now() ? drinkInfo.dance : null
    const at = body.current?.position
    const onFloor = special && at && Math.hypot(at.x - CLUB.x, at.z - CLUB.z) < CLUB_FLOOR.r && swim < 0.1 && row < 0.01
    clubbing.current = THREE.MathUtils.damp(clubbing.current, onFloor ? 1 : 0, 3, delta)
    const grooving = Math.max(act === 'dance' ? w : 0, clubbing.current) * (1 - amount)
    if (grooving > 0.001) dance(figure, clubBeat(), Math.floor(bob), grooving, special)
  })
  // Leaving while hovered mustn't leave the page with a pointer cursor
  useEffect(() => {
    if (!onPick) return
    return () => {
      document.body.style.cursor = ''
    }
  }, [onPick])
  const handlers = onPick
    ? {
        // A drag to look around ends in a click too: only a tap that stayed put picks
        onClick: (event) => {
          if (event.delta > 8) return
          event.stopPropagation()
          onPick()
        },
        onPointerOver: (event) => {
          event.stopPropagation()
          document.body.style.cursor = 'pointer'
        },
        onPointerOut: () => {
          document.body.style.cursor = ''
        },
      }
    : {}
  return (
    <group ref={body} name={objectName} visible={!hidden} {...handlers}>
      <group ref={grow}>
        <group ref={tilt} position-y={HIP}>
          {/* The figure, its feet on the ground under the hip pivot it tips round to swim */}
          <group position-y={-HIP}>
            <primitive object={figure.root} />
          </group>
        </group>
      </group>
      {/* The boat they're rowing, its bow ahead the way the body faces */}
      {vessel && <RowboatModel boat={boat} stride={stride} />}
      {effect && <EffectShow key={effect.at} effect={effect} sizeRef={size} />}
      {drinkInfo && <DrinkGlow key={drink.at} color={drinkInfo.glow} until={drink.until} />}
      <group ref={overhead}>
        {showName && <NameTag name={name} away={away} />}
        {away && !emoteInfo && <AwayBadge />}
        {says?.length > 0 && <SpeechStack lines={says} variant={voice} />}
        {emoteInfo && <EmoteBadge key={emote.at} emoji={emoteInfo.emoji} at={emote.at} seconds={Math.min(3, emoteSeconds(emoteInfo.id))} />}
      </group>
    </group>
  )
}

// --- Navigation ---

/**
 * @param {'walk'|'map'|'edit'} props.mode `edit` orbits the plot being decorated (`focus`)
 * @param {{ x: number, y: number, z: number } | null} [props.focus] the plot in edit mode
 * @param {{ current: { dragging: boolean } }} [props.dragRef] the editor holds the orbit still while dragging
 * @param {{ current: number }} [props.coverRef] in edit mode, the pixels of the canvas's bottom the editor panel covers; the view lifts the island above it
 * @param {{ x: number, z: number } | null} [props.start] a mini island to arrive on (a shared /islands?island= link)
 * @param {{ n: number, to: { x: number, z: number, facing?: number } | null }} props.reset a new value moves the visitor: to a mini island, to an exact spot when `to` has a `facing` (beside another walker), or back to the pier when `to` is null
 * @param {{ current: { keys: Set<string>, jump: boolean } }} props.inputRef keys held, shared with the touch pad
 * @param {boolean} props.active false while a panel takes the keyboard
 * @param {string} props.name the visitor's name tag
 * @param {(pose: { x: number, y: number, z: number, f: number, m: boolean, v?: string }) => void} [props.onMove] `v` while rowing
 * @param {(state: 'dock'|'land'|'sea'|null) => void} [props.onBoat] beside the tied-up boat, or rowing within reach of land or out at sea; set `inputRef.current.boat` to get in or out
 * @param {() => void} [props.onPick] a tap on your own figure (IslandWorld opens the emote wheel)
 * @param {boolean} [props.hidden] keeps your figure out of sight (until the island knows who you are)
 * @param {{ current: Map<string, { target: { x: number, y: number, z: number } }> }} [props.localsRef] the island's regulars, solid like players
 * @param {(away: boolean) => void} [props.onZoomed] the camera moved off its usual distance (true) or back to it (false); set `inputRef.current.resetZoom` to glide it back
 * @param {boolean} [props.autoCamera] the camera trails you on a string, swinging round as you walk off to a side
 */
/** Where a walk starts: the arrival beach, or just inside a plot's ring looking across it. */
const startPose = (plot) => {
  if (!plot) return { x: SPAWN.x, z: SPAWN.z, facing: SPAWN.facing }
  if (typeof plot.facing === 'number') return { x: plot.x, z: plot.z, facing: plot.facing }
  const out = Math.atan2(plot.x, plot.z)
  const x = plot.x + Math.sin(out) * 2.5
  const z = plot.z + Math.cos(out) * 2.5
  return { x, z, facing: out + Math.PI }
}

/**
 * Keeps the visitor out of everyone else (`people`: anything holding { target: { x, y, z } } by id,
 * players, the island's regulars or the beach-goers): for each walker the step from (`fromX`,
 * `fromZ`) brought inside PERSONAL_SPACE, the part of it heading toward them is taken away, so you
 * stop at them and slide round them. Moving away is always allowed, so starting inside someone
 * (arriving beside them, or them walking into you) never traps you. Changes `p.x`/`p.z` in place.
 */
function keepApart(p, fromX, fromZ, people) {
  if (!people?.size) return
  const y = p.y + p.air
  for (const { target } of people.values()) {
    if (!target || Math.abs(target.y - y) > OVERHEAD) continue
    const dx = p.x - target.x
    const dz = p.z - target.z
    const gap = Math.hypot(dx, dz)
    if (gap >= PERSONAL_SPACE || gap < 1e-4) continue
    const was = Math.hypot(fromX - target.x, fromZ - target.z)
    if (gap >= was) continue
    const keep = Math.min(PERSONAL_SPACE, was) / gap
    p.x = target.x + dx * keep
    p.z = target.z + dz * keep
  }
}

/**
 * Keeps the visitor out of the island's solid things (terrain SOLID_LISTS: the waterfall's pool and
 * cliff, the statue, and a season's set pieces such as the Christmas tree) the way keepApart keeps
 * them out of people: only the part of a step heading inward is taken away, so you stop at the edge
 * and slide along it, and stepping out is always allowed. Changes `p.x`/`p.z`.
 */
function keepOut(p, fromX, fromZ) {
  for (const list of SOLID_LISTS) {
    for (const solid of list) {
      const dx = p.x - solid.x
      const dz = p.z - solid.z
      const gap = Math.hypot(dx, dz)
      if (gap >= solid.r || gap < 1e-4) continue
      const was = Math.hypot(fromX - solid.x, fromZ - solid.z)
      if (gap >= was) continue
      const keep = Math.min(solid.r, was) / gap
      p.x = solid.x + dx * keep
      p.z = solid.z + dz * keep
    }
  }
}

// A pirate's hit (coveDanger): how long it throws you, and how high it bumps you off your feet
const KNOCK_TIME = 0.35
const KNOCK_HOP = 3.2

/** Starts a pirate's hit throwing you (or your boat) back. Changes the pose in place. */
function startKnock(p, knock) {
  p.knock = { x: knock.x * knock.power, z: knock.z * knock.power, left: KNOCK_TIME }
  if (p.boat) p.boat.speed *= 0.2
  else if (!p.swim && p.air <= 0) p.rise = Math.max(p.rise, KNOCK_HOP)
}

/** Carries you on with a hit's throw, easing off, as far as the ground (or the water, in a boat) lets you. */
function knockStep(p, dt) {
  const knock = p.knock
  if (!knock) return
  const share = Math.max(0, knock.left / KNOCK_TIME)
  knock.left -= dt
  if (knock.left <= 0) p.knock = null
  const dx = knock.x * share * dt
  const dz = knock.z * share * dt
  const from = { x: p.x, y: p.y, z: p.z, swim: p.swim }
  if (p.boat) {
    if (boatFits(p.x + dx, p.z, p.facing)) p.x += dx
    if (boatFits(p.x, p.z + dz, p.facing)) p.z += dz
    return
  }
  for (const [mx, mz] of [[dx, 0], [0, dz]]) {
    const footing = footingAt(p.x + mx, p.z + mz)
    if (!footing || footing.y - p.y > 0.9) continue
    p.x += mx
    p.z += mz
    p.y = footing.y
    p.swim = footing.swim
  }
  keepOut(p, from.x, from.z)
  const footing = footingAt(p.x, p.z)
  if (!footing) Object.assign(p, from)
}

export function Walker({ mode, reset, inputRef, peopleRef = null, localsRef = null, active, name, seed, gender = null, style = null, adult = false, away = false, crown = false, onMove, focus = null, dragRef = null, coverRef = null, start = null, onTravel = null, emote = null, says = null, effect = null, drink = null, onPick = null, hidden = false, onZoomed = null, autoCamera = true, tired = false, onBoat = null }) {
  const { get, size } = useThree()
  const pose = useRef(null)
  if (pose.current == null) {
    const begin = startPose(start)
    pose.current = { ...begin, y: groundAt(begin.x, begin.z) ?? 0, swim: false, yaw: begin.facing + Math.PI, pitch: 0.32, distance: FOLLOW, air: 0, rise: 0, drag: null, size: 1 }
  }
  const body = useRef(null)
  const stride = useRef({ phase: 0, amount: 0 })
  const orbit = useRef(null)
  // The boat you're rowing (drawn under you by Person); the pose's `boat` holds its way on
  const [vessel, setVessel] = useState(null)
  const boatSaid = useRef({ state: null, at: -1 })
  const vesselShown = useRef(null)
  const target = useMemo(() => new THREE.Vector3(), [])

  // The follow camera's zoom. IslandWorld hears only when it moves off the usual distance or back
  // (to show its Reset zoom button); `easing` is the glide back, which any zooming of yours cancels
  const awayRef = useRef(false)
  const onZoomedRef = useRef(onZoomed)
  useEffect(() => {
    onZoomedRef.current = onZoomed
  }, [onZoomed])
  const zoomTo = useCallback((distance, easing = false) => {
    const p = pose.current
    p.distance = distance
    if (!easing) p.zoomBack = false
    const away = Math.abs(distance - FOLLOW) > 0.05
    if (away !== awayRef.current) {
      awayRef.current = away
      onZoomedRef.current?.(away)
    }
  }, [])

  const follow = useCallback(
    (camera) => {
      const p = pose.current
      const y = (p.view ?? p.y) + p.air
      // A swimmer sits low, so look down on them from higher up, eased in as they enter the water
      const pitch = p.pitch + (MAX_PITCH - p.pitch) * SWIM_LIFT * (stride.current.swim ?? 0)
      const close = Math.max(0, Math.min(1, (FOLLOW - p.distance) / (FOLLOW - FOLLOW_NEAR)))
      // Shrunk or grown by a mushroom, the camera looks at the head where it is now and stands off
      // a little closer or further
      const grown = p.size ?? 1
      const distance = p.distance * (0.6 + 0.4 * grown)
      const look = (LOOK_HEIGHT + (LOOK_HEIGHT_NEAR - LOOK_HEIGHT) * close) * grown
      target.set(p.x, y + look, p.z)
      camera.position.set(p.x + Math.sin(p.yaw) * Math.cos(pitch) * distance, Math.max(y + 0.5, y + look + Math.sin(pitch) * distance), p.z + Math.cos(p.yaw) * Math.cos(pitch) * distance)
      // Keep the camera above the water and the land
      const under = groundAt(camera.position.x, camera.position.z)
      camera.position.y = Math.max(camera.position.y, (under ?? 0) + 0.6)
      camera.lookAt(target)
    },
    [target],
  )

  const placeBody = useCallback(() => {
    const p = pose.current
    if (!body.current) return
    body.current.position.set(p.x, (p.view ?? p.y) + p.air, p.z)
    body.current.rotation.set(0, p.facing, 0)
    // Out of the way while decorating: the plot is the subject then
    body.current.visible = mode !== 'edit'
  }, [mode])

  // Input: keys on the canvas, drag to swing the camera (walk) or orbit controls (map)
  useEffect(() => {
    const { camera, gl } = get()
    const canvas = gl.domElement
    const input = inputRef.current
    canvas.tabIndex = 0
    input.keys.clear()
    if (mode === 'map' || mode === 'edit') {
      const controls = new OrbitControls(camera, canvas)
      orbit.current = controls
      if (mode === 'edit' && focus) {
        // Close over the plot being decorated, looking down at an angle from the sea side
        controls.target.set(focus.x, focus.y, focus.z)
        controls.minDistance = 4
        controls.maxDistance = 30
        const out = Math.hypot(focus.x, focus.z) || 1
        camera.position.set(focus.x + (focus.x / out) * 12, focus.y + 13, focus.z + (focus.z / out) * 12)
        // Two fingers (or the right button) slide the view across the ground to look at any part of
        // the island up close, kept within reach of it so it can't be lost
        controls.screenSpacePanning = false
        const reach = PLOT_RADIUS * 1.5
        controls.addEventListener('change', () => {
          const t = controls.target
          const dx = t.x - focus.x
          const dz = t.z - focus.z
          const gap = Math.hypot(dx, dz)
          if (gap > reach) {
            const back = new THREE.Vector3(dx * (reach / gap - 1), 0, dz * (reach / gap - 1))
            t.add(back)
            camera.position.add(back)
          }
          t.y = focus.y
        })
      } else {
        controls.target.set(0, 0, 0)
        controls.minDistance = 20
        controls.maxDistance = 380
        camera.position.copy(MAP_VIEW)
      }
      controls.maxPolarAngle = Math.PI * 0.46
      controls.update()
      // On the map, a click or a tap walks you there: the click's ray is marched down to the first
      // land, deck or sea surface it meets, and if you could stand there you're put there. Only a
      // press that stayed put counts, so dragging to turn the map never moves you. (It was a
      // double-click, which phones and many trackpads never send to the canvas.)
      let press = null
      const pressed = (event) => {
        press = event.isPrimary ? { x: event.clientX, y: event.clientY, at: event.timeStamp } : null
      }
      const released = (event) => {
        const was = press
        press = null
        if (!was || !event.isPrimary || event.timeStamp - was.at > TAP_MS || Math.hypot(event.clientX - was.x, event.clientY - was.y) > TAP_SLOP) return
        travel(event)
      }
      const travel = (event) => {
        if (mode !== 'map') return
        const rect = canvas.getBoundingClientRect()
        const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
        const ray = new THREE.Raycaster()
        ray.setFromCamera(pointer, camera)
        const { origin, direction } = ray.ray
        for (let t = 0; t < 1200; t += 0.5) {
          const x = origin.x + direction.x * t
          const y = origin.y + direction.y * t
          const z = origin.z + direction.z * t
          if (y > Math.max(heightAt(x, z), deckAt(x, z) ?? -Infinity, 0)) continue
          const footing = footingAt(x, z)
          if (!footing) return
          Object.assign(pose.current, { x, z, y: footing.y, swim: footing.swim, air: 0, rise: 0 })
          onTravel?.()
          return
        }
      }
      canvas.addEventListener('pointerdown', pressed)
      canvas.addEventListener('pointerup', released)
      return () => {
        canvas.removeEventListener('pointerdown', pressed)
        canvas.removeEventListener('pointerup', released)
        controls.dispose()
        camera.clearViewOffset()
        // Disposing writes an inline touch-action: auto onto the canvas, which beats the stylesheet's
        // none: back in walk mode a phone then takes each drag as a page pan and cancels it a few
        // pixels in, so looking around jerks and stops. Clear it so the stylesheet rules again
        canvas.style.touchAction = ''
        orbit.current = null
      }
    }
    // One finger (or the mouse) drags the camera round; two fingers pinch to zoom, and after a pinch
    // the finger left down does nothing until it lifts, so the view doesn't jump as the pinch ends
    const touches = new Map()
    let pinch = null
    const fingerGap = () => {
      const [a, b] = [...touches.values()]
      return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1
    }
    const down = (event) => {
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(event.pointerId)
      touches.set(event.pointerId, [event.clientX, event.clientY])
      if (touches.size === 2) {
        pose.current.drag = null
        pinch = { gap: fingerGap(), distance: pose.current.distance }
      } else if (touches.size === 1) pose.current.drag = [event.clientX, event.clientY]
    }
    const move = (event) => {
      const p = pose.current
      if (touches.has(event.pointerId)) touches.set(event.pointerId, [event.clientX, event.clientY])
      if (pinch && touches.size === 2) {
        zoomTo(zoomed(pinch.distance, pinch.gap / fingerGap()))
        return
      }
      if (!p.drag) return
      // A look round of your own: auto camera leaves the view be for a moment
      p.looked = performance.now()
      p.yaw -= (event.clientX - p.drag[0]) * 0.005
      p.pitch = Math.max(0.05, Math.min(MAX_PITCH, p.pitch + (event.clientY - p.drag[1]) * 0.004))
      p.drag = [event.clientX, event.clientY]
    }
    const up = (event) => {
      if (event?.pointerId !== undefined) touches.delete(event.pointerId)
      else touches.clear()
      if (touches.size < 2) pinch = null
      pose.current.drag = null
    }
    // The wheel (and a trackpad's pinch, which arrives as a wheel with ctrl held) zooms; lines and
    // pages are turned into pixels first
    const wheel = (event) => {
      event.preventDefault()
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1)
      zoomTo(zoomed(pose.current.distance, Math.exp(pixels * (event.ctrlKey ? 0.01 : 0.0015))))
    }
    const keyDown = (event) => {
      if (ZOOM_KEYS[event.code]) {
        event.preventDefault()
        zoomTo(zoomed(pose.current.distance, ZOOM_KEYS[event.code] > 0 ? 1.15 : 1 / 1.15))
        return
      }
      if (event.code === 'Digit0' || event.code === 'Numpad0') {
        event.preventDefault()
        pose.current.zoomBack = true
        return
      }
      if (!MOVEMENT.has(event.code)) return
      event.preventDefault()
      input.keys.add(event.code)
      if (event.code === 'Space' && !event.repeat) input.jump = true
    }
    const keyUp = (event) => input.keys.delete(event.code)
    const clear = () => {
      up()
      input.keys.clear()
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('wheel', wheel, { passive: false })
    canvas.addEventListener('keydown', keyDown)
    canvas.addEventListener('keyup', keyUp)
    canvas.addEventListener('blur', clear)
    window.addEventListener('blur', clear)
    canvas.focus({ preventScroll: true })
    return () => {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('keydown', keyDown)
      canvas.removeEventListener('keyup', keyUp)
      canvas.removeEventListener('blur', clear)
      window.removeEventListener('blur', clear)
      clear()
    }
  }, [mode, get, inputRef, focus, onTravel, zoomTo])

  // Arrivals spread out a little along the beach, so visitors who land together don't stand inside each other
  const spread = useRef(false)
  useEffect(() => {
    if (spread.current || start) return
    spread.current = true
    const p = pose.current
    for (let tries = 0; tries < 8; tries++) {
      const x = SPAWN.x + (Math.random() - 0.5) * 6
      const z = SPAWN.z + (Math.random() - 0.5) * 6
      const ground = groundAt(x, z)
      if (ground === undefined || ground < 0) continue
      Object.assign(p, { x, z, y: ground, view: null, swim: false })
      break
    }
    placeBody()
  }, [start, placeBody])

  // Travel: back to the beach by the pier, or onto a mini island (switching views keeps you where you are)
  useEffect(() => {
    if (!reset.n) return
    const begin = startPose(reset.to)
    // An exact spot may be in the water (beside a swimmer): stand, or swim, as the footing there says
    const footing = typeof reset.to?.facing === 'number' ? footingAt(begin.x, begin.z) : null
    Object.assign(pose.current, { x: begin.x, z: begin.z, y: footing?.y ?? groundAt(begin.x, begin.z) ?? 0, view: null, swim: footing?.swim ?? false, facing: begin.facing, yaw: begin.facing + Math.PI, pitch: 0.32, air: 0, rise: 0, boat: null, knock: null })
    // Travelling leaves the boat behind (it's back by the pier)
    Object.assign(stride.current, { row: 0, rowing: false })
    placeBody()
  }, [reset, placeBody])

  useEffect(() => {
    const { camera } = get()
    camera.fov = mode === 'walk' ? 62 : 45
    camera.updateProjectionMatrix()
    if (mode === 'walk') follow(camera)
    placeBody()
  }, [mode, reset, get, follow, placeBody, size])

  const lastSent = useRef(0)
  useFrame(({ camera, clock, gl }, delta) => {
    const p = pose.current
    const s = stride.current
    // The boat under you follows the pose (boarding, getting out, travelling away from it)
    const inBoat = p.boat ? ROWBOAT : null
    if (inBoat !== vesselShown.current) {
      vesselShown.current = inBoat
      setVessel(inBoat)
    }
    s.swim = THREE.MathUtils.damp(s.swim ?? 0, Number(p.swim), 6, delta)
    if (mode !== 'walk') {
      s.amount = Math.max(0, s.amount - delta * 4)
      // Dragging an object in the editor shouldn't spin the camera too
      if (orbit.current) orbit.current.enabled = !dragRef?.current.dragging
      // The editor panel across a phone's bottom would hide half the island: shift the picture up by
      // half what it covers, so the island sits in the middle of the part still showing
      const lift = mode === 'edit' ? Math.round((coverRef?.current ?? 0) / 2) : 0
      const view = camera.view
      if (lift > 0 && (!view?.enabled || view.offsetY !== lift || view.fullWidth !== size.width || view.fullHeight !== size.height)) {
        camera.setViewOffset(size.width, size.height, 0, lift, size.width, size.height)
      } else if (lift === 0 && view?.enabled) camera.clearViewOffset()
      placeBody()
      return
    }
    // Reset zoom (IslandWorld's button, or 0): glide back to the usual distance
    if (inputRef.current.resetZoom) {
      inputRef.current.resetZoom = false
      p.zoomBack = true
    }
    if (p.zoomBack) {
      const next = THREE.MathUtils.damp(p.distance, FOLLOW, 9, delta)
      zoomTo(Math.abs(next - FOLLOW) < 0.01 ? FOLLOW : next, true)
      if (p.distance === FOLLOW) p.zoomBack = false
    }
    const keys = active ? inputRef.current.keys : NO_KEYS
    // Thirsty (config/islandNeeds.js), you can only walk until you drink
    const run = !tired && (keys.has('ShiftLeft') || keys.has('ShiftRight'))
    // A mushroom you ate: your size (eased, as Person shows it), pace, jump, and the controls
    const motion = effectMotion(effectNow(effect))
    p.size = THREE.MathUtils.damp(p.size ?? 1, motion.scale, 4, delta)
    // In or out of the boat (the Row / Get out button, or E)
    const toggle = inputRef.current.boat
    inputRef.current.boat = false
    if (toggle && active) {
      // Tapping the button took the keys off the island: give them back, to row (or walk) straight away
      gl.domElement.focus({ preventScroll: true })
      if (p.boat) {
        // Step off onto the nearest land within reach, or jump in and swim out at sea
        const land = landingNear(p.x, p.z)
        if (land) Object.assign(p, { x: land.x, z: land.z, y: land.y, swim: false, view: null, facing: Math.atan2(land.x - p.x, land.z - p.z) })
        else {
          const footing = footingAt(p.x, p.z)
          Object.assign(p, { y: footing?.y ?? p.y, swim: footing?.swim ?? true, view: null })
        }
        p.boat = null
        Object.assign(s, { row: 0, rowing: false, amount: 0 })
      } else if (nearDock(p.x, p.z)) {
        const at = boardAt()
        Object.assign(p, { x: at.x, z: at.z, y: 0, view: 0, swim: false, facing: at.facing, yaw: at.facing + Math.PI, air: 0, rise: 0, boat: { speed: 0 } })
        Object.assign(s, { row: 1, rowing: false, amount: 0 })
      }
    }
    // A pirate's hit throws you back
    const knock = takeKnock()
    if (knock && active) startKnock(p, knock)
    knockStep(p, Math.min(delta, 0.05))
    let forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'))
    let side = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'))
    const length = Math.hypot(forward, side)
    let moving = false
    if (p.boat) {
      // Rowing: W pulls ahead and S backs water, A and D turn her, and she carries her way when you stop
      const dt = Math.min(delta, 0.05)
      const pull = Math.sign(forward)
      const turn = Math.sign(side)
      const top = ROW_SPEED * (run ? ROW_SPRINT : 1) * motion.speed
      p.boat.speed = THREE.MathUtils.damp(p.boat.speed, pull > 0 ? top : pull < 0 ? -top / 2 : 0, pull ? ROW_GATHER : ROW_DRIFT, delta)
      const from = { x: p.x, z: p.z }
      if (turn) {
        const facing = p.facing - turn * ROW_TURN * dt
        if (boatFits(p.x, p.z, facing)) p.facing = facing
      }
      // Each axis on its own, so she slides along a shore; running aground takes most of her way off
      const dx = Math.sin(p.facing) * p.boat.speed * dt
      const dz = Math.cos(p.facing) * p.boat.speed * dt
      if (boatFits(p.x + dx, p.z, p.facing)) p.x += dx
      else p.boat.speed *= 0.3
      if (boatFits(p.x, p.z + dz, p.facing)) p.z += dz
      else p.boat.speed *= 0.3
      // Riding the swell
      const t = clock.elapsedTime
      p.y = Math.sin(t * 1.3) * 0.04
      p.swim = false
      p.air = 0
      p.rise = 0
      if (autoCamera && !p.drag && (p.x !== from.x || p.z !== from.z) && performance.now() - (p.looked ?? 0) > AUTO_TURN_PAUSE_MS) {
        const reach = Math.cos(p.pitch) * p.distance * (0.6 + 0.4 * (p.size ?? 1))
        const bearing = Math.atan2(from.x + Math.sin(p.yaw) * reach - p.x, from.z + Math.cos(p.yaw) * reach - p.z)
        p.yaw += turnBetween(p.yaw, bearing)
      }
      s.rowing = Boolean(pull || turn)
      if (s.rowing) s.phase += delta * ROW_STROKE[run ? 1 : 0]
      s.row = 1
      moving = Math.abs(p.boat.speed) > 0.05 || s.rowing
    } else if (length) {
      forward /= length
      side /= length
      if (motion.reverse) {
        forward = -forward
        side = -side
      }
      // Dizzy: the way you mean to go drifts one way and the other
      if (motion.wobble) {
        const t = clock.elapsedTime
        const off = (Math.sin(t * 1.9) * 0.8 + Math.sin(t * 0.7) * 0.6) * motion.wobble
        const turned = forward * Math.cos(off) - side * Math.sin(off)
        side = forward * Math.sin(off) + side * Math.cos(off)
        forward = turned
      }
      // Wading through the shallows is slower than walking on sand, and swimming slower still
      const pace = p.swim ? SWIM_SPEED * (run ? SWIM_SPRINT : 1) : (run ? RUN : 1) * (p.y < -0.1 ? 0.55 : 1)
      const step = Math.min(delta, 0.05) * WALK_SPEED * pace * motion.speed
      const dx = (Math.cos(p.yaw) * side - Math.sin(p.yaw) * forward) * step
      const dz = (-Math.sin(p.yaw) * side - Math.cos(p.yaw) * forward) * step
      const before = p.y + p.air
      const from = { x: p.x, y: p.y, z: p.z, swim: p.swim }
      // Each axis on its own, so you slide along a shoreline instead of sticking to it
      const fx = footingAt(p.x + dx, p.z)
      if (fx && fx.y - p.y < 0.9) {
        p.x += dx
        p.y = fx.y
        p.swim = fx.swim
      }
      const fz = footingAt(p.x, p.z + dz)
      if (fz && fz.y - p.y < 0.9) {
        p.z += dz
        p.y = fz.y
        p.swim = fz.swim
      }
      // Other walkers are solid (players, the regulars, the beach-goers), and so is the waterfall:
      // bump and slide round them, and if that leaves you somewhere you can't stand (a deck's edge,
      // a cliff), don't take the step at all
      const stepX = p.x
      const stepZ = p.z
      keepApart(p, from.x, from.z, peopleRef?.current)
      keepApart(p, from.x, from.z, localsRef?.current)
      keepApart(p, from.x, from.z, CROWD)
      keepOut(p, from.x, from.z)
      if (p.x !== stepX || p.z !== stepZ) {
        const footing = footingAt(p.x, p.z)
        if (footing && footing.y - from.y < 0.9) {
          p.y = footing.y
          p.swim = footing.swim
        } else Object.assign(p, from)
      }
      // Auto camera, on a string: it stays where it stood and turns to keep you in view, so the part
      // of the step that went off to a side swings it round after you (a step blocked by a rock or
      // someone in the way doesn't), and straight on or back leaves its bearing as it was
      if (autoCamera && !p.drag && performance.now() - (p.looked ?? 0) > AUTO_TURN_PAUSE_MS) {
        const reach = Math.cos(p.pitch) * p.distance * (0.6 + 0.4 * (p.size ?? 1))
        const bearing = Math.atan2(from.x + Math.sin(p.yaw) * reach - p.x, from.z + Math.cos(p.yaw) * reach - p.z)
        p.yaw += turnBetween(p.yaw, bearing)
      }
      // Off the edge of a deck or a rock: fall the rest of the way instead of snapping down
      if (before - p.y > DROP) p.air = before - p.y
      p.facing += turnBetween(p.facing, Math.atan2(dx, dz)) * Math.min(1, delta * TURN)
      // Short legs patter, long ones stride
      s.phase += (step * (p.swim ? STRIDE_SWIM : run ? STRIDE_RUN : STRIDE_WALK)) / p.size
      moving = true
    }
    // Easing into the stride and out of it, as the others do
    s.amount = moving && !p.boat ? Math.min(1, s.amount + delta * 6) : Math.max(0, s.amount - delta * 4)
    // The body and camera follow the ground's height closely but not rigidly; a trip snaps
    p.view = p.view == null || Math.abs(p.y - p.view) > 2 ? p.y : THREE.MathUtils.damp(p.view, p.y, SETTLE, delta)
    if ((keys.has('Space') || inputRef.current.jump) && !p.swim && !p.boat && p.air <= 0 && p.rise <= 0) p.rise = JUMP * motion.jump
    inputRef.current.jump = false
    if (p.rise > 0 || p.air > 0) {
      const dt = Math.min(delta, 0.05)
      p.rise -= GRAVITY * motion.gravity * dt
      p.air = Math.max(0, p.air + p.rise * dt)
      if (p.air === 0 && p.rise < 0) p.rise = 0
    }
    placeBody()
    follow(camera)
    // Where you stand, for the beach-goers to step round
    Object.assign(VISITOR, { x: p.x, y: p.y + p.air, z: p.z, known: true, boat: Boolean(p.boat), swim: p.swim })
    // Ten times a second at most, for live presence
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): send then too
    const since = clock.elapsedTime - lastSent.current
    if (onMove && (since < 0 || since > 0.1)) {
      lastSent.current = clock.elapsedTime
      onMove({ x: p.x, y: p.y + p.air, z: p.z, f: p.facing, m: moving, v: p.boat ? ROWBOAT : undefined })
    }
    // By the tied-up boat, or in one within reach of land or out at sea: a few times a second, and
    // only when it changes
    const now = clock.elapsedTime
    if (onBoat && (now - boatSaid.current.at > BOAT_CHECK || now < boatSaid.current.at)) {
      boatSaid.current.at = now
      const state = p.boat ? (landingNear(p.x, p.z) ? 'land' : 'sea') : nearDock(p.x, p.z) ? 'dock' : null
      if (state !== boatSaid.current.state) {
        boatSaid.current.state = state
        onBoat(state)
      }
    }
  })

  return <Person name={name} seed={seed} gender={gender} style={style} adult={adult} away={away} body={body} stride={stride} crown={crown} emote={emote} says={says} effect={effect} drink={drink} showName={false} onPick={onPick} hidden={hidden} vessel={vessel} />
}
