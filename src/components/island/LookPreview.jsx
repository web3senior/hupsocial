'use client'

/**
 * @file components/island/LookPreview.jsx
 * @description Your islander on a glowing pad, for the look panel (LookEditor): the same figure
 * everyone sees, rebuilt as you pick, standing in a hero stance (islanderPose) and turning slowly,
 * lingering on the front, so you still see the side and back. The pad glows from its middle out to
 * a bright rim, with a soft halo round it and a column of light rising from it, fading as it climbs. Its own small
 * canvas, only while the panel is open.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { buildIslander, islanderLook } from './islanderFigure'
import { framePreview, heroPose } from './islanderPose'

// Turns a full circle every this many seconds, slowing to a third of that pace as it faces you
const TURN_SECONDS = 12
const LINGER = 0.68

// The pad's light, an electric cyan in a gray metal pad: `glow` its colour, `core` the hot pale middle, `deep` the
// outer pad, `body` the pad's dark sides, `wash` the light it throws up the legs. Change it here; every part of the pad reads from it
const LIGHT = { glow: '#2fd8ff', core: '#effdff', deep: '#16b6f2', body: '#4a525d', wash: '#2ac4ff' }
const PAD_RADIUS = 0.46
const COLUMN_HEIGHT = 1.15
const MOTES = 26

/** A css rgb() of a hex colour at `alpha` (0–1), for canvas gradients. */
const rgba = (hex, alpha) => {
  const color = new THREE.Color(hex)
  return `rgb(${Math.round(color.r * 255)} ${Math.round(color.g * 255)} ${Math.round(color.b * 255)} / ${alpha * 100}%)`
}

// --- Glow textures ---

