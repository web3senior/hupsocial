'use client'

/**
 * @file components/island/AdBoard.jsx
 * @description The ad billboard on the arrival beach, a few steps up from the market board and
 * turned toward where visitors arrive (terrain's AD_BOARD). A beach-bar sign: two log posts lashed
 * with rope, a plank frame round the face, a thatched palm roof with a straw fringe, warm string
 * lights sagging under each eave, a tiki torch either side, and a little plank hung under the face
 * with Hup's logo and HUP. The bulbs and flames glow faintly by day and brightly as night falls.
 * Both faces show this week's ad (lib/islandAds.js, approved ads only), or, with no ad running, an
 * invitation to book a week (its price is on the card, not the board). A tap opens its card
 * (IslandAds) to see the ad's link or book a slot. The picture is drawn through Hup's own IPFS
 * image route, so the canvas can paint it.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useIslandAds } from '@/hooks/useHupIsland'
import { resolveIPFSImageUrl } from '@/lib/storageHelper'
import { useIslandAdsStore } from '@/stores/useIslandAdsStore'
import { SKY_UNIFORMS } from './daylight'
import { AD_BOARD, adBoardAt, heightAt } from './terrain'
import { SIGN_DEPTH, PALETTE, toon } from './toon'

const BASE = heightAt(AD_BOARD.x, AD_BOARD.z)
/** How far the ground under a point `across` the board sits above (or below) the ground at its middle. */
const groundAt = (across) => {
  const at = adBoardAt(across)
  return heightAt(at.x, at.z) - BASE
}

// --- The build, from the ground up (metres) ---

const ROPE = '#e3cc95'
const STRAW = '#e2bd72'
const STRAW_DARK = '#c69a4c'
const WIRE = '#3a2a1f'
const POST = { r: 0.15, top: 0.12 }
// The face is 2:1, the shape advertisers are asked for, framed by planks
const FACE = { w: 4.8, h: 2.4 }
const PLANK = 0.16
const FRAME = { d: 0.3, back: 0.14, bottom: 1.05 }
const FRAME_Y = FRAME.bottom + PLANK + FACE.h / 2
const FRAME_TOP = FRAME.bottom + PLANK * 2 + FACE.h
// The roof sits on the posts' tops: a thatched ridge over both faces
const ROOF = { base: FRAME_TOP + 0.14, w: AD_BOARD.post * 2 + 0.8, d: 1.15, h: 0.55, fringe: 0.22 }
// String lights: a sagging wire from post to post under each eave, its bulbs along it
const BULBS = 13
const STRING = { y: ROOF.base - 0.14, z: ROOF.d / 2 - 0.14, sag: 0.2 }
const BULB_DAY = new THREE.Color('#f1e2bc')
const BULB_NIGHT = new THREE.Color('#ffcf6a')
// The hung HUP plank under the face
const SIGN = { w: 1.3, h: 0.38, d: 0.06, y: 0.62 }
// A tiki torch: a bamboo pole, its woven cup and flame
const TORCH = { h: 2.1, r: 0.045 }

// The face's canvas (2:1)
const WIDTH = 1024
const HEIGHT = 512

const post = new THREE.CylinderGeometry(POST.r * 0.85, POST.r, 1, 10).translate(0, 0.5, 0)
const lashing = new THREE.TorusGeometry(POST.r + 0.02, 0.028, 6, 14).rotateX(Math.PI / 2)
const back = new THREE.BoxGeometry(FACE.w, FACE.h, FRAME.back)
const rail = new THREE.BoxGeometry(AD_BOARD.post * 2, PLANK, FRAME.d)
const stile = new THREE.BoxGeometry(PLANK, FACE.h, FRAME.d)
const face = new THREE.PlaneGeometry(FACE.w, FACE.h)
// The roof: a long three-sided prism, its ridge along the board
const roof = (() => {
  const shape = new THREE.Shape()
  shape.moveTo(-ROOF.d / 2, 0)
  shape.lineTo(ROOF.d / 2, 0)
  shape.lineTo(0, ROOF.h)
  shape.closePath()
  return new THREE.ExtrudeGeometry(shape, { depth: ROOF.w, bevelEnabled: false }).translate(0, 0, -ROOF.w / 2).rotateY(Math.PI / 2)
})()
const ridge = new THREE.CylinderGeometry(0.07, 0.07, ROOF.w + 0.1, 8).rotateZ(Math.PI / 2)
const fringe = new THREE.PlaneGeometry(ROOF.w, ROOF.fringe)
const bulb = new THREE.SphereGeometry(0.055, 10, 8)
const sign = new THREE.BoxGeometry(SIGN.w, SIGN.h, SIGN.d)
const signFace = new THREE.PlaneGeometry(SIGN.w - 0.04, SIGN.h - 0.04)
const cord = new THREE.CylinderGeometry(0.012, 0.012, 1, 5).translate(0, -0.5, 0)
const pole = new THREE.CylinderGeometry(TORCH.r * 0.9, TORCH.r, TORCH.h, 8).translate(0, TORCH.h / 2, 0)
const node = new THREE.CylinderGeometry(TORCH.r + 0.012, TORCH.r + 0.012, 0.035, 8)
const cup = new THREE.CylinderGeometry(0.11, 0.065, 0.22, 10)
const flame = new THREE.ConeGeometry(0.075, 0.28, 8).translate(0, 0.14, 0)

