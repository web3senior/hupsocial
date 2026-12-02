'use client'

/**
 * @file components/island/Plots.jsx
 * @description The plots on Hup Island: a ring on the ground round each (dashed white while it's for
 * sale, solid and pink once owned, brighter for the visitor's own), a little wooden sign with its
 * name or "For sale", and whatever its owner has placed on it. `PlotWatch` tells the page which plot the
 * walker stands on.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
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

function Sign({ lines, lift }) {
  const text = lines.join('|')
  const map = useMemo(() => signTexture(text.split('|')), [text])
  useEffect(() => () => map.dispose(), [map])
  return (
    <group position={[0, lift, SIGN_RADIUS]}>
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

/**
 * @param {Map<number, { owner: string, name: string, objects: object[] }>} props.sold sold plots by id
 * @param {string|undefined} props.wallet
 * @param {number|null} props.editing the plot open in the editor, drawn by the editor instead
 */
export default function Plots({ sold, wallet, editing }) {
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
              <Sign lines={lines} lift={lift} />
            </group>
            {held &&
              editing !== plot.id &&
              held.objects.map((object, i) => <DecorObject key={i} object={{ ...object, y: heightAt(plot.x + object.x, plot.z + object.z) - plot.y }} />)}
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
  const last = useRef({ at: 0, url: null, level: 0 })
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
      if (!best || distance < best.distance) best = { url, distance }
    }
    const level = best ? Math.max(0, Math.min(1, 1 - (best.distance - PLOT_RADIUS) / HEAR_FALLOFF)) : 0
    const url = level > 0 ? best.url : null
    if (url !== last.current.url || Math.abs(level - last.current.level) > 0.04 || (level === 0) !== (last.current.level === 0)) {
      last.current.url = url
      last.current.level = level
      onSound({ url, level })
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