/** A canvas texture drawn by `paint(context, size)`. */
const canvasTexture = (size, paint) => {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  paint(canvas.getContext('2d'), size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** A radial gradient from `stops` ([offset, css colour]) across a square. */
const radialTexture = (stops) =>
  canvasTexture(256, (context, size) => {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    for (const [offset, color] of stops) gradient.addColorStop(offset, color)
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
  })

// The column of light: strongest at its foot and gone by its top, and brighter where its wall turns
// away from you (its edges) than across its middle, so it wraps the figure in light without hiding
// it. Its colour runs from the hot core at the foot to the glow above
const COLUMN_VERTEX = /* glsl */ `
  varying float vHeight;
  varying float vEdge;
  void main() {
    vHeight = uv.y;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 viewNormal = normalize(normalMatrix * normal);
    vEdge = 1.0 - abs(dot(viewNormal, normalize(-mvPosition.xyz)));
    gl_Position = projectionMatrix * mvPosition;
  }
`
const COLUMN_FRAGMENT = /* glsl */ `
  uniform vec3 uGlow;
  uniform vec3 uCore;
  uniform float uStrength;
  varying float vHeight;
  varying float vEdge;
  void main() {
    float fade = pow(1.0 - vHeight, 2.4);
    float edge = 0.1 + 0.9 * pow(vEdge, 1.4);
    vec3 color = mix(uGlow, uCore, pow(1.0 - vHeight, 7.0) * 0.85);
    // The near wall, between you and the figure, is kept faint so the shoes and legs stay clear
    float near = gl_FrontFacing ? 0.3 : 1.0;
    gl_FragColor = vec4(color, fade * edge * near * uStrength);
    #include <colorspace_fragment>
  }
`

/** The pad and its light: textures and materials, made once per canvas. */
function usePadMaterials() {
  const materials = useMemo(() => {
    const { glow, core, deep } = LIGHT
    // The pad's face: a hot pale core, the glow deepening outward, then a bright rim at the edge
    const face = radialTexture([
      [0, rgba(core, 1)],
      [0.3, rgba(glow, 0.9)],
      [0.72, rgba(deep, 0.75)],
      [0.88, rgba(core, 1)],
      [0.95, rgba(glow, 0.8)],
      [1, rgba(glow, 0)],
    ])
    // The halo spilling onto the floor round it
    const halo = radialTexture([
      [0, rgba(glow, 0.6)],
      [0.45, rgba(glow, 0.3)],
      [1, rgba(glow, 0)],
    ])
    // The shadow the figure casts on the glowing pad, so the shoes stand out against it
    const contact = radialTexture([
      [0, 'rgb(8 14 28 / 70%)'],
      [0.5, 'rgb(8 14 28 / 45%)'],
      [1, 'rgb(8 14 28 / 0%)'],
    ])
    // One soft round mote
    const mote = radialTexture([
      [0, rgba('#ffffff', 1)],
      [0.3, rgba(core, 0.85)],
      [1, rgba(glow, 0)],
    ])
    const glowing = (map, opacity = 1) =>
      new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    return {
      textures: [face, halo, contact, mote],
      base: new THREE.MeshToonMaterial({ color: LIGHT.body }),
      rim: new THREE.MeshBasicMaterial({ color: core, toneMapped: false }),
      face: new THREE.MeshBasicMaterial({ map: face, transparent: true, depthWrite: false, toneMapped: false }),
      halo: glowing(halo, 0.9),
      contact: new THREE.MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false, toneMapped: false }),
      column: new THREE.ShaderMaterial({
        uniforms: { uGlow: { value: new THREE.Color(glow) }, uCore: { value: new THREE.Color(core) }, uStrength: { value: 0.95 } },
        vertexShader: COLUMN_VERTEX,
        fragmentShader: COLUMN_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
      mote: new THREE.PointsMaterial({ map: mote, size: 0.05, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    }
  }, [])
  useEffect(
    () => () => {
      materials.textures.forEach((texture) => texture.dispose())
      for (const key of ['base', 'rim', 'face', 'halo', 'contact', 'column', 'mote']) materials[key].dispose()
    },
    [materials],
  )
  return materials
}

/** The glowing pad the figure stands on, with motes drifting up its column of light. */
function Pad() {
  const materials = usePadMaterials()
  const motes = useRef(null)
  // Each mote: where round the pad, how far out, its speed, and where in its rise it starts
  const seeds = useMemo(
    () => Array.from({ length: MOTES }, (_, i) => ({ angle: (i / MOTES) * Math.PI * 2 + Math.sin(i * 7.3), reach: 0.15 + ((i * 0.37) % 1) * 0.26, speed: 0.12 + ((i * 0.61) % 1) * 0.12, phase: (i * 0.43) % 1 })),
    [],
  )
  const positions = useMemo(() => new Float32Array(MOTES * 3), [])
  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    seeds.forEach(({ angle, reach, speed, phase }, i) => {
      const rise = (phase + time * speed) % 1
      positions[i * 3] = Math.cos(angle + time * 0.2) * reach
      positions[i * 3 + 1] = rise * 0.9
      positions[i * 3 + 2] = Math.sin(angle + time * 0.2) * reach
    })
    if (motes.current) motes.current.geometry.attributes.position.needsUpdate = true
  })
  return (
    <group>
      {/* The pad's body, its glowing face and the bright edge round it */}
      <mesh position-y={-0.035} material={materials.base}>
        <cylinderGeometry args={[PAD_RADIUS, PAD_RADIUS * 1.06, 0.07, 64]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.001} material={materials.face}>
        <circleGeometry args={[PAD_RADIUS, 64]} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position-y={-0.002} material={materials.rim}>
        <torusGeometry args={[PAD_RADIUS * 1.01, 0.008, 6, 72]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.068} material={materials.halo}>
        <planeGeometry args={[PAD_RADIUS * 3.4, PAD_RADIUS * 3.4]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.003} material={materials.contact}>
        <planeGeometry args={[0.5, 0.5]} />
      </mesh>
      {/* The column of light rising from it, fading as it climbs */}
      <mesh position-y={COLUMN_HEIGHT / 2} material={materials.column}>
        <cylinderGeometry args={[PAD_RADIUS * 0.92, PAD_RADIUS * 0.96, COLUMN_HEIGHT, 64, 1, true]} />
      </mesh>
      <points ref={motes} material={materials.mote}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
      </points>
      {/* Its light, a soft wash up the legs from in front and behind, kept low so the shoes keep their colours */}
      <pointLight position={[0, 0.04, 0.6]} color={LIGHT.wash} intensity={0.35} distance={1.2} decay={2} />
      <pointLight position={[0, 0.04, -0.6]} color={LIGHT.wash} intensity={0.45} distance={1.2} decay={2} />
    </group>
  )
}

function Turntable({ seed, gender, style, adult }) {
  const spin = useRef(null)
  const camera = useThree(state => state.camera)
  const figure = useMemo(() => buildIslander(islanderLook(seed, gender, style, adult)), [seed, gender, style, adult])
  useEffect(() => () => figure.dispose(), [figure])
  useLayoutEffect(() => framePreview(camera, figure.height), [camera, figure.height])
  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    heroPose(figure.rig, time)
    // Slowest facing you (an angle of 0), fastest past the back
    const turn = (time * Math.PI * 2) / TURN_SECONDS
    if (spin.current) spin.current.rotation.y = turn - LINGER * Math.sin(turn)
  })
  return (
    <group ref={spin}>
      <primitive object={figure.root} />
    </group>
  )
}

/** @param {{ seed: string, gender: 'girl'|'boy', style: string|null, adult?: boolean, className?: string }} props */
export default function LookPreview({ seed, gender, style, adult = false, className }) {
  return (
    <div className={className} aria-hidden="true">
      <Canvas dpr={[1, 2]} camera={{ fov: 29 }} gl={{ alpha: true, antialias: true }}>
        <ambientLight intensity={0.85} />
        <directionalLight position={[2.5, 4, 3]} intensity={1.5} />
        {/* A cool rim from behind, picking the figure out against the glow */}
        <directionalLight position={[-2, 2.5, -3]} intensity={0.6} color="#e2c8ff" />
        <Pad />
        <Turntable seed={seed} gender={gender} style={style} adult={adult} />
      </Canvas>
    </div>
  )
}
