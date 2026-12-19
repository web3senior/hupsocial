'use client'

/**
 * @file components/island/HupLore.jsx
 * @description The Book of Hup on the island (story in config/islandLore.js). Behind the waterfall
 * stands the pirates' sealed door: an arched slab of dark stone with a golden keyhole for the
 * captain's Great Key, glowing faintly through the falling water, and round its frame the eight
 * rune sockets, still empty, each carved with its rune and glowing brighter as night falls. On the
 * grass at the pool's front left (terrain LORE) an old book lies open on a stone lectern, its pages
 * shining by themselves under a warm halo, motes of light drifting up off them. Tap the book, or
 * walk up to it and press the button, and it opens to read (LoreBook). Beside it a notice board
 * (terrain LORE_SIGN) tells of the treasure behind the door (config's LORE_TREASURE) and whether
 * the hunt for it has begun.
 *
 *   HupLore     the door and the lectern, in the scene
 *   LoreWatch   tells the page whether the walker is at the lectern (in the Canvas)
 *   LoreButton  the button that shows while you're there (over the Canvas)
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { BookOpenTextIcon } from '@phosphor-icons/react'
import { LORE_RUNES, LORE_TREASURE } from '@/config/islandLore'
import { FALLS, LORE, LORE_SIGN, heightAt } from './terrain'
import { SIGN_DEPTH, PALETTE, outline, toon } from './toon'
import { SKY_UNIFORMS } from './daylight'
import styles from './HupLore.module.scss'

/** How close (metres) to the lectern shows its button. */
export const LORE_REACH = 3.2

// --- Look ---

const DOOR_STONE = '#6f6570'
const FRAME_STONE = '#b3a296'
const SOCKET = '#3a333d'
const IRON = '#3b3640'
const GOLD = '#e6b84a'
const RUNE_GLOW = '#7ff6f0'
const LEATHER = '#7a2e2a'
const PAGE = '#fbf2dc'
const HALO = '#ffd98a'

// --- The door, in the waterfall's own frame (+z toward where visitors arrive) ---

// Just in front of the cliff's foot and behind the falling water, which hides its middle
const DOOR_Z = -2.3
// The slab: its straight part, then a round arch over it
const DOOR_HALF = 0.95
const DOOR_STRAIGHT = 1.3
// The pillars either side, out past the edges of the water, each holding four rune sockets
const PILLAR_X = 1.36
const SOCKET_HEIGHTS = [0.8, 1.25, 1.7, 2.15]
const SOCKET_RADIUS = 0.15

// --- The lectern ---

const LECTERN_TOP = 1.02
const LECTERN_TILT = 0.45
const MOTES = 12

let shapes = null
const loreShapes = () => {
  shapes ??= {
    box: new THREE.BoxGeometry(1, 1, 1),
    // Half a disc standing up, flat side down: the door's arch (theta π/2 to 3π/2 turns to the top half)
    arch: new THREE.CylinderGeometry(1, 1, 1, 28, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2),
    rim: new THREE.TorusGeometry(DOOR_HALF + 0.1, 0.13, 8, 28, Math.PI),
    // A coin facing +z
    disc: new THREE.CylinderGeometry(1, 1, 1, 24).rotateX(Math.PI / 2),
    plane: new THREE.PlaneGeometry(1, 1),
    column: new THREE.CylinderGeometry(0.16, 0.23, 1, 12),
  }
  return shapes
}

/** A toon shape with its ink outline. */
function Part({ geometry, color, position, scale, rotation, line = true }) {
  return (
    <group position={position} scale={scale} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color)} castShadow receiveShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/** A canvas texture, painted once. */
function painted(width, height, paint) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  paint(canvas.getContext('2d'), width, height)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/** A rune's glyph in white lines on clear, to be tinted by its material. */
const runeTexture = (glyph) =>
  painted(128, 128, (ctx, size) => {
    ctx.scale(size / 24, size / 24)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.9
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(new Path2D(glyph))
  })

