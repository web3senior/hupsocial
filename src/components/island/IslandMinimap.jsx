'use client'

/**
 * @file components/island/IslandMinimap.jsx
 * @description The HUD's minimap: the island drawn once from the terrain (sea, sand, grass, the
 * mountain, trails, the stream and the decks), turned with the camera so straight ahead is up, with
 * you in the middle. It marks the places worth finding: today's gold X spots, your pink ones, your
 * chest and the jackpot when they're out, Trader Pete, the office, the falls, the cave and the dock.
 * N on the rim points north. MinimapWatch, inside the Canvas, moves it straight on the DOM, with no
 * React render per frame. A tap opens Map view.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import clsx from 'clsx'
import { CAVE, CLUB, FALLS, OFFICE, PATHS, PATH_WIDTH, PET_SHOP, PIER, SKULL_COVE, STREAM, STREAM_WIDTH, TRADER, WORLD_PORTAL, deckAt, heightAt, miniGround, volcanoRadius } from './terrain'
import styles from './IslandMinimap.module.scss'

// The image covers the world from -EXTENT to +EXTENT on both axes, out to the pirates' island, a pixel per two metres
const EXTENT = 285
const PIXELS = 285
const POOL_RADIUS = 4.25 * FALLS.scale

const COLORS = {
  deep: [22, 109, 154],
  sea: [32, 158, 187],
  shallow: [86, 211, 221],
  marsh: [44, 116, 87],
  sand: [238, 218, 160],
  dune: [246, 204, 112],
  grass: [145, 190, 74],
  forest: [73, 139, 58],
  rock: [161, 98, 65],
  peak: [255, 139, 46],
  deck: [164, 116, 72],
}

/** The map colour of the ground at (x, z). */
function colorAt(x, z) {
  if (deckAt(x, z) !== null) return COLORS.deck
  const height = heightAt(x, z)
  if (height < 0) return height < -3.5 ? COLORS.deep : height < -1 ? COLORS.sea : COLORS.shallow
  if (Math.hypot(x - FALLS.x, z - FALLS.z) < POOL_RADIUS) return COLORS.marsh
  // The mini islands: a lawn ringed by golden beach
  const isle = miniGround(x, z)
  if (isle.inland > 0) return isle.turf > 0 ? COLORS.grass : COLORS.dune
  if (height < 0.6) return COLORS.sand
  const radius = volcanoRadius(x, z)
  if (radius < 0.26) return COLORS.peak
  if (radius < 0.52) return COLORS.rock
  if (height < 4) return COLORS.grass
  return COLORS.forest
}

// Drawn once per page load and kept: the terrain never changes while you're here
let painted = null

