'use client'

/**
 * @file components/island/HupClub.jsx
 * @description The Hup Club, an open-air nightclub on its own island past the pier (terrain CLUB_ISLAND): the
 * building from clubModel, plus everything that moves or lights up on the music's beat (clubSound):
 * the LED dance floor rippling out from its middle, four moving-head lights on the truss sweeping
 * coloured beams (brighter after dark), the neon HUP CLUB sign, the DJ at the decks in headphones,
 * four dancers on podiums with poles, two women in bikinis and two men in swim briefs (clubDance),
 * the fog machines either side of the floor (ClubSteam), and at the gate where the bridge lands its
 * sign, the TICKETS sign on the booth and the barrier (raised: the gate stands open for now). Each frame it also tells clubSound how
 * near the visitor is (CLUB_EAR), so the music fades in as they walk up. Far from the camera,
 * nothing here is animated.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CLUB, CLUB_FLOOR, CLUB_SPOTS, clubAt, heightAt } from './terrain'
import { BARRIER, CYAN, DANCE_FLOOR, GATE_HEIGHT, PINK, PODIUM_HEIGHT, TRUSS_HEIGHT, WARM, buildClub } from './clubModel'
import { CLUB_EAR } from './clubSound'
import { CLUB_LIVE, clubBeat, useClubLive } from './clubLive'
import { BUILD_BEATS, SCENES } from './clubTracks'
import { dance, deejay } from './clubDance'
import { buildIslander, islanderLook } from './islanderFigure'
import { VISITOR } from './crowd'
import { SKY_UNIFORMS } from './daylight'
import { GlowSpot } from './GlowLights'
import ClubSteam from './ClubSteam'
import { SIGN_DEPTH, outline, toon } from './toon'

/** Beyond this from the camera (metres) the club's moving things aren't animated. */
const FAR = 90
/** How far out past the floor's edge the music can be heard, fading. */
const HEAR = 42
const CLUB_POINT = new THREE.Vector3(CLUB.x, 3, CLUB.z)
const near = (camera) => camera.position.distanceTo(CLUB_POINT) < FAR
/** The land's height at a point in the club's frame. */
const groundIn = (x, z) => {
  const at = clubAt(x, z)
  return heightAt(at.x, at.z)
}
const gateGround = groundIn(0, CLUB_SPOTS.gate.z)
const boothGround = groundIn(CLUB_SPOTS.gate.booth.x, CLUB_SPOTS.gate.booth.z)

/** The dancers on the podiums (CLUB_SPOTS order): who they are and how they look. */
const DANCERS = [
  { seed: 'club-dancer-mia', gender: 'girl', style: 's=2;c=1;h=waves;t=bikini;o=0' },
  { seed: 'club-dancer-leo', gender: 'boy', style: 's=4;c=0;h=quiff;t=shirtless;b=tie;o=3' },
  { seed: 'club-dancer-kai', gender: 'boy', style: 's=1;c=4;h=curls;t=shirtless;b=tie;o=1' },
  { seed: 'club-dancer-zoe', gender: 'girl', style: 's=5;c=8;h=ponytail;t=bikini;o=10' },
]
const DJ = { seed: 'club-dj', gender: 'boy', style: 's=3;c=0;h=buzz;t=tee;o=7' }

// --- On the deck: the light scene and the drops ---

/** The colours of the light scene the DJ picked. */
const sceneColors = () => (SCENES[CLUB_LIVE.state.scene] ?? SCENES[0]).colors

/** How hard a drop is hitting at `beat`: full for its first two beats, gone four beats on. */
function dropFlash(beat) {
  const { drop } = CLUB_LIVE.state
  if (drop === null || beat < drop) return 0
  return Math.max(0, Math.min(1, (drop + 4 - beat) / 2))
}

/** The beat the beams sweep to: over a build-up they run ahead, faster and faster toward the drop. */
function buildBeat(beat) {
  const { drop } = CLUB_LIVE.state
  const toDrop = drop === null ? Infinity : drop - beat
  if (toDrop <= 0 || toDrop > BUILD_BEATS) return beat
  return beat + (BUILD_BEATS - toDrop) ** 2 / 3
}

// --- The LED dance floor ---

