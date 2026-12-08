'use client'

/**
 * @file components/island/AdBoard.jsx
 * @description The ad billboard on the arrival beach, a few steps up from the market board and
 * turned toward where visitors arrive. A roadside billboard: one steel pole with a round Hup logo
 * plate, a tapering neck carrying the hupsocial wordmark, a bar with see-through slots, and the
 * steel-framed face, lit by five spotlights on arms over each side, their cones of light glowing
 * brighter as night falls. Both faces show this week's ad (lib/islandAds.js, approved ads only),
 * or, with no ad running, an invitation to book a week. A tap opens its card (IslandAds) to see the
 * ad's link or book a slot. The picture is drawn through Hup's own IPFS image route, so the canvas
 * can paint it.
 */

import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useIslandAds } from '@/hooks/useHupIsland'
import { resolveIPFSImageUrl } from '@/lib/storageHelper'
import { useIslandAdsStore } from '@/stores/useIslandAdsStore'
import { SKY_UNIFORMS } from './daylight'
import { SPAWN, heightAt } from './terrain'
import { toon } from './toon'

// Clear of every seeded prop by two metres, six from the market board and nine from the office
const X = 6.8
const Z = 49.2
const BASE = heightAt(X, Z)
const FACING = Math.atan2(SPAWN.x - X, SPAWN.z - Z)

// --- The build, from the ground up (metres) ---

const STEEL = '#2a2a2e'
const LAMP = '#1b1b1e'
const POLE = { w: 0.5, d: 0.4, top: 1.9 }
const LOGO = { r: 0.27, y: 1.42 }
const NECK = { bottom: 0.66, top: 1, h: 0.34, d: 0.36 }
const BAR = { h: 0.3, d: 0.34 }
// The face is 2:1, the shape advertisers are asked for, inside a slim steel frame
const FACE = { w: 4.8, h: 2.4 }
const FRAME = { w: 5, h: 2.6, d: 0.3 }
const BAR_Y = POLE.top + NECK.h
const FRAME_Y = BAR_Y + BAR.h + FRAME.h / 2
const FRAME_TOP = BAR_Y + BAR.h + FRAME.h
// Five lamps a side, splaying out a little from where their arms leave the frame
const LAMPS = [-1.92, -0.96, 0, 0.96, 1.92]
const LAMP_UP = 0.5
const LAMP_OUT = 0.75
const LIGHT_COLOR = '#fff1c2'

// The face's canvas (2:1), the wordmark's and the logo plate's
const WIDTH = 1024
const HEIGHT = 512

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

const pole = new THREE.BoxGeometry(POLE.w, POLE.top, POLE.d)
const frame = new THREE.BoxGeometry(FRAME.w, FRAME.h, FRAME.d)
const bar = new THREE.BoxGeometry(FRAME.w, BAR.h, BAR.d)
const face = new THREE.PlaneGeometry(FACE.w, FACE.h)
const strip = new THREE.PlaneGeometry(FRAME.w - 0.04, BAR.h - 0.04)
const plate = new THREE.CylinderGeometry(LOGO.r, LOGO.r, 0.05, 32).rotateX(Math.PI / 2)
const plateFace = new THREE.CircleGeometry(LOGO.r * 0.94, 32)
const wordmark = new THREE.PlaneGeometry(0.84, 0.21)
// The neck: a trapezoid, wide under the bar and narrowing to the pole
const neck = (() => {
  const shape = new THREE.Shape()
  shape.moveTo(-NECK.bottom / 2, 0)
  shape.lineTo(NECK.bottom / 2, 0)
  shape.lineTo(NECK.top / 2, NECK.h)
  shape.lineTo(-NECK.top / 2, NECK.h)
  shape.closePath()
  return new THREE.ExtrudeGeometry(shape, { depth: NECK.d, bevelEnabled: false }).translate(0, 0, -NECK.d / 2)
})()
// A spotlight: a hood wider at its mouth, on a flat bar, and the arm holding it
const hood = new THREE.CylinderGeometry(0.08, 0.15, 0.14, 12)
const hoodBar = new THREE.BoxGeometry(0.34, 0.035, 0.13)
const arm = new THREE.BoxGeometry(0.04, 1, 0.04).translate(0, 0.5, 0)
// Its light: a cone opening from the lamp, one unit long down -y
const cone = new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0)