/** Where a string's wire hangs `u` of the way from post to post (0 to 1): a gentle sag in the middle. */
const stringAt = (u, side) => new THREE.Vector3(-AD_BOARD.post + u * AD_BOARD.post * 2, STRING.y - STRING.sag * (1 - (2 * u - 1) ** 2), side * STRING.z)
const wires = [-1, 1].map((side) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 17 }, (_, k) => stringAt(k / 16, side))), 32, 0.011, 5))
// Each bulb hangs a little under the wire, evenly along it; both strings' in one list
const BULB_AT = [-1, 1].flatMap((side) => Array.from({ length: BULBS }, (_, i) => stringAt((i + 0.5) / BULBS, side).add(new THREE.Vector3(0, -0.06, 0))))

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
function paint(texture, image, ad) {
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
    ctx.fillText('One week on Hup Island’s beach', WIDTH / 2, 272, WIDTH - 120)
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

/** A soft round glow, white, for the bulbs' and flames' light (tinted where it's used). */
const drawGlow = (ctx) => {
  const { width } = ctx.canvas
  const glow = ctx.createRadialGradient(width / 2, width / 2, 0, width / 2, width / 2, width / 2)
  glow.addColorStop(0, 'rgba(255, 255, 255, 1)')
  glow.addColorStop(0.3, 'rgba(255, 255, 255, 0.5)')
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, width, width)
}

/** The roof's fringe: straw hanging in uneven points, clear between them. */
const drawFringe = (ctx) => {
  const { width, height } = ctx.canvas
  ctx.fillStyle = STRAW_DARK
  ctx.fillRect(0, 0, width, height * 0.3)
  ctx.beginPath()
  ctx.moveTo(0, height * 0.3)
  const step = width / 64
  for (let k = 0; k <= 64; k++) {
    // Each tuft its own length, the same every time
    const length = 0.62 + 0.38 * Math.abs(Math.sin(k * 12.9898))
    ctx.lineTo(k * step, k % 2 ? height * length : height * 0.32)
  }
  ctx.lineTo(width, 0)
  ctx.lineTo(0, 0)
  ctx.closePath()
  ctx.fill()
  // A few darker strands
  ctx.strokeStyle = 'rgba(90, 60, 25, 0.35)'
  ctx.lineWidth = 2
  for (let k = 1; k < 64; k += 2) {
    ctx.beginPath()
    ctx.moveTo(k * step, height * 0.1)
    ctx.lineTo(k * step, height * 0.55)
    ctx.stroke()
  }
}

/** The hung plank: weathered wood, Hup's logo and HUP burnt in dark brown once the logo loads. */
function drawSign(ctx, logo) {
  const { width, height } = ctx.canvas
  ctx.fillStyle = '#d7a86e'
  ctx.fillRect(0, 0, width, height)
  // Grain
  ctx.strokeStyle = 'rgba(120, 75, 35, 0.28)'
  ctx.lineWidth = 2
  for (let k = 0; k < 9; k++) {
    const y = ((k + 0.5) / 9) * height
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(width * 0.3, y + 6 * Math.sin(k), width * 0.7, y - 6 * Math.cos(k), width, y + 3)
    ctx.stroke()
  }
  const ink = '#4a2a14'
  ctx.font = 'bold 104px system-ui'
  ctx.letterSpacing = '14px'
  ctx.textBaseline = 'middle'
  const text = 'HUP'
  const textWidth = ctx.measureText(text).width
  const mark = logo?.naturalWidth ? { h: height * 0.62, w: (height * 0.62 * logo.naturalWidth) / logo.naturalHeight } : null
  const gap = mark ? 26 : 0
  const left = (width - textWidth - (mark ? mark.w + gap : 0)) / 2
  if (mark) {
    // Tinted on its own canvas first, so only the logo's shape takes the ink
    const tint = document.createElement('canvas')
    tint.width = Math.ceil(mark.w)
    tint.height = Math.ceil(mark.h)
    const tctx = tint.getContext('2d')
    tctx.drawImage(logo, 0, 0, mark.w, mark.h)
    tctx.globalCompositeOperation = 'source-in'
    tctx.fillStyle = ink
    tctx.fillRect(0, 0, mark.w, mark.h)
    ctx.drawImage(tint, left, (height - mark.h) / 2)
  }
  ctx.fillStyle = ink
  ctx.textAlign = 'left'
  ctx.fillText(text, left + (mark ? mark.w + gap : 0), height / 2 + 6)
}