const FLOOR_VERTEX = /* glsl */ `
  varying vec2 vUv;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const FLOOR_FRAGMENT = /* glsl */ `
  uniform float uBeat;
  uniform vec3 uColors[4];
  uniform float uFlash;
  varying vec2 vUv;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 palette(float k) {
    if (k < 0.25) return uColors[0];
    if (k < 0.5) return uColors[1];
    if (k < 0.75) return uColors[2];
    return uColors[3];
  }
  void main() {
    float cells = 11.0;
    vec2 cell = floor(vUv * cells);
    vec2 inCell = fract(vUv * cells);
    // A dark seam between tiles
    float seam = step(0.07, inCell.x) * step(0.07, inCell.y) * step(inCell.x, 0.93) * step(inCell.y, 0.93);
    // Each tile's colour changes every two beats; a ring of light runs out from the middle on each beat
    vec3 color = palette(hash(cell + floor(uBeat / 2.0) * 7.31));
    float dist = length(cell + 0.5 - cells * 0.5) / (cells * 0.5);
    float ring = exp(-pow(fract(uBeat - dist * 0.8) * 4.0, 2.0));
    float glow = 0.28 + 0.72 * max(max(ring, step(0.82, hash(cell * 1.7 + floor(uBeat))) * 0.7), uFlash);
    gl_FragColor = vec4(mix(vec3(0.04, 0.03, 0.07), color * glow, seam), 1.0);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

/** The floor's tiles in the scene's colours, rippling on the beat and flashing on a drop. */
function lightFloor(uniforms, beat) {
  uniforms.uBeat.value = beat
  sceneColors().forEach((color, k) => uniforms.uColors.value[k].set(color))
  uniforms.uFlash.value = dropFlash(beat) * (Math.floor(beat * 4) % 2 === 0 ? 1 : 0.35)
}

function DanceFloor({ top }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uBeat: { value: 0 }, uFlash: { value: 0 }, uColors: { value: SCENES[0].colors.map((color) => new THREE.Color(color)) } }]),
        vertexShader: FLOOR_VERTEX,
        fragmentShader: FLOOR_FRAGMENT,
        fog: true,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  const mesh = useRef(null)
  useFrame(({ camera }) => {
    if (mesh.current && near(camera)) lightFloor(mesh.current.material.uniforms, clubBeat())
  })
  return (
    <mesh ref={mesh} material={material} position={[DANCE_FLOOR.x, top + 0.02, DANCE_FLOOR.z]} rotation-x={-Math.PI / 2} receiveShadow>
      <planeGeometry args={[DANCE_FLOOR.size, DANCE_FLOOR.size]} />
    </mesh>
  )
}

// --- The sign ---