// Brightest at the lamp, fading along its length and soft at the edges; faint by day, glowing by night
const LIGHT_VERTEX = /* glsl */ `
  varying float vAlong;
  varying vec3 vViewNormal;
  varying vec3 vViewPosition;
  void main() {
    vAlong = -position.y;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = view.xyz;
    vViewNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * view;
  }
`
const LIGHT_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uNight;
  varying float vAlong;
  varying vec3 vViewNormal;
  varying vec3 vViewPosition;
  void main() {
    float facing = abs(dot(normalize(vViewNormal), normalize(-vViewPosition)));
    float strength = pow(1.0 - vAlong, 1.5) * pow(facing, 1.4) * mix(0.12, 0.5, uNight);
    gl_FragColor = vec4(uColor * strength, 1.0);
  }
`

/** Draws `image` to cover the frame, cropping what doesn't fit. */
function cover(ctx, image, { x, y, w, h }) {
  const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight)
  const sw = w / scale
  const sh = h / scale
  ctx.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, x, y, w, h)
}

/**
 * The face's own ground while there's no picture to show: flat deep navy inside a faint inset
 * line. Dark, so the unlit face doesn't glare by night or vanish into the snow.
 */
function paintBackdrop(ctx) {
  ctx.fillStyle = '#14203a'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(18, 18, WIDTH - 36, HEIGHT - 36, 14)
  ctx.stroke()
}

/** The face: the ad's picture, or the dark ground with the invitation (or the title while it loads). */
function paint(texture, image, ad, weekUsd) {
  const ctx = texture.image.getContext('2d')
  if (ad && image?.complete && image.naturalWidth) {
    cover(ctx, image, { x: 0, y: 0, w: WIDTH, h: HEIGHT })
    // Marked as an ad, small, in the corner
    ctx.fillStyle = 'rgba(20, 20, 24, 0.72)'
    ctx.beginPath()
    ctx.roundRect(WIDTH - 92, HEIGHT - 50, 76, 36, 8)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 24px system-ui'
    ctx.textAlign = 'center'
    ctx.fillText('AD', WIDTH - 54, HEIGHT - 24)
    texture.needsUpdate = true
    return
  }
  ctx.save()
  paintBackdrop(ctx)
  ctx.textAlign = 'center'
  if (ad) {
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 60px system-ui'
    ctx.fillText(ad.title, WIDTH / 2, HEIGHT / 2 + 20, WIDTH - 100)
  } else {
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 96px system-ui'
    ctx.fillText('Your ad here', WIDTH / 2, 205)
    ctx.font = '36px system-ui'
    ctx.fillStyle = '#c4cbe0'
    ctx.fillText(`One week on Hup Island's beach · ${usd.format(weekUsd)}`, WIDTH / 2, 272, WIDTH - 120)
    // The call to action, a flat cyan pill (the wordmark's cyan) with dark text
    ctx.font = 'bold 38px system-ui'
    const label = 'Tap to book a week'
    const pill = { w: ctx.measureText(label).width + 96, h: 78 }
    const left = (WIDTH - pill.w) / 2
    const top = 330
    ctx.fillStyle = '#2ec5f0'
    ctx.beginPath()
    ctx.roundRect(left, top, pill.w, pill.h, pill.h / 2)
    ctx.fill()
    ctx.fillStyle = '#0f1b2e'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, WIDTH / 2, top + pill.h / 2 + 2)
  }
  ctx.restore()
  texture.needsUpdate = true
}

/** A canvas texture of `width` × `height`, drawn once by `draw`. */
function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

