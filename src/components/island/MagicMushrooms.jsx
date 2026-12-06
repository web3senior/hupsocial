'use client'

/**
 * @file components/island/MagicMushrooms.jsx
 * @description The magic mushroom clusters tucked into Hup Island's wooded meadows. A patch is a
 * big toadstool with others leaning out round it and a few buttons at their feet, in fairy colours
 * (ruby, violet, sea-glass teal, honey): gills under every cap, a skirt round the big ones' stems,
 * spots that glow. The caps shine softly by themselves and the gills light up from under them, a
 * halo of light breathes round each cap, a pool of coloured light lies on the ground round the
 * patch, and spores drift up glittering. All of it glows brighter as night falls (island time's
 * uNight). Instanced, the halos and spores one cloud of points and the pools one mesh, so every
 * patch on the island draws in a handful of calls.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { heightAt } from './terrain'
import { gradientMap, outline } from './toon'
import { mushroomShapes, mushroomSpot } from './propBuilders'
import { SKY_UNIFORMS } from './daylight'

// Each kind: its cap, the light it gives, its spots, and the cap's shape (width, height as a share)
const KINDS = [
  { cap: '#ff4d6d', glow: '#ff8fb1', spots: '#fff1f4', width: 0.36, tall: 1 },
  { cap: '#9b5cff', glow: '#c9a2ff', spots: '#f1e4ff', width: 0.31, tall: 1.4 },
  { cap: '#1fc8c0', glow: '#7ff6f0', spots: '#e6fffd', width: 0.4, tall: 0.72 },
  { cap: '#ffb347', glow: '#ffd98a', spots: '#fff6d8', width: 0.38, tall: 0.86 },
]
const STEM = '#fff3dc'
const SPOTS_PER_CAP = 9
const SPORES_PER_PATCH = 14
// The glow's two sorts of point
const HALO = 0
const SPORE = 1
// The pool of light round a patch: its reach (m), and the rings and spokes it's laid out on, so
// it follows the ground
const POOL_RADIUS = 1.9
const POOL_RINGS = 5
const POOL_SPOKES = 28

// A repeatable 0..1 from two numbers
const lucky = (a, b) => (Math.abs(Math.sin(a * 91.7 + b * 12.3)) * 43758.5453) % 1

const GLOW_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uNight;
  uniform float uScale;
  attribute float aSize;
  attribute float aSeed;
  attribute float aKind;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;
  #include <fog_pars_vertex>
  void main() {
    vec3 p = position;
    float alpha;
    if (aKind > 0.5 && aKind < 1.5) {
      // A spore: rises a metre and a half, wandering, fading in and out, twinkling, then again
      float life = fract(uTime * (0.045 + 0.04 * fract(aSeed * 7.13)) + aSeed);
      p.y += life * 1.6;
      p.x += sin(uTime * 0.7 + aSeed * 40.0) * 0.28 * life;
      p.z += cos(uTime * 0.6 + aSeed * 23.0) * 0.28 * life;
      alpha = sin(life * 3.14159) * (0.65 + 0.35 * sin(uTime * 5.0 + aSeed * 90.0)) * mix(0.45, 1.0, uNight);
    } else {
      // A halo breathes
      alpha = (0.8 + 0.2 * sin(uTime * 1.3 + aSeed * 30.0)) * mix(0.13, 0.55, uNight);
    }
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    // Sized in metres; faded out right up close, so walking into a patch doesn't white the screen
    gl_PointSize = min(aSize * uScale / -mvPosition.z, 900.0);
    vAlpha = alpha * smoothstep(0.6, 2.5, -mvPosition.z);
    vColor = aColor;
    vKind = aKind;
    #include <fog_vertex>
  }
`

const GLOW_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;
  #include <fog_pars_fragment>
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    // A soft falloff; a spore has a bright core in it
    float light = pow(1.0 - d, 2.2);
    if (vKind > 0.5) light = pow(1.0 - d, 3.0) * 0.7 + smoothstep(0.32, 0.0, d);
    gl_FragColor = vec4(vColor * light * vAlpha, 1.0);
    // Added light fades into the distance rather than taking the fog's colour
    #ifdef USE_FOG
      gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    #include <colorspace_fragment>
  }
`

const POOL_VERTEX = /* glsl */ `
  attribute vec2 aOffset;
  attribute vec3 aColor;
  attribute float aSeed;
  varying vec2 vOffset;
  varying vec3 vColor;
  varying float vSeed;
  #include <fog_pars_vertex>
  void main() {
    vOffset = aOffset;
    vColor = aColor;
    vSeed = aSeed;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const POOL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uNight;
  varying vec2 vOffset;
  varying vec3 vColor;
  varying float vSeed;
  #include <fog_pars_fragment>
  void main() {
    float d = length(vOffset);
    float light = pow(max(0.0, 1.0 - d), 2.0) * mix(0.07, 0.42, uNight) * (0.88 + 0.12 * sin(uTime * 0.8 + vSeed * 20.0));
    gl_FragColor = vec4(vColor * light, 1.0);
    #ifdef USE_FOG
      gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    #include <colorspace_fragment>
  }
`

