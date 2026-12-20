'use client'

/**
 * @file components/island/IslandTv.jsx
 * @description An island's TV (lib/islandTv.js), drawn where terrain's plotPerks puts it: a wide
 * screen in a plank frame on two log legs, with rabbit-ear aerials, its screen turned in over the
 * island. The screen shows what's on (the video's still and title, from the world's `tv`), or a
 * test card when nothing is, and glows the same by day and night. A tap opens the TV (TvPanel).
 * Drawn in world space.
 */

import { useEffect, useMemo, useState } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { youtubeThumb } from '@/config/islandTv'
import { SIGN_DEPTH, PALETTE, outline, toon } from './toon'
import { heightAt, plotPerks } from './terrain'
import { displayTrim } from './harbourModels'

const SCREEN = { width: 2.6, height: 1.46, lift: 1.05 }
const FRAME = 0.12
const CANVAS = { width: 512, height: 288 }

const shapes = {
  trim: displayTrim(SCREEN.width + 2 * FRAME, SCREEN.height + 2 * FRAME, FRAME),
  box: new THREE.BoxGeometry(1, 1, 1),
  leg: new THREE.CylinderGeometry(0.09, 0.11, 1, 8),
  ear: new THREE.CylinderGeometry(0.018, 0.018, 1, 6).translate(0, 0.5, 0),
  tip: new THREE.SphereGeometry(0.045, 8, 6),
  screen: new THREE.PlaneGeometry(SCREEN.width, SCREEN.height),
}

/** Text across the screen's foot, cut to fit. */
const caption = (g, text, y) => {
  g.font = '600 26px system-ui, sans-serif'
  let line = text
  while (line.length > 4 && g.measureText(line).width > CANVAS.width - 48) line = line.slice(0, -2)
  g.fillText(line === text ? text : `${line.trimEnd()}…`, 24, y)
}

/** The screen's picture: a still with its title on a dark strip, or the test card. */
function paint(canvas, screen, still) {
  const g = canvas.getContext('2d')
  const { width, height } = CANVAS
  if (still) {
    // The still fills the screen (YouTube's are 4:3 with bars: crop to 16:9)
    const crop = still.height * 0.125
    g.drawImage(still, 0, crop, still.width, still.height - crop * 2, 0, 0, width, height)
  } else if (screen?.video) {
    const sky = g.createLinearGradient(0, 0, 0, height)
    sky.addColorStop(0, '#26314f')
    sky.addColorStop(1, '#10131d')
    g.fillStyle = sky
    g.fillRect(0, 0, width, height)
    g.fillStyle = '#ffffff'
    g.font = '700 96px system-ui, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('▶', width / 2, height / 2 - 18)
  } else {
    // A test card: nothing on
    const bars = ['#e8e8e8', '#e8d33b', '#3bc9d6', '#3fc04a', '#c63fc0', '#d63b3b', '#2b3bd0']
    bars.forEach((color, i) => {
      g.fillStyle = color
      g.fillRect((i * width) / bars.length, 0, width / bars.length + 1, height * 0.72)
    })
    g.fillStyle = '#16181f'
    g.fillRect(0, height * 0.72, width, height * 0.28)
    g.fillStyle = '#ffffff'
    g.font = '700 34px system-ui, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('HUP TV', width / 2, height * 0.86)
  }
  if (screen?.video) {
    g.textAlign = 'left'
    g.textBaseline = 'alphabetic'
    g.fillStyle = 'rgba(0, 0, 0, 0.62)'
    g.fillRect(0, height - 64, width, 64)
    g.fillStyle = screen.playing ? '#e5484d' : '#8a8f9c'
    g.beginPath()
    g.arc(30, height - 40, 8, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#ffffff'
    g.font = '700 18px system-ui, sans-serif'
    g.fillText(screen.playing ? 'ON AIR' : 'PAUSED', 46, height - 33)
    g.fillStyle = '#ffffff'
    caption(g, screen.title || 'YouTube', height - 10)
  }
}

/** Paints the screen's texture again and sends it to the GPU. */
function repaint(texture, screen, still) {
  paint(texture.image, screen, still)
  texture.needsUpdate = true
}

/**
 * The screen's texture for what's on: painted at once, then again with the video's still when it
 * loads (a still that can't be drawn into the scene leaves the plain card).
 */
function useScreenTexture(screen) {
  const video = screen?.video ?? null
  const title = screen?.title ?? null
  const playing = Boolean(screen?.playing)
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = CANVAS.width
    canvas.height = CANVAS.height
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return map
  }, [])
  // The still that loaded, and for which video: another video's never shows
  const [loadedStill, setLoadedStill] = useState(null)
  const still = loadedStill?.video === video ? loadedStill.image : null

  useEffect(() => {
    if (!video) return undefined
    let gone = false
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => !gone && setLoadedStill({ video, image })
    image.src = youtubeThumb(video)
    return () => {
      gone = true
    }
  }, [video])

  useEffect(() => {
    repaint(texture, { video, title, playing }, still)
  }, [texture, video, title, playing, still])

  useEffect(() => () => texture.dispose(), [texture])
  return texture
}

