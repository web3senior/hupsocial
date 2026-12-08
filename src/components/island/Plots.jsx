'use client'

/**
 * @file components/island/Plots.jsx
 * @description The plots on Hup Island: a ring on the ground round each (dashed white while it's for
 * sale, solid and pink once owned, brighter for the visitor's own), a little wooden sign with its
 * name or "For sale", and whatever its owner has placed on it. `PlotWatch` tells the page which plot the
 * walker stands on.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { PLOT_RADIUS } from '@/config/islandPlots'
import { sameAddress } from '@/lib/address'
import DecorObject from './DecorObject'
import { Palms } from './Scenery'
import { PALETTE, outline, toon } from './toon'
import { PLOTS, heightAt, islandProps, plotAt } from './terrain'


/**
 * A ring of short segments (dashed) or a whole one, lying on the ground: it runs round the sand rim,
 * which slopes, so every vertex is lifted to the land under it. Built flat in x/y, then turned flat
 * onto the ground, where local z is up and local y runs to world -z.
 */
function Ring({ plot, color, dashed, width = 0.24 }) {
  const geometry = useMemo(() => {
    let ring
    if (!dashed) ring = new THREE.RingGeometry(PLOT_RADIUS - width, PLOT_RADIUS, 96)
    else {
      const pieces = []
      const count = 36
      for (let i = 0; i < count; i++) {
        const start = (i / count) * Math.PI * 2
        pieces.push(new THREE.RingGeometry(PLOT_RADIUS - width, PLOT_RADIUS, 4, 1, start, (Math.PI * 2) / count / 1.8))
      }
      ring = mergeRings(pieces)
    }
    const position = ring.attributes.position
    for (let i = 0; i < position.count; i++) {
      position.setZ(i, heightAt(plot.x + position.getX(i), plot.z - position.getY(i)) - plot.y + 0.06)
    }
    return ring
  }, [plot, dashed, width])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} rotation-x={-Math.PI / 2}>
      <meshBasicMaterial color={color} transparent opacity={0.9} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  )
}

/** Joins flat ring pieces into one geometry (they share no attributes beyond position and uv). */
function mergeRings(pieces) {
  const positions = []
  const indices = []
  let offset = 0
  for (const piece of pieces) {
    const p = piece.attributes.position
    for (let i = 0; i < p.count; i++) positions.push(p.getX(i), p.getY(i), p.getZ(i))
    const index = piece.index.array
    for (let i = 0; i < index.length; i++) indices.push(index[i] + offset)
    offset += p.count
    piece.dispose()
  }
  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  merged.setIndex(indices)
  return merged
}