/** A soft round light, white at the middle and clear at the edge. */
const glowTexture = () =>
  painted(64, 64, (ctx, size) => {
    const glow = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    glow.addColorStop(0, 'rgba(255, 255, 255, 1)')
    glow.addColorStop(0.35, 'rgba(255, 255, 255, 0.45)')
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, size, size)
  })

/** One open page: lines of brown writing, a big first letter on the left page and a rune ring on the right. */
const pageTexture = (side) =>
  painted(128, 176, (ctx, width, height) => {
    ctx.fillStyle = PAGE
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = 'rgba(92, 64, 40, 0.55)'
    const firstLine = side < 0 ? 52 : 18
    for (let y = firstLine; y < height - 14; y += 11) {
      const ragged = ((y * 7) % 23) / 23
      ctx.fillRect(14, y, width - 28 - ragged * 26, 3)
    }
    if (side < 0) {
      ctx.fillStyle = '#9a5a2b'
      ctx.font = 'bold 34px Georgia, serif'
      ctx.fillText('H', 14, 44)
      ctx.fillStyle = 'rgba(92, 64, 40, 0.55)'
      for (let y = 22; y < 46; y += 11) ctx.fillRect(46, y, width - 64, 3)
    } else {
      // The eight runes in a ring, like the door's
      // Clear of writing round it
      ctx.fillStyle = PAGE
      ctx.fillRect(18, 74, width - 36, 76)
      ctx.strokeStyle = 'rgba(47, 143, 138, 0.85)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(width / 2, 112, 30, 0, Math.PI * 2)
      ctx.stroke()
      for (let k = 0; k < 8; k++) {
        const angle = (k / 8) * Math.PI * 2
        ctx.beginPath()
        ctx.arc(width / 2 + Math.cos(angle) * 30, 112 + Math.sin(angle) * 30, 4, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(47, 143, 138, 0.85)'
        ctx.fill()
      }
    }
  })

/** The notice board's face: the treasure behind the door, and whether the hunt has begun. */
// The board's side margin, in texture pixels
const SIGN_MARGIN = 40

/** Writes one centred line, shrinking its font until it fits between the margins: fonts differ by device. */
const fitLine = (ctx, text, y, { size, style = '', width }) => {
  let px = size
  do {
    ctx.font = `${style} ${px}px Georgia, serif`
    px -= 2
  } while (ctx.measureText(text).width > width - SIGN_MARGIN * 2 && px > 10)
  ctx.fillText(text, width / 2, y)
}

const signTexture = () =>
  painted(512, 300, (ctx, width, height) => {
    ctx.fillStyle = '#3b2a1f'
    ctx.fillRect(0, 0, width, height)
    // Planks
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)'
    for (const y of [100, 200]) ctx.fillRect(0, y, width, 3)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#f3e2bd'
    fitLine(ctx, 'PIRATE TREASURE', 52, { size: 40, style: 'bold', width })
    ctx.fillStyle = GOLD
    fitLine(ctx, `${new Intl.NumberFormat('en').format(LORE_TREASURE.lyx)} LYX`, 148, { size: 84, style: 'bold', width })
    ctx.fillStyle = '#f3e2bd'
    fitLine(ctx, LORE_TREASURE.live ? 'Find the eight runes' : 'The hunt begins soon', 232, { size: 34, style: 'italic', width })
    ctx.fillStyle = 'rgba(243, 226, 189, 0.75)'
    fitLine(ctx, 'Read the book to learn more', 274, { size: 26, width })
  })