/** A neon sign's picture: `text` in pink, in a cyan frame, on the dark; `wide` canvas pixels across 256 high. */
function signTexture(text, wide = 1024) {
  const canvas = document.createElement('canvas')
  canvas.width = wide
  canvas.height = 256
  const context = canvas.getContext('2d')
  context.fillStyle = '#120a1c'
  context.fillRect(0, 0, wide, 256)
  context.lineWidth = 10
  context.strokeStyle = CYAN
  context.shadowColor = CYAN
  context.shadowBlur = 28
  context.strokeRect(22, 22, wide - 44, 212)
  context.font = '900 150px system-ui, -apple-system, "Segoe UI", sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.shadowColor = PINK
  context.shadowBlur = 40
  context.fillStyle = '#ffe3fa'
  context.fillText(text, wide / 2, 136)
  context.shadowBlur = 16
  context.fillStyle = PINK
  context.fillText(text, wide / 2, 136)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** A neon sign `width` metres across showing `text` (`wide` its picture's width), on a dark board. */
function Sign({ text, wide, width, position, rotation = 0 }) {
  const material = useMemo(() => new THREE.MeshBasicMaterial({ ...SIGN_DEPTH, map: signTexture(text, wide), toneMapped: false }), [text, wide])
  useEffect(
    () => () => {
      material.map.dispose()
      material.dispose()
    },
    [material],
  )
  const height = (width * 256) / wide
  return (
    <group position={position} rotation-y={rotation}>
      <mesh material={material}>
        <planeGeometry args={[width, height]} />
      </mesh>
      <mesh position-z={-0.06} material={toon('#120a1c')}>
        <boxGeometry args={[width + 0.1, height + 0.1, 0.1]} />
      </mesh>
    </group>
  )
}

/** The big sign hung under the truss over the DJ, and the one over the gate, facing the bridge. */
function Signs({ top }) {
  const z = CLUB_SPOTS.truss[0].z
  const { gate } = CLUB_SPOTS
  return (
    <>
      <Sign text="HUP CLUB" wide={1024} width={4.4} position={[0, top + TRUSS_HEIGHT - 0.85, z + 0.2]} />
      {[-1.6, 1.6].map((x) => (
        <mesh key={x} position={[x, top + TRUSS_HEIGHT - 0.85 + 0.85, z + 0.15]} material={toon('#c9ccd4')}>
          <boxGeometry args={[0.04, 0.6, 0.04]} />
        </mesh>
      ))}
      <Sign text="HUP CLUB" wide={1024} width={3.6} position={[0, gateGround + GATE_HEIGHT + 0.75, gate.z + 0.05]} />
      <Sign text="TICKETS" wide={900} width={1.5} position={[gate.booth.x, boothGround + 2.62, gate.booth.z + 0.6]} />
      <Sign text="BAR" wide={600} width={1.3} position={[CLUB_SPOTS.bar.x - 0.45, top + 2.85, CLUB_SPOTS.bar.z]} rotation={Math.PI / 2} />
    </>
  )
}

// --- The gate's barrier ---

/**
 * The barrier arm across the way in, striped red and white: raised while the gate is open (now,
 * for everyone), lowered across the bridge's end once tickets are needed.
 */
function Barrier({ open = true }) {
  const ground = groundIn(BARRIER.x, BARRIER.z)
  return (
    <group position={[BARRIER.x, ground + BARRIER.y, BARRIER.z]} rotation-z={open ? 1.35 : 0}>
      {[0, 1, 2, 3, 4, 5].map((k) => (
        <mesh key={k} position={[0.25 + k * 0.5, 0, 0]} material={toon(k % 2 ? '#ffffff' : '#e8364a')}>
          <boxGeometry args={[0.5, 0.09, 0.09]} />
        </mesh>
      ))}
    </group>
  )
}

// --- The moving heads ---

const BEAM_LENGTH = 9
const HEADS = [-3.3, -1.1, 1.1, 3.3]

/** Swings each head's beam on the beat and changes its colour every bar; after dark the beams show more. */
function aimBeams(heads, beat) {
  const night = SKY_UNIFORMS.uNight.value
  const colors = sceneColors()
  // Over a build-up the beams sweep faster and faster, then strobe white as it drops
  const flash = dropFlash(beat)
  heads.forEach((head, k) => {
    if (!head) return
    const swing = (buildBeat(beat) * Math.PI) / 4 + k * 1.3
    head.rotation.set(0.55 + 0.35 * Math.sin(swing), 0, (k % 2 ? 1 : -1) * 0.45 * Math.cos(swing * 0.75))
    const beam = head.children[1]
    if (flash > 0 && Math.floor(beat * 4) % 2 === 0) beam.material.color.set('#ffffff')
    else beam.material.color.set(colors[(Math.floor(beat / 4) + k) % colors.length])
    beam.material.opacity = 0.05 + 0.13 * night + 0.12 * flash
  })
}

function MovingHeads({ top }) {
  const heads = useRef([])
  const beamGeometry = useMemo(() => new THREE.ConeGeometry(0.85, BEAM_LENGTH, 20, 1, true).translate(0, -BEAM_LENGTH / 2, 0).rotateX(-Math.PI / 2), [])
  const materials = useMemo(() => HEADS.map(() => new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })), [])
  useEffect(
    () => () => {
      beamGeometry.dispose()
      materials.forEach((material) => material.dispose())
    },
    [beamGeometry, materials],
  )
  useFrame(({ camera }) => {
    if (near(camera)) aimBeams(heads.current, clubBeat())
  })
  const z = CLUB_SPOTS.truss[0].z
  return HEADS.map((x, k) => (
    <group key={x} position={[x, top + TRUSS_HEIGHT - 0.3, z]}>
      <group
        ref={(node) => {
          heads.current[k] = node
        }}
      >
        <mesh material={toon('#2a2a33')}>
          <boxGeometry args={[0.28, 0.28, 0.34]} />
        </mesh>
        {/* The beam, pointing out of the head's face (+z) and away down onto the floor */}
        <mesh geometry={beamGeometry} material={materials[k]} renderOrder={3} />
      </group>
    </group>
  ))
}

// --- The dancers and the DJ ---