/** A sign's text, drawn once to a canvas. */
const signTexture = (lines) => {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const g = canvas.getContext('2d')
  g.fillStyle = '#fff6e6'
  g.beginPath()
  g.roundRect(8, 8, 496, 240, 36)
  g.fill()
  g.lineWidth = 10
  g.strokeStyle = '#9a6a3c'
  g.stroke()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#4a2f1f'
  g.font = '700 74px system-ui, sans-serif'
  g.fillText(lines[0], 256, lines[1] ? 96 : 128, 460)
  if (lines[1]) {
    g.fillStyle = '#9a6a3c'
    g.font = '600 52px system-ui, sans-serif'
    g.fillText(lines[1], 256, 180, 460)
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// The post stops just inside the board's bottom edge: it's thicker than the board, so any higher it
// pokes through both faces over the text
const signShapes = { post: new THREE.CylinderGeometry(0.08, 0.08, 1.2, 8), board: new THREE.BoxGeometry(1.6, 0.8, 0.08) }

/** Where the sign stands: on the grass top's edge, off to one side of the bridge from the main island. */
const SIGN_RADIUS = 7
const SIGN_TURN = 0.6

/** An island's sign; an owned island's opens its owner's card when tapped (`onPick`). */
function Sign({ lines, lift, onPick = null }) {
  const text = lines.join('|')
  const map = useMemo(() => signTexture(text.split('|')), [text])
  useEffect(() => () => map.dispose(), [map])
  const gl = useThree((state) => state.gl)
  const pointer = (cursor) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = cursor
  }
  const handlers = onPick
    ? {
        onClick: (event) => {
          event.stopPropagation()
          // A drag to turn the view that ends over the sign is not a tap on it
          if (event.delta > 8) return
          onPick()
        },
        onPointerOver: pointer('pointer'),
        onPointerOut: pointer(''),
      }
    : {}
  // Back to the plain cursor if the sign stops being tappable (or goes) while pointed at
  const tappable = Boolean(onPick)
  useEffect(() => {
    if (!tappable) return undefined
    return () => {
      gl.domElement.style.cursor = ''
    }
  }, [tappable, gl])
  return (
    <group position={[0, lift, SIGN_RADIUS]} {...handlers}>
      <mesh geometry={signShapes.post} material={toon(PALETTE.woodDark)} position-y={0.6} castShadow />
      <mesh geometry={signShapes.board} material={toon(PALETTE.wood)} position-y={1.55} castShadow />
      <mesh geometry={signShapes.board} material={outline(PALETTE.wood)} position-y={1.55} />
      {[1, -1].map((side) => (
        <mesh key={side} position={[0, 1.55, side * 0.045]} rotation-y={side < 0 ? Math.PI : 0}>
          <planeGeometry args={[1.5, 0.74]} />
          <meshBasicMaterial map={map} />
        </mesh>
      ))}
    </group>
  )
}

const speakerShapes = {
  cabinet: new THREE.BoxGeometry(0.62, 0.9, 0.46),
  face: new THREE.BoxGeometry(0.52, 0.8, 0.02),
  woofer: new THREE.CylinderGeometry(0.19, 0.19, 0.05, 24).rotateX(Math.PI / 2),
  ring: new THREE.TorusGeometry(0.21, 0.03, 8, 32),
  tweeter: new THREE.CylinderGeometry(0.08, 0.08, 0.05, 16).rotateX(Math.PI / 2),
  cap: new THREE.SphereGeometry(0.065, 12, 8),
  bar: new THREE.BoxGeometry(0.09, 1, 0.09).translate(0, 0.5, 0),
  foot: new THREE.BoxGeometry(0.1, 0.06, 0.1),
  head: new THREE.SphereGeometry(0.09, 10, 8).scale(1.25, 1, 1),
  stem: new THREE.BoxGeometry(0.03, 0.32, 0.03),
  hit: new THREE.BoxGeometry(1, 2.2, 1),
}
// Equalizer bars on top and the notes that float up, one bright colour each
const BAR_COLORS = ['#ff5c8a', '#ffc94a', '#5ce1a6', '#5cc8ff', '#b27bff']
const NOTE_COLORS = ['#ff5c8a', '#5cc8ff', '#ffc94a']
const barGlow = BAR_COLORS.map((color) => new THREE.MeshBasicMaterial({ color }))
const noteGlow = NOTE_COLORS.map((color) => new THREE.MeshBasicMaterial({ color }))
const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })

/** One music note: a tilted head and its stem. */
function Note({ material }) {
  return (
    <>
      <mesh geometry={speakerShapes.head} material={material} rotation-z={0.4} />
      <mesh geometry={speakerShapes.stem} material={material} position={[0.09, 0.15, 0]} />
    </>
  )
}

/**
 * A colourful speaker beside the sign of an island with a sound. While its sound plays for you the
 * woofer thumps, the ring round it cycles through the rainbow, the equalizer bars on top bounce and
 * notes float up; paused, it sits dark and still. A tap on it pauses or plays that island's sound,
 * for you only (a drag to look around doesn't count).
 */