/** The notice board by the lectern. */
function TreasureSign({ face }) {
  const s = loreShapes()
  const ground = useMemo(() => heightAt(LORE_SIGN.x, LORE_SIGN.z), [])
  return (
    <group position={[LORE_SIGN.x, ground, LORE_SIGN.z]} rotation-y={LORE_SIGN.facing}>
      {[-1, 1].map((side) => (
        <Part key={side} geometry={s.box} color={PALETTE.woodDark} position={[side * 0.62, 0.85, 0]} scale={[0.09, 1.7, 0.09]} />
      ))}
      <Part geometry={s.box} color={PALETTE.wood} position={[0, 1.38, 0]} scale={[1.42, 0.86, 0.06]} />
      <mesh geometry={s.plane} position={[0, 1.38, 0.032]} scale={[1.34, 0.78, 1]}>
        <meshBasicMaterial {...SIGN_DEPTH} map={face} toneMapped={false} />
      </mesh>
    </group>
  )
}

/** One rune socket on the door's frame: a dark round hollow with its rune carved in it, and a soft light round it after dark. */
function Socket({ position, material, glyphRef, glowRef, glowMap }) {
  const s = loreShapes()
  return (
    <group position={position}>
      <Part geometry={s.disc} color={SOCKET} scale={[SOCKET_RADIUS, SOCKET_RADIUS, 0.06]} />
      <mesh ref={glyphRef} geometry={s.plane} material={material} position-z={0.035} scale={SOCKET_RADIUS * 1.6} />
      <sprite ref={glowRef} position-z={0.06} scale={SOCKET_RADIUS * 5} renderOrder={3}>
        <spriteMaterial map={glowMap} color={RUNE_GLOW} blending={THREE.AdditiveBlending} depthWrite={false} transparent opacity={0} />
      </sprite>
    </group>
  )
}

/** The sealed door behind the waterfall. */
function SealedDoor({ glyphs, glyphRefs, socketGlows, keyGlow, glowMap }) {
  const s = loreShapes()
  const ground = useMemo(() => heightAt(FALLS.x, FALLS.z), [])
  const top = DOOR_STRAIGHT + DOOR_HALF
  return (
    <group position={[FALLS.x, ground, FALLS.z]} rotation-y={FALLS.facing}>
      {/* The waterfall is drawn FALLS.scale times life size; the door keeps its size and stands as far back behind the water */}
      <group position-z={DOOR_Z * FALLS.scale}>
        {/* The slab: straight below, arched above */}
        <Part geometry={s.box} color={DOOR_STONE} position={[0, DOOR_STRAIGHT / 2, 0]} scale={[DOOR_HALF * 2, DOOR_STRAIGHT, 0.22]} />
        <Part geometry={s.arch} color={DOOR_STONE} position={[0, DOOR_STRAIGHT, 0]} scale={[DOOR_HALF, DOOR_HALF, 0.22]} />
        {/* Iron bands across it */}
        {[0.45, 1.15].map((y) => (
          <Part key={y} geometry={s.box} color={IRON} position={[0, y, 0.12]} scale={[DOOR_HALF * 2 + 0.04, 0.09, 0.04]} line={false} />
        ))}
        {/* The golden keyhole for the Great Key, glowing through the water */}
        <group position={[0, 1.05, 0.13]}>
          <Part geometry={s.disc} color={GOLD} scale={[0.2, 0.2, 0.04]} />
          <mesh geometry={s.disc} material={toon(IRON)} position={[0, 0.03, 0.025]} scale={[0.055, 0.055, 0.02]} />
          <mesh geometry={s.box} material={toon(IRON)} position={[0, -0.05, 0.025]} scale={[0.05, 0.12, 0.02]} />
          <sprite ref={keyGlow} position-z={0.1} scale={1.1} renderOrder={3}>
            <spriteMaterial map={glowMap} color={GOLD} blending={THREE.AdditiveBlending} depthWrite={false} transparent opacity={0.3} />
          </sprite>
        </group>
        {/* The frame: a pillar either side and a stone rim round the arch */}
        {[-1, 1].map((side) => (
          <Part key={side} geometry={s.box} color={FRAME_STONE} position={[side * PILLAR_X, top / 2 + 0.05, 0.1]} scale={[0.36, top + 0.1, 0.36]} />
        ))}
        <Part geometry={s.rim} color={FRAME_STONE} position={[0, DOOR_STRAIGHT, 0.08]} />
        <Part geometry={s.box} color={FRAME_STONE} position={[0, top + 0.18, 0.12]} scale={[0.3, 0.3, 0.3]} rotation={[0, 0, Math.PI / 4]} />
        {/* The eight rune sockets, four up each pillar: the left bottom to top, then the right */}
        {LORE_RUNES.map((rune, i) => {
          const side = i < 4 ? -1 : 1
          return (
            <Socket
              key={rune.id}
              position={[side * PILLAR_X, SOCKET_HEIGHTS[i % 4], 0.29]}
              material={glyphs[i]}
              glyphRef={(mesh) => (glyphRefs.current[i] = mesh)}
              glowRef={(sprite) => (socketGlows.current[i] = sprite)}
              glowMap={glowMap}
            />
          )
        })}
      </group>
    </group>
  )
}

