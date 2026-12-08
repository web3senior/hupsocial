'use client'

/**
 * @file components/island/Weather.jsx
 * @description What falls from the sky in a season or holiday (config/islandThemes.js's WEATHER):
 * snow, rain, autumn leaves or blossom petals, as one cloud of points around the camera. Every
 * flake's fall, sway and spin is worked out on the GPU from the clock, and each wraps inside a box
 * that follows the camera, so the sky keeps falling wherever you walk without any per-frame work
 * on the CPU. `amount` (0 to 1) is how much of the cloud is drawn.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

const MAX_FLAKES = 3200
// The box the cloud wraps in around the camera, in metres
const BOX = new THREE.Vector3(84, 40, 84)

/** How each kind falls and looks: speed (m/s), sway (m), size (m), colours, shape and opacity. */
const KINDS = {
  snow: { fall: 1.5, sway: 0.7, size: 0.2, colors: ['#ffffff', '#e6efff'], shape: 0, opacity: 0.95 },
  rain: { fall: 17, sway: 0.04, size: 0.42, colors: ['#c4d3e6', '#dfe8f3'], shape: 1, opacity: 0.5 },
  leaves: { fall: 1.2, sway: 1.4, size: 0.34, colors: ['#e07a2e', '#c9452f', '#e8b33c'], shape: 2, opacity: 1 },
  petals: { fall: 0.85, sway: 1.1, size: 0.24, colors: ['#ffc0d6', '#ffe4ee', '#ffffff'], shape: 2, opacity: 0.95 },
}

const VERTEX = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform vec3 uCenter;
  uniform vec3 uBox;
  uniform float uFall;
  uniform float uSway;
  uniform float uSize;
  uniform float uScale;
  varying float vSeed;
  varying float vSpin;
  #include <fog_pars_vertex>
  void main() {
    vec3 p = aSeed.xyz * uBox;
    float speed = 0.75 + 0.5 * aSeed.w;
    p.y -= uTime * uFall * speed;
    p.x += sin(uTime * (0.5 + aSeed.w) + aSeed.w * 23.0) * uSway;
    p.z += cos(uTime * (0.4 + aSeed.w * 0.8) + aSeed.w * 13.0) * uSway;
    // Wrapped into the box round the camera: still in the world, so nothing slides as you move
    vec3 low = uCenter - uBox * 0.5;
    vec3 world = mod(p - low, uBox) + low;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = clamp(uSize * uScale / -mvPosition.z, 0.0, 28.0);
    vSeed = aSeed.w;
    vSpin = uTime * (0.6 + aSeed.w * 1.6) + aSeed.w * 40.0;
    #include <fog_vertex>
  }
`

const FRAGMENT = /* glsl */ `
  uniform vec3 uColors[3];
  uniform float uOpacity;
  uniform int uShape;
  varying float vSeed;
  varying float vSpin;
  #include <fog_pars_fragment>
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float alpha;
    if (uShape == 0) {
      // Snow: a soft round flake
      alpha = 1.0 - smoothstep(0.22, 0.5, length(c));
    } else if (uShape == 1) {
      // Rain: a thin streak down the point
      alpha = (1.0 - smoothstep(0.02, 0.07, abs(c.x))) * (1.0 - smoothstep(0.3, 0.5, abs(c.y)));
    } else {
      // A leaf or petal: an almond turning as it falls, wider or narrower as it tips
      float s = sin(vSpin);
      float k = cos(vSpin);
      vec2 r = vec2(k * c.x - s * c.y, s * c.x + k * c.y);
      r.x /= 0.35 + 0.25 * abs(sin(vSpin * 0.7));
      alpha = 1.0 - smoothstep(0.38, 0.46, length(r));
    }
    if (alpha < 0.02) discard;
    vec3 color = vSeed < 0.34 ? uColors[0] : vSeed < 0.67 ? uColors[1] : uColors[2];
    gl_FragColor = vec4(color, alpha * uOpacity);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

let seeds = null
/** Each flake's place in the box and its own pace, drawn once and shared by every cloud. */
function flakeSeeds() {
  if (!seeds) {
    seeds = new Float32Array(MAX_FLAKES * 4)
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
  }
  return seeds
}

/** A cloud's points: positions come from the seeds in the shader, so `position` only gives three.js a count. */
function cloudGeometry() {
  const built = new THREE.BufferGeometry()
  built.setAttribute('aSeed', new THREE.BufferAttribute(flakeSeeds(), 4))
  built.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_FLAKES * 3), 3))
  return built
}

function cloudMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uBox: { value: BOX.clone() },
        uFall: { value: 1 },
        uSway: { value: 1 },
        uSize: { value: 0.2 },
        uScale: { value: 600 },
        uColors: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
        uOpacity: { value: 1 },
        uShape: { value: 0 },
      },
    ]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: true,
  })
}

/** @param {{ kind: 'snow'|'rain'|'leaves'|'petals', amount: number }} props */
export default function Weather({ kind, amount }) {
  const look = KINDS[kind] ?? KINDS.snow
  const camera = useThree((state) => state.camera)
  const cloud = useRef(null)
  const geometry = useMemo(() => cloudGeometry(), [])
  const material = useMemo(() => cloudMaterial(), [])
  const flakes = Math.round(MAX_FLAKES * Math.min(1, Math.max(0, amount)))

  // The kind's fall, sway, size, colours and shape, and how many flakes are drawn
  useEffect(() => {
    const points = cloud.current
    if (!points) return
    const { uniforms } = points.material
    uniforms.uFall.value = look.fall
    uniforms.uSway.value = look.sway
    uniforms.uSize.value = look.size
    uniforms.uOpacity.value = look.opacity
    uniforms.uShape.value = look.shape
    uniforms.uColors.value.forEach((color, i) => color.set(look.colors[Math.min(i, look.colors.length - 1)]))
    points.geometry.setDrawRange(0, flakes)
  }, [look, flakes])

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  useFrame(({ size, gl }, delta) => {
    const points = cloud.current
    if (!points) return
    const { uniforms } = points.material
    uniforms.uTime.value += Math.min(delta, 0.1)
    uniforms.uCenter.value.copy(camera.position)
    // Pixels a metre covers one metre away: half the drawing buffer's height over tan(fov / 2)
    uniforms.uScale.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad((camera.fov ?? 60) / 2)))
  })

  return <points ref={cloud} geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}