/** A dancer's figure, in the swimwear they dance in. */
const dancerFigure = ({ seed, gender, style }) => buildIslander(islanderLook(seed, gender, style))

/** The DJ's figure, with headphones on. */
function deejayFigure() {
  const figure = buildIslander(islanderLook(DJ.seed, DJ.gender, DJ.style, false))
  const dark = toon('#1f1f26')
  const pink = toon(PINK)
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.013, 6, 18, Math.PI), dark)
  band.position.y = 0.01
  figure.rig.head.add(band)
  for (const side of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.04, 14), dark)
    cup.rotation.z = Math.PI / 2
    cup.position.set(side * 0.112, 0, 0)
    figure.rig.head.add(cup)
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.045, 12), pink)
    ring.rotation.z = Math.PI / 2
    ring.position.set(side * 0.118, 0, 0)
    figure.rig.head.add(ring)
  }
  const dispose = figure.dispose
  return {
    ...figure,
    dispose: () => {
      dispose()
      band.geometry.dispose()
      figure.rig.head.children.forEach((child) => child.isMesh && child.geometry.dispose())
    },
  }
}

function Dancer({ k, spot, top }) {
  const figure = useMemo(() => dancerFigure(DANCERS[k]), [k])
  useEffect(() => () => figure.dispose(), [figure])
  useFrame(({ camera }) => {
    if (near(camera)) dance(figure, clubBeat(), k)
  })
  // Facing in toward the dance floor, a step in front of the pole
  const facing = Math.atan2(DANCE_FLOOR.x - spot.x, DANCE_FLOOR.z + 1.5 - spot.z)
  return (
    <group position={[spot.x + Math.sin(facing) * 0.28, top + PODIUM_HEIGHT, spot.z + Math.cos(facing) * 0.28]} rotation-y={facing}>
      <primitive object={figure.root} />
    </group>
  )
}

/** The club's own DJ, at the decks whenever no player is. */
function Deejay({ top }) {
  const { dj } = useClubLive()
  const figure = useMemo(() => deejayFigure(), [])
  useEffect(() => () => figure.dispose(), [figure])
  useFrame(({ camera }) => {
    if (!dj && near(camera)) deejay(figure, clubBeat())
  })
  return (
    <group position={[CLUB_SPOTS.dj.x, top, CLUB_SPOTS.dj.z - 0.75]} visible={!dj}>
      <primitive object={figure.root} />
    </group>
  )
}

// --- Earshot ---

/** How much of the music the visitor hears where they stand: all of it on the floor, fading out past its edge. */
function listen() {
  if (!VISITOR.known) {
    CLUB_EAR.level = 0
    return
  }
  const out = Math.hypot(VISITOR.x - CLUB.x, VISITOR.z - CLUB.z) - CLUB_FLOOR.r
  const t = Math.max(0, Math.min(1, out / HEAR))
  CLUB_EAR.level = (1 - t) ** 2
}

function Earshot() {
  useFrame(listen)
  useEffect(
    () => () => {
      CLUB_EAR.level = 0
    },
    [],
  )
  return null
}

// --- The whole club ---

const INK = '#3a2a24'

export default function HupClub() {
  const built = useMemo(() => buildClub(), [])
  const glowMaterial = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), [])
  useEffect(
    () => () => {
      built.body.dispose()
      built.hull.dispose()
      built.glow.dispose()
      glowMaterial.dispose()
    },
    [built, glowMaterial],
  )
  const { top } = built
  return (
    <group position={[CLUB.x, 0, CLUB.z]} rotation-y={CLUB.facing}>
      <mesh geometry={built.body} material={toon('#ffffff', { vertexColors: true })} castShadow receiveShadow />
      <mesh geometry={built.hull} material={outline(INK)} />
      <mesh geometry={built.glow} material={glowMaterial} />
      {built.lights.map((light, k) => (
        <GlowSpot key={k} position={light.at} color={light.color} intensity={2.4} distance={8} halo={light.halo} />
      ))}
      <DanceFloor top={top} />
      <Signs top={top} />
      <Barrier open />
      <MovingHeads top={top} />
      <Deejay top={top} />
      {CLUB_SPOTS.podiums.map((spot, k) => (
        <Dancer key={k} k={k} spot={spot} top={top} />
      ))}
      <ClubSteam top={top} />
      <Earshot />
    </group>
  )
}