/** A tiki torch `across` the board from its middle: bamboo, a woven cup, and its flickering flame. */
function TikiTorch({ across, flameRef, glowRef, glowMap }) {
  const ground = groundAt(across)
  return (
    <group position={[across, ground, 0]}>
      <mesh geometry={pole} material={toon('#d8b46a')} castShadow />
      {[0.5, 1, 1.5].map((y) => (
        <mesh key={y} geometry={node} material={toon('#b8924a')} position-y={y} />
      ))}
      <mesh geometry={cup} material={toon('#8a5a2e', { snow: true })} position-y={TORCH.h + 0.08} castShadow />
      <group ref={flameRef} position-y={TORCH.h + 0.17}>
        <mesh geometry={flame}>
          <meshBasicMaterial color="#ff9a3c" toneMapped={false} />
        </mesh>
        <mesh geometry={flame} scale={0.55} position-y={0.01}>
          <meshBasicMaterial color="#fff0a0" toneMapped={false} />
        </mesh>
      </group>
      <sprite ref={glowRef} position-y={TORCH.h + 0.32} scale={1.3} renderOrder={3}>
        <spriteMaterial map={glowMap} color="#ffae52" blending={THREE.AdditiveBlending} depthWrite={false} transparent opacity={0} />
      </sprite>
    </group>
  )
}