/** The bar's slots: a row of dashes, short and long by turns, cut clear through dark steel. */
const drawStrip = (ctx) => {
  const { width, height } = ctx.canvas
  ctx.fillStyle = STEEL
  ctx.fillRect(0, 0, width, height)
  // Each dash is cleared, not painted, so it's see-through
  ctx.globalCompositeOperation = 'destination-out'
  const short = width * 0.012
  const long = width * 0.046
  const gap = width * 0.017
  const dash = height * 0.34
  let x = width * 0.03
  for (let i = 0; x + short < width * 0.975; i++) {
    const w = i % 2 ? long : short
    if (x + w > width * 0.975) break
    ctx.fillRect(x, (height - dash) / 2, w, dash)
    x += w + gap
  }
}

/** The neck's wordmark, flat white, on a clear ground. */
const drawWordmark = (ctx) => {
  const { width, height } = ctx.canvas
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 92px system-ui'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('hupsocial', width / 2, height / 2 + 4, width - 24)
}

/** The logo plate: a white ring on dark steel, Hup's logo in white in the middle once it loads. */
function drawPlate(ctx, logo) {
  const { width } = ctx.canvas
  const middle = width / 2
  ctx.clearRect(0, 0, width, width)
  ctx.fillStyle = '#1f1f22'
  ctx.beginPath()
  ctx.arc(middle, middle, middle, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = width * 0.035
  ctx.beginPath()
  ctx.arc(middle, middle, middle * 0.84, 0, Math.PI * 2)
  ctx.stroke()
  if (!logo?.naturalWidth) return
  // Tinted white on its own canvas first, so only the logo's shape takes the colour
  const h = width * 0.46
  const w = (h * logo.naturalWidth) / logo.naturalHeight
  const tint = document.createElement('canvas')
  tint.width = Math.ceil(w)
  tint.height = Math.ceil(h)
  const tctx = tint.getContext('2d')
  tctx.drawImage(logo, 0, 0, w, h)
  tctx.globalCompositeOperation = 'source-in'
  tctx.fillStyle = '#ffffff'
  tctx.fillRect(0, 0, w, h)
  ctx.drawImage(tint, middle - w / 2, middle - h / 2)
}

/** One side's five spotlights, each on its arm from the frame's top, its cone falling on the face. */
function Spotlights({ side, light }) {
  return LAMPS.map((x) => {
    const lamp = new THREE.Vector3(x, FRAME_TOP + LAMP_UP, side * LAMP_OUT)
    const foot = new THREE.Vector3(x * 0.92, FRAME_TOP, side * (FRAME.d / 2 - 0.02))
    const reach = lamp.clone().sub(foot)
    const armTilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), reach.clone().normalize())
    // The light aims at the top third of the face, under the lamp
    const target = new THREE.Vector3(x, FRAME_Y + FACE.h * 0.1, side * (FRAME.d / 2 + 0.01))
    const beam = target.clone().sub(lamp)
    const beamTilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), beam.clone().normalize())
    // Its mouth turned back toward the face
    const hoodTilt = new THREE.Euler(side * 0.55, 0, 0)
    return (
      <group key={x}>
        <mesh geometry={arm} material={toon(LAMP)} position={foot} quaternion={armTilt} scale={[1, reach.length(), 1]} castShadow />
        <group position={lamp} rotation={hoodTilt}>
          <mesh geometry={hood} material={toon(LAMP, { snow: true })} castShadow />
          <mesh geometry={hoodBar} material={toon(LAMP)} position-y={-0.08} castShadow />
        </group>
        <mesh geometry={cone} material={light} position={lamp} quaternion={beamTilt} scale={[0.5, beam.length() * 1.15, 0.5]} />
      </group>
    )
  })
}