/**
 * @param {number} props.plotId
 * @param {{ video: string|null, title: string|null, playing: boolean }|null} props.screen what's on
 * @param {(() => void)|null} [props.onOpen] a tap on the TV; null leaves it untappable
 */
export default function IslandTv({ plotId, screen, onOpen = null }) {
  const spot = plotPerks(plotId)?.tv
  const texture = useScreenTexture(screen)
  const gl = useThree((state) => state.gl)
  const screenMaterial = useMemo(() => new THREE.MeshBasicMaterial({ ...SIGN_DEPTH, map: texture, toneMapped: false }), [texture])
  useEffect(() => () => screenMaterial.dispose(), [screenMaterial])

  useEffect(() => {
    if (!onOpen) return undefined
    return () => {
      gl.domElement.style.cursor = ''
    }
  }, [onOpen, gl])

  if (!spot) return null
  const y = heightAt(spot.x, spot.z)
  const pointer = (cursor) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = cursor
  }
  const handlers = onOpen
    ? {
        onClick: (event) => {
          event.stopPropagation()
          if (event.delta > 8) return
          onOpen()
        },
        onPointerOver: pointer('pointer'),
        onPointerOut: pointer(''),
      }
    : {}
  const middle = SCREEN.lift + SCREEN.height / 2
  const outerWidth = SCREEN.width + FRAME * 2
  const outerHeight = SCREEN.height + FRAME * 2

  return (
    <group position={[spot.x, y, spot.z]} rotation-y={spot.facing} {...handlers}>
      {/* Two log legs into the sand, and a plank across behind the screen */}
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={shapes.leg} material={toon(PALETTE.woodDark)} position={[side * (SCREEN.width / 2 - 0.25), (SCREEN.lift + 0.3) / 2, -0.12]} scale={[1, SCREEN.lift + 0.3, 1]} castShadow />
      ))}
      {/* The cabinet: a plank frame with a back */}
      <mesh geometry={shapes.box} material={toon(PALETTE.wood)} position={[0, middle, -0.06]} scale={[outerWidth, outerHeight, 0.14]} castShadow />
      <mesh geometry={shapes.box} material={outline(PALETTE.wood)} position={[0, middle, -0.06]} scale={[outerWidth, outerHeight, 0.14]} />
      {/* The screen, unlit so it glows at night */}
      <mesh geometry={shapes.screen} material={screenMaterial} position={[0, middle, 0.012]} />
      <mesh geometry={shapes.trim} material={toon('#ffffff', { vertexColors: true })} position={[0, middle, 0.014]} />
      {/* Rabbit-ear aerials */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 0.12, SCREEN.lift + outerHeight - FRAME / 2, -0.06]} rotation-z={-side * 0.5}>
          <mesh geometry={shapes.ear} material={toon('#9aa0a8')} scale={[1, 0.75, 1]} />
          <mesh geometry={shapes.tip} material={toon('#d8dbe0')} position-y={0.75} />
        </group>
      ))}
      <mesh geometry={shapes.box} material={toon(PALETTE.woodDark)} position={[0, SCREEN.lift + outerHeight - FRAME / 2 + 0.04, -0.06]} scale={[0.34, 0.1, 0.2]} />
    </group>
  )
}