/** The whole island as a PNG data URL, north up. */
function paintIsland() {
  if (painted) return painted
  const canvas = document.createElement('canvas')
  canvas.width = PIXELS
  canvas.height = PIXELS
  const context = canvas.getContext('2d')
  const image = context.createImageData(PIXELS, PIXELS)
  const step = (2 * EXTENT) / PIXELS
  for (let row = 0; row < PIXELS; row++) {
    for (let column = 0; column < PIXELS; column++) {
      const [r, g, b] = colorAt(-EXTENT + (column + 0.5) * step, -EXTENT + (row + 0.5) * step)
      const at = (row * PIXELS + column) * 4
      image.data[at] = r
      image.data[at + 1] = g
      image.data[at + 2] = b
      image.data[at + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)
  // Stroke the actual curves. Sampling only the pixel centres can break a
  // diagonal trail into dots at this resolution.
  context.translate(PIXELS / 2, PIXELS / 2)
  context.scale(1 / step, 1 / step)
  context.lineJoin = context.lineCap = 'round'
  const stroke = (points, width, color) => {
    context.beginPath()
    context.strokeStyle = color
    context.lineWidth = width
    context.moveTo(points[0].x, points[0].z)
    for (const point of points) context.lineTo(point.x, point.z)
    context.stroke()
  }
  for (const path of PATHS) stroke(path, PATH_WIDTH, '#ffe1a0')
  stroke(STREAM, STREAM_WIDTH, '#6cdefa')
  painted = canvas.toDataURL('image/png')
  return painted
}

const PLACES = [
  { id: 'pete', label: 'Pete', x: TRADER.x, z: TRADER.z },
  { id: 'office', label: 'Office', x: OFFICE.x, z: OFFICE.z },
  { id: 'portal', label: 'Portal', x: WORLD_PORTAL.x, z: WORLD_PORTAL.z },
  { id: 'pets', label: 'Pets', x: PET_SHOP.x, z: PET_SHOP.z },
  { id: 'falls', label: 'Falls', x: FALLS.x, z: FALLS.z },
  { id: 'cave', label: 'Cave', x: CAVE.x, z: CAVE.z },
  { id: 'dock', label: 'Dock', x: PIER.end.x, z: PIER.end.z },
  { id: 'cove', label: 'Pirates', x: SKULL_COVE.x, z: SKULL_COVE.z },
  { id: 'club', label: 'Club', x: CLUB.x, z: CLUB.z },
]

/** Where a world point sits on the map layer, as CSS. */
const placeAt = (x, z) => ({ left: `calc(${(x + EXTENT).toFixed(2)} * var(--k))`, top: `calc(${(z + EXTENT).toFixed(2)} * var(--k))` })

/**
 * Keeps the minimap on you and turned with the camera, on its DOM node's CSS variables.
 * @param {{ mapRef: React.RefObject<HTMLElement|null> }} props
 */
export function MinimapWatch({ mapRef }) {
  const look = useMemo(() => new THREE.Vector3(), [])
  const last = useRef({ x: NaN, z: NaN, turn: 0, visitor: null })
  useFrame(({ camera, scene }) => {
    const map = mapRef.current
    if (!map) return
    const seen = last.current
    // Found once and kept while it's still in the scene (searching the scene every frame is slow)
    if (!seen.visitor?.parent) seen.visitor = scene.getObjectByName('visitor') ?? null
    if (!seen.visitor) return
    const { x, z } = seen.visitor.position
    camera.getWorldDirection(look)
    // Looking straight down there's no heading to read: keep the last one
    const turn = Math.hypot(look.x, look.z) < 1e-4 ? seen.turn : -Math.atan2(look.x, -look.z)
    if (Math.abs(x - seen.x) < 0.05 && Math.abs(z - seen.z) < 0.05 && Math.abs(turn - seen.turn) < 0.002) return
    seen.x = x
    seen.z = z
    seen.turn = turn
    map.style.setProperty('--x', x.toFixed(2))
    map.style.setProperty('--z', z.toFixed(2))
    map.style.setProperty('--turn', `${turn.toFixed(4)}rad`)
  })
  return null
}

/**
 * @param {{ mapRef: React.RefObject<HTMLButtonElement|null>, spots: object[], privateSpots?: object[],
 *   chest?: object|null, jackpot?: object|null, onOpen: () => void, className?: string }} props
 */
export default function IslandMinimap({ mapRef, spots, privateSpots = [], chest = null, jackpot = null, onOpen, className }) {
  const [image, setImage] = useState(painted)
  useEffect(() => {
    if (image) return undefined
    // Off the first paint: the island and its HUD come up first. A 3D scene rarely leaves the page
    // idle, so it waits a second and a half at most
    const idle = window.requestIdleCallback ?? ((run) => window.setTimeout(run, 200))
    const cancel = window.cancelIdleCallback ?? window.clearTimeout
    const handle = idle(() => setImage(paintIsland()), { timeout: 1500 })
    return () => cancel(handle)
  }, [image])

  const marks = [
    ...spots.filter((spot) => !spot.dug).map((spot) => ({ key: `x${spot.i}`, kind: 'spot', ...spot })),
    ...privateSpots.filter((spot) => !spot.dug).map((spot) => ({ key: `p${spot.i}`, kind: 'private', ...spot })),
    ...(chest ? [{ key: 'chest', kind: 'chest', ...chest }] : []),
    ...(jackpot ? [{ key: 'jackpot', kind: 'jackpot', ...jackpot }] : []),
  ]
  const xCount = marks.filter((mark) => mark.kind === 'spot').length

  return (
    <button ref={mapRef} type="button" className={clsx(styles.minimap, className)} onClick={onOpen} aria-label={`Minimap${xCount ? `, ${xCount} gold X spots out` : ''}. Open the map`} title="Open the map">
      <span className={styles.minimap__view} aria-hidden="true">
        <span className={styles.minimap__layer} style={image ? { backgroundImage: `url(${image})` } : undefined}>
          {PLACES.map((place) => (
            <span key={place.id} className={styles.minimap__place} style={placeAt(place.x, place.z)}>
              <span className={styles['minimap__place-label']}>{place.label}</span>
            </span>
          ))}
          {marks.map((mark) => (
            <span key={mark.key} className={clsx(styles.minimap__mark, styles[`minimap__mark--${mark.kind}`])} style={placeAt(mark.x, mark.z)} />
          ))}
        </span>
        <span className={styles.minimap__me} />
      </span>
      <span className={styles.minimap__rim} aria-hidden="true">
        <span className={styles.minimap__north}>N</span>
      </span>
    </button>
  )
}