function Speaker({ playing, paused, onToggle }) {
  const woofer = useRef(null)
  const bars = useRef(null)
  const notes = useRef(null)
  const body = useRef(null)
  const ring = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff5c8a' }), [])
  useEffect(() => () => ring.dispose(), [ring])
  const gl = useThree((state) => state.gl)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    notes.current.visible = playing
    if (!playing) {
      woofer.current.scale.setScalar(1)
      body.current.scale.setScalar(1)
      bars.current.children.forEach((bar) => bar.scale.set(1, 0.05, 1))
      ring.color.set(paused ? '#6b6478' : '#ff5c8a')
      return
    }
    const beat = Math.max(0, Math.sin(t * 9)) ** 2
    woofer.current.scale.setScalar(1 + beat * 0.16)
    body.current.scale.set(1 + beat * 0.025, 1 - beat * 0.02, 1 + beat * 0.025)
    ring.color.setHSL(THREE.MathUtils.euclideanModulo(t * 0.25, 1), 0.85, 0.62)
    bars.current.children.forEach((bar, i) => {
      bar.scale.set(1, 0.08 + Math.abs(Math.sin(t * (5 + i * 1.7) + i * 1.3)) * 0.32, 1)
    })
    notes.current.children.forEach((note, i) => {
      const rise = THREE.MathUtils.euclideanModulo(t * 0.42 + i / 3, 1)
      note.position.set((i - 1) * 0.2 + Math.sin(t * 2 + i * 3) * 0.1, 1.25 + rise * 1.2, 0.05)
      note.rotation.z = Math.sin(t * 3 + i) * 0.3
      note.scale.setScalar(Math.sin(Math.PI * rise) * 1.1)
    })
  })
  const pointer = (cursor) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = cursor
  }
  return (
    <group
      onClick={(event) => {
        event.stopPropagation()
        if (event.delta > 8) return
        onToggle()
      }}
      onPointerOver={pointer('pointer')}
      onPointerOut={pointer('')}
    >
      <mesh geometry={speakerShapes.hit} material={hitMaterial} position-y={1.1} />
      <group ref={body}>
        {[-1, 1].map((x) =>
          [-1, 1].map((z) => <mesh key={`${x}${z}`} geometry={speakerShapes.foot} material={toon('#2a2433')} position={[x * 0.24, 0.03, z * 0.16]} />),
        )}
        <mesh geometry={speakerShapes.cabinet} material={toon(paused ? '#8a7f99' : '#ff7bab')} position-y={0.51} castShadow />
        <mesh geometry={speakerShapes.cabinet} material={outline(paused ? '#8a7f99' : '#ff7bab')} position-y={0.51} />
        <mesh geometry={speakerShapes.face} material={toon(paused ? '#4a4356' : '#5b3d8f')} position={[0, 0.51, 0.23]} />
        <mesh ref={woofer} geometry={speakerShapes.woofer} material={toon('#1d1924')} position={[0, 0.36, 0.25]} />
        <mesh geometry={speakerShapes.ring} material={ring} position={[0, 0.36, 0.27]} />
        <mesh geometry={speakerShapes.cap} material={toon(paused ? '#8a7f99' : '#ffd84a')} position={[0, 0.36, 0.28]} />
        <mesh geometry={speakerShapes.tweeter} material={toon('#1d1924')} position={[0, 0.74, 0.25]} />
        <mesh geometry={speakerShapes.cap} material={toon(paused ? '#8a7f99' : '#5cc8ff')} position={[0, 0.74, 0.27]} scale={0.6} />
        <group ref={bars} position-y={0.96}>
          {barGlow.map((material, i) => (
            <mesh key={i} geometry={speakerShapes.bar} material={material} position-x={(i - 2) * 0.11} scale={[1, 0.05, 1]} />
          ))}
        </group>
      </group>
      <group ref={notes} visible={false}>
        {noteGlow.map((material, i) => (
          <group key={i}>
            <Note material={material} />
          </group>
        ))}
      </group>
    </group>
  )
}

// The speaker stands beside the sign, on the side away from the bridge
const SPEAKER_SIDE = 1.35

/**
 * @param {Map<number, { owner: string, name: string, objects: object[] }>} props.sold sold plots by id
 * @param {string|undefined} props.wallet
 * @param {number|null} props.editing the plot open in the editor, drawn by the editor instead
 * @param {Map<number, string>} [props.sounds] owners' sound URLs by plot id: those islands get a speaker
 * @param {number|null} [props.playing] the island whose sound you're hearing now
 * @param {Set<number>} [props.paused] islands whose sound you paused by tapping their speaker
 * @param {(plotId: number) => void} [props.onSpeaker] a tap on an island's speaker
 * @param {(plotId: number) => void} [props.onOwner] a tap on an owned island's sign
 * @param {(nft: { collection: string, tokenId: string }) => void} [props.onShowcase] a tap on an NFT frame
 */