export default function AdBoard() {
  const { board } = useIslandAds()
  const show = useIslandAdsStore((state) => state.show)
  const gl = useThree((state) => state.gl)
  const ad = board?.ad ?? null
  const weekUsd = board?.weekUsd ?? 0
  const texture = useMemo(() => canvasTexture(WIDTH, HEIGHT, () => {}), [])
  const stripTexture = useMemo(() => canvasTexture(1024, 64, drawStrip), [])
  const wordTexture = useMemo(() => canvasTexture(512, 128, drawWordmark), [])
  const plateTexture = useMemo(() => canvasTexture(256, 256, (ctx) => drawPlate(ctx, null)), [])
  const light = useMemo(
    () =>
      new THREE.ShaderMaterial({
        // uNight is island time's own, shared with the sky
        uniforms: { uColor: { value: new THREE.Color(LIGHT_COLOR) }, uNight: SKY_UNIFORMS.uNight },
        vertexShader: LIGHT_VERTEX,
        fragmentShader: LIGHT_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [],
  )
  useEffect(
    () => () => {
      for (const disposable of [texture, stripTexture, wordTexture, plateTexture, light]) disposable.dispose()
    },
    [texture, stripTexture, wordTexture, plateTexture, light],
  )

  // Hup's logo, painted onto the plate once it loads
  useEffect(() => {
    const logo = new Image()
    const paintPlate = () => {
      drawPlate(plateTexture.image.getContext('2d'), logo)
      plateTexture.needsUpdate = true
    }
    logo.addEventListener('load', paintPlate)
    logo.src = '/logo.svg'
    return () => logo.removeEventListener('load', paintPlate)
  }, [plateTexture])

  const picture = ad?.image ?? null
  const image = useMemo(() => {
    if (!picture) return null
    const element = new Image()
    element.decoding = 'async'
    element.src = resolveIPFSImageUrl(picture, { width: 1024, still: true })
    return element
  }, [picture])

  useEffect(() => {
    const redraw = () => paint(texture, image, ad, weekUsd)
    image?.addEventListener('load', redraw)
    redraw()
    return () => image?.removeEventListener('load', redraw)
  }, [texture, image, ad, weekUsd])

  // Leaving while pointed at mustn't leave the page with a pointer cursor
  useEffect(
    () => () => {
      gl.domElement.style.cursor = ''
    },
    [gl],
  )
  const pointer = (cursor) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = cursor
  }

  return (
    <group
      position={[X, BASE, Z]}
      rotation-y={FACING}
      onClick={(event) => {
        event.stopPropagation()
        // A drag to turn the view that ends over the board is not a tap on it
        if (event.delta > 8) return
        show()
      }}
      onPointerOver={pointer('pointer')}
      onPointerOut={pointer('')}
    >
      <mesh geometry={pole} material={toon(STEEL)} position-y={POLE.top / 2} castShadow />
      <mesh geometry={neck} material={toon(STEEL)} position-y={POLE.top} castShadow />
      <mesh geometry={bar} material={toon(STEEL)} position-y={BAR_Y + BAR.h / 2} castShadow />
      <mesh geometry={frame} material={toon(STEEL, { snow: true })} position-y={FRAME_Y} castShadow />
      {[-1, 1].map((side) => {
        const turn = side === 1 ? 0 : Math.PI
        return (
          <group key={side}>
            <mesh geometry={face} position={[0, FRAME_Y, side * (FRAME.d / 2 + 0.005)]} rotation-y={turn}>
              <meshBasicMaterial map={texture} toneMapped={false} />
            </mesh>
            <mesh geometry={strip} position={[0, BAR_Y + BAR.h / 2, side * (BAR.d / 2 + 0.005)]} rotation-y={turn}>
              <meshBasicMaterial map={stripTexture} transparent toneMapped={false} />
            </mesh>
            <mesh geometry={wordmark} position={[0, POLE.top + NECK.h * 0.52, side * (NECK.d / 2 + 0.005)]} rotation-y={turn}>
              <meshBasicMaterial map={wordTexture} transparent toneMapped={false} />
            </mesh>
            <mesh geometry={plate} material={toon(STEEL)} position={[0, LOGO.y, side * (POLE.d / 2 + 0.025)]} />
            <mesh geometry={plateFace} position={[0, LOGO.y, side * (POLE.d / 2 + 0.052)]} rotation-y={turn}>
              <meshBasicMaterial map={plateTexture} transparent toneMapped={false} />
            </mesh>
            <Spotlights side={side} light={light} />
          </group>
        )
      })}
    </group>
  )
}
