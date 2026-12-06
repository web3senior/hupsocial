'use client'

/**
 * @file components/island/Walker.jsx
 * @description Getting around Hup Island, after Zentra's colony navigation. Two modes:
 *   walk  the visitor as a little beach-goer, WASD/arrows (or the touch pad) to move, Shift to
 *         run, Space to jump; the camera follows from behind and dragging swings it round
 *   map   an overview of the whole island to orbit, pan and zoom
 * Movement asks `footingAt` for every step: decks, land and shallow water carry you, deeper water
 * you swim (slower, no jumping, and a deck is too high to climb back onto from the sea), and the
 * edge of the world stops you. `Person` is the avatar, shared with other walkers.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { SPAWN, deckAt, footingAt, groundAt, heightAt } from './terrain'
import { outline, toon } from './toon'
import { emoteSeconds, findEmote } from './islandSocial'

const MOVEMENT = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space'])
const WALK_SPEED = 4.2
const RUN = 2.2
const GRAVITY = 18
const JUMP = 6.5
const FOLLOW = 6
// Swimming is slower than walking, and Shift is a sprint stroke rather than a run
const SWIM_SPEED = 0.7
const SWIM_SPRINT = 1.5
// While swimming the camera tilts this share of the way toward its steepest, so it looks down
// over bridge rails, yet every drag still moves it
const SWIM_LIFT = 0.3
const MAX_PITCH = 1.15
// Stepping down further than this is a fall (off a deck into the sea, say), not a step
const DROP = 0.6
const MAP_VIEW = new THREE.Vector3(72, 165, 190)
// What a walker holds while a panel has the keyboard
const NO_KEYS = new Set()

// --- The avatar ---

const SKIN = ['#ffd9bf', '#f1bf96', '#c98f68', '#94664a']
const SHIRTS = ['#ff7b9b', '#62d2f2', '#ffc46b', '#a98bff', '#6fdca6', '#fff6ea']
const hash = (text) => [...String(text)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
// The body tips flat around the hips to swim
const HIP = 1.1
const SWIM_TILT = 1.25
/** The shortest turn from angle a to angle b. */
const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

// Name tags: small, just over the head, fading out between these distances from the camera
const TAG_HEIGHT = 0.17
const TAG_FADE = [18, 28]

/**
 * A small name tag drawn once to a canvas, as a sprite that always faces the camera. It fades out
 * with distance, so a crowd far off isn't a wall of names.
 */
function NameTag({ name }) {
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
    const width = Math.ceil(context.measureText(name).width) + 28 * scale
    canvas.width = width
    canvas.height = 40 * scale
    context.font = font
    context.fillStyle = 'rgba(20, 24, 32, 0.45)'
    context.beginPath()
    context.roundRect(0, 0, width, canvas.height, 20 * scale)
    context.fill()
    context.fillStyle = '#ffffff'
    context.textBaseline = 'middle'
    context.textAlign = 'center'
    context.fillText(name, width / 2, canvas.height / 2 + scale)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return { map, aspect: width / canvas.height }
  }, [name])
  useEffect(() => () => texture.map.dispose(), [texture])
  return (
    <sprite ref={sprite} position-y={2.2} scale={[TAG_HEIGHT * texture.aspect, TAG_HEIGHT, 1]} renderOrder={10}>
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

/** A speech bubble over the head: white, with a tail pointing down at the name tag. */
function SpeechBubble({ text }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    const scale = 2
    const font = `500 ${20 * scale}px system-ui, sans-serif`
    const context = canvas.getContext('2d')
    context.font = font
    const pad = 16 * scale
    const lineHeight = 26 * scale
    const tail = 10 * scale
    const lines = wrapLine(context, text, 240 * scale, 4)
    const width = Math.ceil(Math.max(...lines.map((line) => context.measureText(line).width))) + pad * 2
    const boxHeight = lines.length * lineHeight + pad * 1.3
    canvas.width = width
    canvas.height = boxHeight + tail
    context.font = font
    context.fillStyle = 'rgba(255, 255, 255, 0.96)'
    context.beginPath()
    context.roundRect(0, 0, width, boxHeight, 18 * scale)
    context.moveTo(width / 2 - tail, boxHeight - 1)
    context.lineTo(width / 2, boxHeight + tail)
    context.lineTo(width / 2 + tail, boxHeight - 1)
    context.fill()
    context.fillStyle = '#1b1b24'
    context.textBaseline = 'middle'
    context.textAlign = 'center'
    lines.forEach((line, i) => context.fillText(line, width / 2, pad * 0.65 + lineHeight * (i + 0.5) + scale))
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return { map, width: canvas.width / scale, height: canvas.height / scale }
  }, [text])
  useEffect(() => () => texture.map.dispose(), [texture])
  // Anchored by its bottom (the tail's tip), just above the name tag
  return (
    <sprite position-y={2.33} center={[0.5, 0]} scale={[texture.width * PX * 2, texture.height * PX * 2, 1]} renderOrder={11}>
      <spriteMaterial map={texture.map} depthTest={false} transparent />
    </sprite>
  )
}