/** The lectern with the open book. */
function Lectern({ pages, glowMap, halo, motes, onRead }) {
  const s = loreShapes()
  const gl = useThree((three) => three.gl)
  const ground = useMemo(() => heightAt(LORE.x, LORE.z), [])
  const moteSpots = useMemo(() => new Float32Array(MOTES * 3), [])
  useEffect(
    () => () => {
      gl.domElement.style.cursor = ''
    },
    [gl],
  )
  const hover = (on) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = on ? 'pointer' : ''
  }
  const read = (event) => {
    event.stopPropagation()
    if (event.delta > 8) return
    onRead()
  }
  return (
    <group position={[LORE.x, ground, LORE.z]} rotation-y={LORE.facing}>
      <Part geometry={s.box} color={FRAME_STONE} position={[0, 0.07, 0]} scale={[0.62, 0.14, 0.62]} />
      <Part geometry={s.column} color={FRAME_STONE} position={[0, 0.14 + (LECTERN_TOP - 0.2) / 2, 0]} scale={[1, LECTERN_TOP - 0.2, 1]} />
      <group position-y={LECTERN_TOP} rotation-x={LECTERN_TILT}>
        <Part geometry={s.box} color={FRAME_STONE} scale={[0.74, 0.07, 0.54]} />
        {/* The book: its leather covers, and the two open pages rising a little from the spine */}
        <Part geometry={s.box} color={LEATHER} position={[0, 0.05, 0]} scale={[0.66, 0.03, 0.46]} />
        {[-1, 1].map((side, k) => (
          <group key={side} position={[side * 0.155, 0.075, 0]} rotation-z={side * 0.09}>
            <Part geometry={s.box} color={PAGE} scale={[0.3, 0.025, 0.42]} />
            <mesh geometry={s.plane} position-y={0.0135} rotation-x={-Math.PI / 2} scale={[0.29, 0.4, 1]}>
              <meshBasicMaterial map={pages[k]} toneMapped={false} />
            </mesh>
          </group>
        ))}
        <mesh geometry={s.box} position-y={0.08} scale={[0.02, 0.02, 0.42]} material={toon(LEATHER)} />
      </group>
      {/* Its halo, and motes of light drifting up off the pages */}
      <sprite ref={halo} position-y={LECTERN_TOP + 0.35} scale={1.4} renderOrder={3}>
        <spriteMaterial map={glowMap} color={HALO} blending={THREE.AdditiveBlending} depthWrite={false} transparent opacity={0.4} />
      </sprite>
      <points ref={motes} position-y={LECTERN_TOP + 0.1} frustumCulled={false} renderOrder={4}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[moteSpots, 3]} />
        </bufferGeometry>
        <pointsMaterial map={glowMap} color={HALO} size={0.09} sizeAttenuation transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      {/* A bigger, invisible target than the book itself, so it's easy to tap */}
      {onRead && (
        <mesh position-y={0.85} onClick={read} onPointerOver={hover(true)} onPointerOut={hover(false)}>
          <boxGeometry args={[1, 1.7, 1]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      )}
    </group>
  )
}

/**
 * The door and the lectern.
 *
 * @param {{ onRead: (() => void)|null }} props what a tap on the book does (opens it); null when
 *   it can't be opened now (map mode, the decorator)
 */