export default function Plots({ sold, wallet, editing, sounds, playing = null, paused, onSpeaker, onOwner, onShowcase }) {
  // The rim palms of the islands still for sale; a sold island is its owner's to plant
  const rimPalms = useMemo(() => RIM_PALMS.filter((palm) => !sold.has(palm.plot)), [sold])
  return (
    <>
      <Palms palms={rimPalms} />
      {PLOTS.map((plot) => {
        const held = sold.get(plot.id)
        const mine = Boolean(held) && sameAddress(held.owner, wallet)
        const facing = Math.atan2(-plot.x, -plot.z) + SIGN_TURN
        const lift = heightAt(plot.x + Math.sin(facing) * SIGN_RADIUS, plot.z + Math.cos(facing) * SIGN_RADIUS) - plot.y
        const lines = held ? [held.name || `Island #${plot.id}`, held.name ? `#${plot.id}` : 'Owned'] : [`Island #${plot.id}`, 'For sale']
        return (
          <group key={plot.id} position={[plot.x, plot.y, plot.z]}>
            <Ring plot={plot} color={mine ? '#d9487a' : held ? '#ff9cc2' : '#ffffff'} dashed={!held} />
            <group rotation-y={facing}>
              <Sign lines={lines} lift={lift} onPick={held && onOwner ? () => onOwner(plot.id) : null} />
              {sounds?.has(plot.id) && (
                <group
                  position={[
                    SPEAKER_SIDE,
                    heightAt(plot.x + Math.cos(facing) * SPEAKER_SIDE + Math.sin(facing) * SIGN_RADIUS, plot.z - Math.sin(facing) * SPEAKER_SIDE + Math.cos(facing) * SIGN_RADIUS) - plot.y,
                    SIGN_RADIUS,
                  ]}
                >
                  <Speaker playing={playing === plot.id} paused={Boolean(paused?.has(plot.id))} onToggle={() => onSpeaker?.(plot.id)} />
                </group>
              )}
            </group>
            {held &&
              editing !== plot.id &&
              held.objects.map((object, i) => <DecorObject key={i} object={{ ...object, y: heightAt(plot.x + object.x, plot.z + object.z) - plot.y }} onShowcase={onShowcase} />)}
          </group>
        )
      })}
    </>
  )
}

const RIM_PALMS = islandProps().rimPalms

// An owner's sound carries this far past the island's buildable edge, fading out over the distance
const HEAR_FALLOFF = 22

/**
 * Tells the page which owner's sound is in earshot and how loud (checked five times a second):
 * the nearest island with a sound, at full level on it, fading to nothing HEAR_FALLOFF metres out.
 * @param {Map<number, string>} props.sounds sound URLs by plot id
 */
export function SoundWatch({ sounds, onSound }) {
  const last = useRef({ at: 0, url: null, level: 0, plot: null })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    let best = null
    for (const [id, url] of sounds) {
      const plot = PLOTS[id - 1]
      if (!plot || !url) continue
      const distance = Math.hypot(plot.x - visitor.position.x, plot.z - visitor.position.z)
      if (!best || distance < best.distance) best = { id, url, distance }
    }
    const level = best ? Math.max(0, Math.min(1, 1 - (best.distance - PLOT_RADIUS) / HEAR_FALLOFF)) : 0
    const url = level > 0 ? best.url : null
    const plot = level > 0 ? best.id : null
    if (url !== last.current.url || plot !== last.current.plot || Math.abs(level - last.current.level) > 0.04 || (level === 0) !== (last.current.level === 0)) {
      last.current.url = url
      last.current.level = level
      last.current.plot = plot
      onSound({ url, level, plot })
    }
  })
  return null
}

/** Tells the page which plot the walker is standing on (checked a few times a second). */
export function PlotWatch({ onPlot }) {
  const last = useRef({ at: 0, plot: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.25) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const plot = plotAt(visitor.position.x, visitor.position.z)?.id ?? null
    if (plot !== last.current.plot) {
      last.current.plot = plot
      onPlot(plot)
    }
  })
  return null
}