/** An emote's emoji, floating up beside the head and fading as the emote ends. */
function EmoteBadge({ emoji, at, seconds }) {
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
    sprite.current.position.y = 2.0 + k * 0.5
    sprite.current.material.opacity = Math.min(1, t * 6, (seconds - t) * 3)
  })
  return (
    <sprite ref={sprite} position={[0.5, 2.0, 0]} scale={[0.5, 0.5, 1]} renderOrder={12}>
      <spriteMaterial map={texture} depthTest={false} transparent />
    </sprite>
  )
}

/** One body part with its ink outline, like everything on the globes. */
function Part({ geometry, color, position, scale, line = true }) {
  return (
    <group position={position} scale={scale}>
      <mesh geometry={geometry} material={toon(color)} castShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

// Shapes shared by every walker
let shapes = null
const personShapes = () => {
  shapes ??= {
    thigh: new THREE.CapsuleGeometry(0.1, 0.22, 4, 10),
    shin: new THREE.CapsuleGeometry(0.075, 0.3, 4, 10),
    body: new THREE.CapsuleGeometry(0.24, 0.36, 6, 14),
    arm: new THREE.CapsuleGeometry(0.07, 0.38, 4, 10),
    head: new THREE.SphereGeometry(0.22, 22, 16),
    detail: new THREE.SphereGeometry(1, 14, 10),
    bridge: new THREE.BoxGeometry(0.1, 0.025, 0.026),
    brim: new THREE.CylinderGeometry(0.42, 0.42, 0.035, 24),
    crown: new THREE.CylinderGeometry(0.17, 0.2, 0.17, 18),
    band: new THREE.CylinderGeometry(0.205, 0.205, 0.05, 18),
    cheek: new THREE.SphereGeometry(0.045, 10, 8),
    crownBand: new THREE.CylinderGeometry(0.18, 0.17, 0.09, 16, 1, true),
    crownPoint: new THREE.ConeGeometry(0.045, 0.12, 6),
  }
  return shapes
}

/**
 * A beach-goer in the island's toon style: ink outlines, shirt and skin picked from `seed` (their
 * presence id, so everyone sees the same look; their name if there's none), shorts, sunglasses, rosy cheeks and a straw sun hat, limbs swinging with
 * `stride.current.amount` (0 standing, 1 walking). `stride.current.swim` (0 to 1) tips them flat in
 * the water: a front crawl while they move, sculling and bobbing while they tread water.
 * `emote` ({ e, at }) plays a wave, a dance, a cheer or a hop with its emoji beside the head;
 * `say` ({ text }) shows a speech bubble. `onPick` makes them tappable (others, not yourself).
 * `showName` puts a small name tag over them (others; you know who you are).
 */
export function Person({ name, seed = name, body, stride, objectName = 'visitor', crown = false, emote = null, say = null, onPick = null, showName = true }) {
  const legs = useRef([])
  const arms = useRef([])
  const tilt = useRef(null)
  const g = personShapes()
  const look = useMemo(() => {
    const h = hash(seed)
    return { skin: SKIN[h % SKIN.length], shirt: SHIRTS[(h >>> 3) % SHIRTS.length], shorts: ['#5f7fd9', '#4fb3a3', '#ff9c6b', '#b07fd9'][(h >>> 6) % 4], band: SHIRTS[(h >>> 9) % SHIRTS.length], bob: (h % 628) / 100 }
  }, [seed])
  const emoteInfo = emote ? findEmote(emote.e) : null
  useFrame(({ clock }, delta) => {
    const { phase, amount, swim = 0 } = stride.current
    const time = clock.elapsedTime + look.bob
    const swing = Math.sin(phase) * 0.7 * amount
    // The emote playing, eased in and out, and only on dry land
    const seconds = emoteInfo ? emoteSeconds(emoteInfo.id) : 0
    const t = emoteInfo ? (Date.now() - emote.at) / 1000 : Infinity
    const act = t < seconds ? emoteInfo.move : null
    const w = act ? Math.max(0, Math.min(1, t * 5, (seconds - t) * 5)) * (1 - swim) : 0
    const hop = act === 'cheer' ? Math.abs(Math.sin(t * 6)) * 0.22 : act === 'dance' ? Math.abs(Math.sin(t * 8)) * 0.1 : act === 'hop' && t < 1.2 ? Math.abs(Math.sin(t * 7.5)) * 0.14 : 0
    if (tilt.current) {
      tilt.current.rotation.x = swim * SWIM_TILT
      tilt.current.position.y = HIP + Math.sin(time * 2.4) * 0.05 * swim + hop * w
      tilt.current.rotation.z = act === 'dance' ? Math.sin(t * 8) * 0.18 * w : 0
      tilt.current.rotation.y = act === 'dance' ? Math.sin(t * 3) * 0.7 * w : 0
    }
    legs.current.forEach((leg, i) => {
      if (!leg) return
      // A flutter kick while swimming, a lazy one while treading water
      const kick = Math.sin(amount > 0.05 ? phase * 2.6 + i * Math.PI : time * 3 + i * Math.PI) * (0.12 + 0.25 * amount)
      const walk = i ? -swing : swing
      leg.rotation.x = walk + (kick - walk) * swim
    })
    arms.current.forEach((arm, i) => {
      if (!arm) return
      let aim = i ? swing * 0.8 : -swing * 0.8
      if (swim > 0.5) {
        // Front crawl: each arm wheels right round, half a turn behind the other; treading water,
        // they paddle under the chest
        aim = amount > 0.05 ? phase + i * Math.PI : -Math.PI * 0.55 + Math.sin(time * 3 + i * Math.PI) * 0.35
      }
      // An emote lifts the arms out to the side (i 0 is the left arm, 1 the right)
      const side = i ? 1 : -1
      let raise = 0
      if (act === 'wave' && i === 1) raise = 2.7 + Math.sin(t * 12) * 0.35
      else if (act === 'cheer') raise = 2.6 + Math.sin(t * 10 + i) * 0.15
      else if (act === 'dance') raise = 1.3 + Math.sin(t * 8 + i * Math.PI) * 0.9
      aim *= 1 - (raise ? w : 0)
      arm.rotation.x += turnBetween(arm.rotation.x, aim) * 0.35
      arm.rotation.z = THREE.MathUtils.damp(arm.rotation.z, side * raise * w, 14, delta)
    })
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
    <group ref={body} name={objectName} {...handlers}>
      <group ref={tilt} position-y={HIP}>
        <group position-y={-HIP}>
          {[-1, 1].map((side, i) => (
            <group key={side} ref={(group) => { legs.current[i] = group }} position={[side * 0.12, 0.78, 0]}>
              <Part geometry={g.thigh} color={look.shorts} position={[0, -0.2, 0]} />
              <Part geometry={g.shin} color={look.skin} position={[0, -0.55, 0]} />
              <Part geometry={g.detail} color="#35465c" position={[0, -0.70, 0.045]} scale={[0.10, 0.075, 0.15]} />
            </group>
          ))}
          <Part geometry={g.body} color={look.shirt} position={[0, 1.12, 0]} />
          <Part geometry={g.detail} color="#398c89" position={[0, 1.14, -0.21]} scale={[0.20, 0.245, 0.115]} />
          <Part geometry={g.detail} color="#efba74" position={[0, 1.23, -0.285]} scale={[0.18, 0.10, 0.055]} line={false} />
          {[-1, 1].map((side, i) => (
            <group key={side} ref={(group) => { arms.current[i] = group }} position={[side * 0.33, 1.36, 0]}>
              <Part geometry={g.arm} color={look.skin} position={[0, -0.26, 0]} />
              <Part geometry={g.detail} color={look.shirt} position={[-side * 0.04, -0.09, 0]} scale={[0.116, 0.148, 0.115]} />
            </group>
          ))}
          <Part geometry={g.head} color={look.skin} position={[0, 1.66, 0]} />
          <Part geometry={g.detail} color="#53382e" position={[0, 1.72, -0.046]} scale={[0.22, 0.17, 0.205]} line={false} />
          <Part geometry={g.detail} color={look.skin} position={[0, 1.65, 0.215]} scale={[0.042, 0.045, 0.04]} line={false} />
          <Part geometry={g.bridge} color="#bc9259" position={[0, 1.69, 0.223]} line={false} />
          {[-1, 1].map((side) => (
            <group key={side} position={[side * 0.089, 1.69, 0.201]} rotation-y={side * 0.4}>
              <Part geometry={g.detail} color="#deb476" scale={[0.087, 0.063, 0.025]} line={false} />
              <Part geometry={g.detail} color="#27394a" position={[0, 0, 0.013]} scale={[0.076, 0.052, 0.018]} line={false} />
            </group>
          ))}
          {[-1, 1].map((side) => (
            <Part key={side} geometry={g.cheek} color="#ff9cb0" position={[side * 0.12, 1.6, 0.17]} line={false} />
          ))}
          <Part geometry={g.brim} color="#f2d58c" position={[0, 1.83, 0]} />
          <Part geometry={g.crown} color="#f2d58c" position={[0, 1.92, 0]} />
          <Part geometry={g.band} color={look.band} position={[0, 1.87, 0]} line={false} />
          {/* Last week's treasure champion: a gold crown on the hat */}
          {crown && (
            <group position={[0, 2.06, 0]}>
              <Part geometry={g.crownBand} color="#ffd84a" position={[0, 0, 0]} />
              {[0, 1, 2, 3, 4].map((i) => {
                const angle = (i / 5) * Math.PI * 2
                return <Part key={i} geometry={g.crownPoint} color="#ffd84a" position={[Math.cos(angle) * 0.15, 0.1, Math.sin(angle) * 0.15]} />
              })}
            </group>
          )}
        </group>
      </group>
      {showName && <NameTag name={name} />}
      {say && <SpeechBubble key={say.at} text={say.text} />}
      {emoteInfo && <EmoteBadge key={emote.at} emoji={emoteInfo.emoji} at={emote.at} seconds={emoteSeconds(emoteInfo.id)} />}
    </group>
  )
}

// --- Navigation ---

/**
 * @param {'walk'|'map'|'edit'} props.mode `edit` orbits the plot being decorated (`focus`)
 * @param {{ x: number, y: number, z: number } | null} [props.focus] the plot in edit mode
 * @param {{ current: { dragging: boolean } }} [props.dragRef] the editor holds the orbit still while dragging
 * @param {{ x: number, z: number } | null} [props.start] a mini island to arrive on (a shared /islands?island= link)
 * @param {{ n: number, to: { x: number, z: number, facing?: number } | null }} props.reset a new value moves the visitor: to a mini island, to an exact spot when `to` has a `facing` (beside another walker), or back to the pier when `to` is null
 * @param {{ current: { keys: Set<string>, jump: boolean } }} props.inputRef keys held, shared with the touch pad
 * @param {boolean} props.active false while a panel takes the keyboard
 * @param {string} props.name the visitor's name tag
 * @param {(pose: { x: number, y: number, z: number, f: number, m: boolean }) => void} [props.onMove]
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

export function Walker({ mode, reset, inputRef, active, name, seed, crown = false, onMove, focus = null, dragRef = null, start = null, onTravel = null, emote = null, say = null }) {
  const { get, size } = useThree()
  const pose = useRef(null)
  if (pose.current == null) {
    const begin = startPose(start)
    pose.current = { ...begin, y: groundAt(begin.x, begin.z) ?? 0, swim: false, yaw: begin.facing + Math.PI, pitch: 0.32, air: 0, rise: 0, drag: null }
  }
  const body = useRef(null)
  const stride = useRef({ phase: 0, amount: 0 })
  const orbit = useRef(null)
  const target = useMemo(() => new THREE.Vector3(), [])

  const follow = useCallback(
    (camera) => {
      const p = pose.current
      const y = p.y + p.air
      // A swimmer sits low, so look down on them from higher up, eased in as they enter the water
      const pitch = p.pitch + (MAX_PITCH - p.pitch) * SWIM_LIFT * (stride.current.swim ?? 0)
      target.set(p.x, y + 1.4, p.z)
      camera.position.set(p.x + Math.sin(p.yaw) * Math.cos(pitch) * FOLLOW, Math.max(y + 0.5, y + 1.4 + Math.sin(pitch) * FOLLOW), p.z + Math.cos(p.yaw) * Math.cos(pitch) * FOLLOW)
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
    body.current.position.set(p.x, p.y + p.air, p.z)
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
        controls.minDistance = 6
        controls.maxDistance = 30
        const out = Math.hypot(focus.x, focus.z) || 1
        camera.position.set(focus.x + (focus.x / out) * 12, focus.y + 13, focus.z + (focus.z / out) * 12)
      } else {
        controls.target.set(0, 0, 0)
        controls.minDistance = 20
        controls.maxDistance = 380
        camera.position.copy(MAP_VIEW)
      }
      controls.maxPolarAngle = Math.PI * 0.46
      controls.update()
      // On the map, a double-click walks you there: the click's ray is marched down to the first
      // land, deck or sea surface it meets, and if you could stand there you're put there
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
      canvas.addEventListener('dblclick', travel)
      return () => {
        canvas.removeEventListener('dblclick', travel)
        controls.dispose()
        orbit.current = null
      }
    }
    const down = (event) => {
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(event.pointerId)
      pose.current.drag = [event.clientX, event.clientY]
    }
    const move = (event) => {
      const p = pose.current
      if (!p.drag) return
      p.yaw -= (event.clientX - p.drag[0]) * 0.005
      p.pitch = Math.max(0.05, Math.min(MAX_PITCH, p.pitch + (event.clientY - p.drag[1]) * 0.004))
      p.drag = [event.clientX, event.clientY]
    }
    const up = () => {
      pose.current.drag = null
    }
    const keyDown = (event) => {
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
      canvas.removeEventListener('keydown', keyDown)
      canvas.removeEventListener('keyup', keyUp)
      canvas.removeEventListener('blur', clear)
      window.removeEventListener('blur', clear)
      clear()
    }
  }, [mode, get, inputRef, focus, onTravel])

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
      Object.assign(p, { x, z, y: ground, swim: false })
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
    Object.assign(pose.current, { x: begin.x, z: begin.z, y: footing?.y ?? groundAt(begin.x, begin.z) ?? 0, swim: footing?.swim ?? false, facing: begin.facing, yaw: begin.facing + Math.PI, pitch: 0.32, air: 0, rise: 0 })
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
  useFrame(({ camera, clock }, delta) => {
    const p = pose.current
    const s = stride.current
    s.amount = Math.max(0, s.amount - delta * 4)
    s.swim = THREE.MathUtils.damp(s.swim ?? 0, Number(p.swim), 6, delta)
    if (mode !== 'walk') {
      // Dragging an object in the editor shouldn't spin the camera too
      if (orbit.current) orbit.current.enabled = !dragRef?.current.dragging
      placeBody()
      return
    }
    const keys = active ? inputRef.current.keys : NO_KEYS
    const run = keys.has('ShiftLeft') || keys.has('ShiftRight')
    let forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'))
    let side = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'))
    const length = Math.hypot(forward, side)
    let moving = false
    if (length) {
      forward /= length
      side /= length
      // Wading through the shallows is slower than walking on sand, and swimming slower still
      const pace = p.swim ? SWIM_SPEED * (run ? SWIM_SPRINT : 1) : (run ? RUN : 1) * (p.y < -0.1 ? 0.55 : 1)
      const step = Math.min(delta, 0.05) * WALK_SPEED * pace
      const dx = (Math.cos(p.yaw) * side - Math.sin(p.yaw) * forward) * step
      const dz = (-Math.sin(p.yaw) * side - Math.cos(p.yaw) * forward) * step
      const before = p.y + p.air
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
      // Off the edge of a deck or a rock: fall the rest of the way instead of snapping down
      if (before - p.y > DROP) p.air = before - p.y
      p.facing = Math.atan2(dx, dz)
      s.phase += step * (p.swim ? 2.2 : 3.4)
      s.amount = 1
      moving = true
    }
    if ((keys.has('Space') || inputRef.current.jump) && !p.swim && p.air <= 0 && p.rise <= 0) p.rise = JUMP
    inputRef.current.jump = false
    if (p.rise > 0 || p.air > 0) {
      const dt = Math.min(delta, 0.05)
      p.rise -= GRAVITY * dt
      p.air = Math.max(0, p.air + p.rise * dt)
      if (p.air === 0 && p.rise < 0) p.rise = 0
    }
    placeBody()
    follow(camera)
    // Ten times a second at most, for live presence
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): send then too
    const since = clock.elapsedTime - lastSent.current
    if (onMove && (since < 0 || since > 0.1)) {
      lastSent.current = clock.elapsedTime
      onMove({ x: p.x, y: p.y + p.air, z: p.z, f: p.facing, m: moving })
    }
  })

  return <Person name={name} seed={seed} body={body} stride={stride} crown={crown} emote={emote} say={say} showName={false} />
}