export default function AdBoard() {
  const { board } = useIslandAds()
  const show = useIslandAdsStore((state) => state.show)
  const gl = useThree((state) => state.gl)
  const ad = board?.ad ?? null
  const texture = useMemo(() => canvasTexture(WIDTH, HEIGHT, () => {}), [])
  const glowTexture = useMemo(() => canvasTexture(128, 128, drawGlow), [])
  const fringeTexture = useMemo(() => canvasTexture(1024, 64, drawFringe), [])
  const signTexture = useMemo(() => canvasTexture(512, 150, (ctx) => drawSign(ctx, null)), [])
  useEffect(
    () => () => {
      for (const disposable of [texture, glowTexture, fringeTexture, signTexture]) disposable.dispose()
    },
    [texture, glowTexture, fringeTexture, signTexture],
  )

  // The bulbs' glows, one point each, so both strings are one draw
  const glowPoints = useMemo(() => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(BULB_AT.flatMap((at) => [at.x, at.y, at.z]), 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(BULB_AT.length * 3).fill(1), 3))
    return geometry
  }, [])
  useEffect(() => () => glowPoints.dispose(), [glowPoints])

  // Hup's logo, burnt onto the hung plank once it loads
  useEffect(() => {
    const logo = new Image()
    const paintSign = () => {
      drawSign(signTexture.image.getContext('2d'), logo)
      signTexture.needsUpdate = true
    }
    logo.addEventListener('load', paintSign)
    logo.src = '/logo.svg'
    return () => logo.removeEventListener('load', paintSign)
  }, [signTexture])

  const picture = ad?.image ?? null
  const image = useMemo(() => {
    if (!picture) return null
    const element = new Image()
    element.decoding = 'async'
    element.src = resolveIPFSImageUrl(picture, { width: 1024, still: true })
    return element
  }, [picture])

  useEffect(() => {
    const redraw = () => paint(texture, image, ad)
    image?.addEventListener('load', redraw)
    redraw()
    return () => image?.removeEventListener('load', redraw)
  }, [texture, image, ad])

  const bulbs = useRef(null)
  const glows = useRef(null)
  const flames = useRef([])
  const torchGlows = useRef([])
  // The bulbs' instances: placed once
  useEffect(() => {
    const mesh = bulbs.current
    if (!mesh) return
    const matrix = new THREE.Matrix4()
    BULB_AT.forEach((at, i) => mesh.setMatrixAt(i, matrix.makeTranslation(at.x, at.y, at.z)))
    mesh.instanceMatrix.needsUpdate = true
  }, [])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const night = SKY_UNIFORMS.uNight.value
    if (bulbs.current) bulbs.current.material.color.lerpColors(BULB_DAY, BULB_NIGHT, night)
    const points = glows.current
    if (points) {
      // Each bulb breathes a little on its own beat
      const color = points.geometry.attributes.color
      for (let i = 0; i < BULB_AT.length; i++) {
        const level = 0.8 + 0.2 * Math.sin(t * 1.6 + i * 1.7)
        color.setXYZ(i, level, level * 0.82, level * 0.5)
      }
      color.needsUpdate = true
      points.material.opacity = 0.12 + 0.75 * night
    }
    flames.current.forEach((group, k) => {
      if (!group) return
      const flicker = Math.sin(t * 11 + k * 2.3) * 0.12 + Math.sin(t * 17.3 + k) * 0.07
      group.scale.set(1 - flicker * 0.4, 1 + flicker, 1 - flicker * 0.4)
      const glow = torchGlows.current[k]
      if (glow) glow.material.opacity = (0.2 + 0.65 * night) * (0.88 + flicker)
    })
  })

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
      position={[AD_BOARD.x, BASE, AD_BOARD.z]}
      rotation-y={AD_BOARD.facing}
      onClick={(event) => {
        event.stopPropagation()
        // A drag to turn the view that ends over the board is not a tap on it
        if (event.delta > 8) return
        show()
      }}
      onPointerOver={pointer('pointer')}
      onPointerOut={pointer('')}
    >
      {/* The posts, sunk a little into the sand wherever it lies, lashed where the rails meet them */}
      {[-1, 1].map((side) => {
        const ground = groundAt(side * AD_BOARD.post) - 0.3
        return (
          <group key={side} position-x={side * AD_BOARD.post}>
            <mesh geometry={post} material={toon(PALETTE.trunk)} position-y={ground} scale-y={ROOF.base + POST.top - ground} castShadow />
            {[FRAME.bottom + PLANK / 2, FRAME_TOP - PLANK / 2].map((y) => (
              <mesh key={y} geometry={lashing} material={toon(ROPE)} position-y={y} />
            ))}
          </group>
        )
      })}
      {/* The plank frame round the face, and the boards behind it */}
      <mesh geometry={back} material={toon(PALETTE.woodDark)} position-y={FRAME_Y} castShadow />
      <mesh geometry={rail} material={toon(PALETTE.wood, { snow: true })} position-y={FRAME.bottom + PLANK / 2} castShadow />
      <mesh geometry={rail} material={toon(PALETTE.wood, { snow: true })} position-y={FRAME_TOP - PLANK / 2} castShadow />
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={stile} material={toon(PALETTE.wood)} position={[side * (FACE.w / 2 + PLANK / 2), FRAME_Y, 0]} castShadow />
      ))}
      {/* The thatched roof, its ridge log and its straw fringe over each face */}
      <mesh geometry={roof} material={toon(STRAW, { snow: true })} position-y={ROOF.base} castShadow />
      <mesh geometry={ridge} material={toon(PALETTE.trunkDark, { snow: true })} position-y={ROOF.base + ROOF.h} castShadow />
      {[-1, 1].map((side) => {
        const turn = side === 1 ? 0 : Math.PI
        return (
          <group key={side}>
            <mesh geometry={fringe} position={[0, ROOF.base - ROOF.fringe / 2 + 0.02, side * (ROOF.d / 2 + 0.01)]} rotation-y={turn}>
              <meshBasicMaterial map={fringeTexture} transparent alphaTest={0.4} side={THREE.DoubleSide} color="#d9c39a" />
            </mesh>
            <mesh geometry={face} position={[0, FRAME_Y, side * (FRAME.back / 2 + 0.005)]} rotation-y={turn}>
              <meshBasicMaterial {...SIGN_DEPTH} map={texture} toneMapped={false} />
            </mesh>
            <mesh geometry={signFace} position={[0, SIGN.y, side * (SIGN.d / 2 + 0.003)]} rotation-y={turn}>
              <meshBasicMaterial {...SIGN_DEPTH} map={signTexture} color="#e8dccb" />
            </mesh>
            <mesh geometry={wires[side === 1 ? 1 : 0]} material={toon(WIRE)} />
          </group>
        )
      })}
      {/* The plank hung under the face on two cords */}
      <mesh geometry={sign} material={toon(PALETTE.woodDark)} position-y={SIGN.y} castShadow />
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={cord} material={toon(ROPE)} position={[side * SIGN.w * 0.36, FRAME.bottom, 0]} scale-y={FRAME.bottom - SIGN.y - SIGN.h / 2} />
      ))}
      {/* String lights: the bulbs, then their glow */}
      <instancedMesh ref={bulbs} args={[bulb, undefined, BULB_AT.length]} frustumCulled={false}>
        <meshBasicMaterial color={BULB_DAY} toneMapped={false} />
      </instancedMesh>
      <points ref={glows} geometry={glowPoints} renderOrder={3}>
        <pointsMaterial map={glowTexture} size={0.55} sizeAttenuation vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0} />
      </points>
      {[-1, 1].map((side, k) => (
        <TikiTorch
          key={side}
          across={side * AD_BOARD.torch}
          glowMap={glowTexture}
          flameRef={(group) => {
            flames.current[k] = group
          }}
          glowRef={(sprite) => {
            torchGlows.current[k] = sprite
          }}
        />
      ))}
    </group>
  )
}