/** One instanced mesh (and its ink outline when `ink` is given) placed from a list of matrices. */
function Batch({ geometry, material, matrices, colors = null, ink = null, cast = true }) {
  const body = useRef(null)
  const hull = useRef(null)
  useLayoutEffect(() => {
    for (const mesh of [body.current, hull.current]) {
      if (!mesh) continue
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
    if (colors && body.current) {
      colors.forEach((color, i) => body.current.setColorAt(i, color))
      body.current.instanceColor.needsUpdate = true
    }
  }, [matrices, colors])
  if (!matrices.length) return null
  return (
    <>
      <instancedMesh ref={body} args={[geometry, material, matrices.length]} castShadow={cast} receiveShadow />
      {ink && <instancedMesh ref={hull} args={[geometry, outline(ink), matrices.length]} />}
    </>
  )
}

/** Where each patch's mushrooms stand, and the glow round them. */
function layout(patches) {
  const parts = { stems: [], skirts: [], caps: KINDS.map(() => []), gills: [], gillColors: [], spots: [], spotColors: [] }
  const glow = { position: [], size: [], seed: [], kind: [], color: [] }
  const pool = { position: [], offset: [], color: [], seed: [] }
  const shine = (at, size, seed, kind, color) => {
    glow.position.push(at.x, at.y, at.z)
    glow.size.push(size)
    glow.seed.push(seed)
    glow.kind.push(kind)
    const linear = new THREE.Color(color)
    glow.color.push(linear.r, linear.g, linear.b)
  }
  patches.forEach((patch, p) => {
    // Two kinds to a patch, taking turns
    const pair = [KINDS[p % KINDS.length], KINDS[(p + 1 + (p % 2)) % KINDS.length]]
    const count = 4 + (p % 3)
    const buttons = 2 + (p % 2)
    for (let i = 0; i < count + buttons; i++) {
      const luck = lucky(p + 1, i)
      const button = i >= count
      const angle = (i / (button ? buttons : count)) * Math.PI * 2 + patch.turn + luck + (button ? 0.6 : 0)
      const distance = i === 0 ? 0 : button ? 0.3 + luck * 0.55 : 0.45 + luck * 0.35
      const size = i === 0 ? 1 : button ? 0.22 + luck * 0.1 : i > 3 ? 0.4 + luck * 0.15 : 0.62 + luck * 0.2
      const x = patch.x + Math.cos(angle) * distance
      const z = patch.z + Math.sin(angle) * distance
      // Lean away from the middle of the cluster, round the axis UP × outward
      const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.sin(angle), 0, -Math.cos(angle)), i === 0 ? 0 : 0.12 + luck * 0.14)
      const mushroom = new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z) - 0.02, z), lean, new THREE.Vector3(size, size, size))
      parts.stems.push(mushroom)
      if (size > 0.7) parts.skirts.push(mushroom)
      const k = i % 2
      const kind = pair[k]
      const index = KINDS.indexOf(kind)
      const cap = mushroom.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(0, 0.37, 0), new THREE.Quaternion(), new THREE.Vector3(kind.width, kind.width * kind.tall, kind.width)))
      parts.caps[index].push(cap)
      parts.gills.push(cap)
      parts.gillColors.push(new THREE.Color(kind.spots).lerp(new THREE.Color(kind.glow), 0.35))
      for (let s = 0; s < (button ? 4 : SPOTS_PER_CAP); s++) {
        parts.spots.push(cap.clone().multiply(mushroomSpot(s, luck)))
        parts.spotColors.push(new THREE.Color(kind.spots))
      }
      // A halo round the cap, as wide as three caps
      shine(new THREE.Vector3(0, 0.42 + 0.2 * kind.width * kind.tall, 0).applyMatrix4(mushroom), size * kind.width * 3.4, luck, HALO, kind.glow)
    }
    // A pool of light on the ground round the patch, its rings and spokes laid on the ground
    const color = new THREE.Color(pair[0].glow).lerp(new THREE.Color(pair[1].glow), 0.3)
    const seed = lucky(p, 99)
    const at = (ring, spoke) => {
      const reach = ring / POOL_RINGS
      const angle = (spoke / POOL_SPOKES) * Math.PI * 2
      const x = patch.x + Math.cos(angle) * reach * POOL_RADIUS
      const z = patch.z + Math.sin(angle) * reach * POOL_RADIUS
      return [x, heightAt(x, z) + 0.04, z, Math.cos(angle) * reach, Math.sin(angle) * reach]
    }
    const put = ([x, y, z, u, v]) => {
      pool.position.push(x, y, z)
      pool.offset.push(u, v)
      pool.color.push(color.r, color.g, color.b)
      pool.seed.push(seed)
    }
    for (let ring = 0; ring < POOL_RINGS; ring++) {
      for (let spoke = 0; spoke < POOL_SPOKES; spoke++) {
        const a = at(ring, spoke)
        const b = at(ring + 1, spoke)
        const c = at(ring + 1, spoke + 1)
        const d = at(ring, spoke + 1)
        // Counter-clockwise seen from above, so the faces look up
        ;[a, c, b].forEach(put)
        if (ring > 0) [a, d, c].forEach(put)
      }
    }
    // Spores rising out of it
    for (let s = 0; s < SPORES_PER_PATCH; s++) {
      const luck = lucky(p + 7, s + 31)
      const angle = luck * Math.PI * 2 + s
      const distance = 0.2 + lucky(p, s) * 0.95
      const x = patch.x + Math.cos(angle) * distance
      const z = patch.z + Math.sin(angle) * distance
      shine(new THREE.Vector3(x, heightAt(x, z) + 0.1 + lucky(s, p) * 0.3, z), 0.07 + lucky(s, p + 3) * 0.06, luck, SPORE, pair[s % 2].glow)
    }
  })
  return { parts, glow, pool }
}