export function HupLore({ onRead = null }) {
  const drawn = useMemo(() => {
    const glyphMaps = LORE_RUNES.map((rune) => runeTexture(rune.glyph))
    return {
      glyphMaps,
      glyphs: glyphMaps.map((map) => new THREE.MeshBasicMaterial({ map, color: RUNE_GLOW, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, opacity: 0.4 })),
      glow: glowTexture(),
      pages: [pageTexture(-1), pageTexture(1)],
      sign: signTexture(),
    }
  }, [])
  useEffect(
    () => () => {
      for (const map of drawn.glyphMaps) map.dispose()
      for (const material of drawn.glyphs) material.dispose()
      drawn.glow.dispose()
      for (const map of drawn.pages) map.dispose()
      drawn.sign.dispose()
    },
    [drawn],
  )

  const glyphRefs = useRef([])
  const socketGlows = useRef([])
  const keyGlow = useRef(null)
  const halo = useRef(null)
  const motes = useRef(null)
  // Each mote's own drift: where it rises from, how fast, and where in its rise it starts
  const drift = useMemo(
    () =>
      Array.from({ length: MOTES }, (_, k) => ({
        x: Math.sin(k * 12.9898) * 0.22,
        z: Math.cos(k * 78.233) * 0.16,
        speed: 0.18 + ((k * 37) % 10) * 0.012,
        phase: ((k * 0.618) % 1) * 1.2,
      })),
    [],
  )

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const night = SKY_UNIFORMS.uNight.value
    // The runes glow faintly by day and clearly at night, each breathing on its own beat
    glyphRefs.current.forEach((mesh, i) => {
      const beat = 0.85 + 0.15 * Math.sin(t * 1.4 + i * 0.8)
      if (mesh) mesh.material.opacity = (0.45 + 0.55 * night) * beat
      const glow = socketGlows.current[i]
      if (glow) glow.material.opacity = 0.55 * night * beat
    })
    if (keyGlow.current) keyGlow.current.material.opacity = (0.22 + 0.5 * night) * (0.8 + 0.2 * Math.sin(t * 2.1))
    if (halo.current) halo.current.material.opacity = (0.28 + 0.4 * night) * (0.85 + 0.15 * Math.sin(t * 1.7))
    const points = motes.current
    if (points) {
      const position = points.geometry.attributes.position
      drift.forEach((mote, k) => {
        // Each rises 1.2 m and starts again, swaying as it goes
        const rise = (t * mote.speed + mote.phase) % 1.2
        position.setXYZ(k, mote.x + Math.sin(t * 1.3 + k) * 0.05, rise, mote.z + Math.cos(t * 1.1 + k) * 0.05)
      })
      position.needsUpdate = true
      points.material.opacity = 0.45 + 0.5 * night
    }
  })

  return (
    <>
      <SealedDoor glyphs={drawn.glyphs} glyphRefs={glyphRefs} socketGlows={socketGlows} keyGlow={keyGlow} glowMap={drawn.glow} />
      <Lectern pages={drawn.pages} glowMap={drawn.glow} halo={halo} motes={motes} onRead={onRead} />
      <TreasureSign face={drawn.sign} />
    </>
  )
}

/** Tells the page whether the walker is within reach of the lectern; checked five times a second. */
export function LoreWatch({ onNear }) {
  const last = useRef({ at: 0, here: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const here = Math.hypot(LORE.x - visitor.position.x, LORE.z - visitor.position.z) <= LORE_REACH
    if (here !== last.current.here) {
      last.current.here = here
      onNear(here)
    }
  })
  return null
}

/** The button at the lectern: opens the Book of Hup. */
export function LoreButton({ onOpen }) {
  return (
    <button type="button" className={styles.read} onClick={onOpen}>
      <BookOpenTextIcon size={20} weight="fill" aria-hidden="true" />
      Read the Book of Hup
    </button>
  )
}