/**
 * Moves the glow on for a frame: the caps, gills and stems shining up as night falls (and breathing),
 * the points sized for the screen. Outside the component, so what React holds isn't changed in its body.
 */
function shineFrame(look, { gl, camera }, size) {
  const night = SKY_UNIFORMS.uNight.value
  const time = SKY_UNIFORMS.uTime.value
  look.caps.forEach((cap, k) => {
    cap.emissiveIntensity = (0.14 + 0.62 * night) * (0.88 + 0.12 * Math.sin(time * 1.3 + k * 1.7))
  })
  look.stem.emissiveIntensity = 0.04 + 0.18 * night
  // Unlit, the gills and spots read as shaded by day and light up at night
  look.gills.color.setScalar(0.5 + 0.5 * night)
  look.spots.color.setScalar(0.85 + 0.15 * night)
  look.points.uniforms.uScale.value = gl.getDrawingBufferSize(size).y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov ?? 50) / 2))
}

/** The meadows' magic mushroom patches: `patches` from terrain's islandProps ({ x, z, turn }). */
export default function MagicMushrooms({ patches }) {
  const shapes = useMemo(() => mushroomShapes(), [])
  const { parts, glow, pool } = useMemo(() => layout(patches), [patches])
  const look = useMemo(() => {
    const ramp = gradientMap()
    return {
      stem: new THREE.MeshToonMaterial({ color: STEM, emissive: STEM, emissiveIntensity: 0.04, gradientMap: ramp }),
      caps: KINDS.map((kind) => new THREE.MeshToonMaterial({ color: kind.cap, emissive: kind.glow, emissiveIntensity: 0.14, gradientMap: ramp })),
      gills: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      spots: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      pool: new THREE.ShaderMaterial({
        uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: SKY_UNIFORMS.uTime, uNight: SKY_UNIFORMS.uNight },
        vertexShader: POOL_VERTEX,
        fragmentShader: POOL_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        fog: true,
      }),
      points: new THREE.ShaderMaterial({
        uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: SKY_UNIFORMS.uTime, uNight: SKY_UNIFORMS.uNight, uScale: { value: 800 } },
        vertexShader: GLOW_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: true,
      }),
    }
  }, [])
  const points = useMemo(() => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(glow.position, 3))
    geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(glow.size, 1))
    geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(glow.seed, 1))
    geometry.setAttribute('aKind', new THREE.Float32BufferAttribute(glow.kind, 1))
    geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(glow.color, 3))
    return geometry
  }, [glow])
  useEffect(() => () => points.dispose(), [points])
  const pools = useMemo(() => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pool.position, 3))
    geometry.setAttribute('aOffset', new THREE.Float32BufferAttribute(pool.offset, 2))
    geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(pool.color, 3))
    geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(pool.seed, 1))
    geometry.computeBoundingSphere()
    return geometry
  }, [pool])
  useEffect(() => () => pools.dispose(), [pools])
  useEffect(
    () => () => {
      for (const geometry of Object.values(shapes)) geometry.dispose()
      look.stem.dispose()
      look.caps.forEach((cap) => cap.dispose())
      look.gills.dispose()
      look.spots.dispose()
      look.pool.dispose()
      look.points.dispose()
    },
    [shapes, look],
  )
  const size = useMemo(() => new THREE.Vector2(), [])
  useFrame((state) => shineFrame(look, state, size))

  return (
    <>
      <Batch geometry={shapes.stem} material={look.stem} matrices={parts.stems} ink={STEM} />
      <Batch geometry={shapes.skirt} material={look.stem} matrices={parts.skirts} cast={false} />
      {KINDS.map((kind, k) => (
        <Batch key={kind.cap} geometry={shapes.cap} material={look.caps[k]} matrices={parts.caps[k]} ink={kind.cap} />
      ))}
      <Batch geometry={shapes.gills} material={look.gills} matrices={parts.gills} colors={parts.gillColors} cast={false} />
      <Batch geometry={shapes.spot} material={look.spots} matrices={parts.spots} colors={parts.spotColors} cast={false} />
      <mesh geometry={pools} material={look.pool} renderOrder={4} />
      <points geometry={points} material={look.points} frustumCulled={false} renderOrder={5} />
    </>
  )
}
