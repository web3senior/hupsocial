'use client'

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { bridgeLanterns, Instances } from './Scenery'
import { SKY_UNIFORMS } from './daylight'
import { beachFurniture, beachGarden, cabana, cabanaLights, hangout, pinwheel, sundial } from './beachModels'
import { rollBall } from './beachBall'
import { miniIslands, THEMES } from './miniIslands'
import { heightAt, PIECE_SOLIDS } from './terrain'
import { toon } from './toon'
import { visitorDistance, visitorPosition } from './visitor'

const up = new THREE.Vector3(0, 1, 0)
const placement = ({ x, y, z, turn, size = 1 }) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromAxisAngle(up, turn),
  new THREE.Vector3(size, size, size),
)

function Gardens({ kind }) {
  const shape = useMemo(() => beachGarden(kind), [kind])
  const matrices = useMemo(() => miniIslands().flatMap(({ spots, reefs }) => {
    if (kind === 'reef') return reefs.map(placement)
    const plants = kind === 'shell' ? spots.slice(6) : spots.slice(0, 6)
    return plants.map(placement)
  }), [kind])
  const range = kind === 'shell' ? 50 : kind === 'reef' ? 76 : 94
  return <Instances geometry={shape} matrices={matrices} color="#ffffff" line={false} cast={kind === 'garden'} range={range} />
}

function Hangouts({ theme, available }) {
  const geometry = useMemo(() => hangout(theme), [theme])
  const shelter = useMemo(() => cabana(theme), [theme])
  const matrices = useMemo(() => available.filter(p => p.theme === theme).map(p => placement(p.scene)), [theme, available])
  const parasols = useMemo(() => available.filter(p => p.theme === theme).map(p => placement(p.cabana)), [theme, available])
  return (
    <>
      <Instances geometry={geometry} matrices={matrices} color="#ffffff" line={false} />
      <Instances geometry={shelter} matrices={parasols} color="#ffffff" line={false} />
    </>
  )
}

// A single batch of soft, camera-facing glows. No extra light sources in
// the terrain shader, even with every bridge and umbrella in view.
function Lanterns({ available }) {
  const lamps = useRef(null)
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uNight: SKY_UNIFORMS.uNight },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 offset;
      varying vec3 tint;
      void main() {
        vec4 centre = modelViewMatrix * instanceMatrix[3];
        centre.xy += position.xy * instanceMatrix[0][0];
        centre.z += 0.14;
        gl_Position = projectionMatrix * centre;
        offset = position.xy * 2.0;
        tint = instanceColor;
      }
    `,
    fragmentShader: `
      uniform float uNight;
      varying vec2 offset;
      varying vec3 tint;
      void main() {
        float r = length(offset);
        float core = 1.0 - smoothstep(0.06, 0.18, r);
        float glow = pow(max(1.0 - r, 0.0), 2.5);
        gl_FragColor = vec4(mix(tint, vec3(1.0), core * 0.65), uNight * (0.65 * core + 0.68 * glow));
        #include <colorspace_fragment>
      }
    `,
  }), [])
  useEffect(() => () => material.dispose(), [material])
  useLayoutEffect(() => {
    const mesh = lamps.current
    const point = new THREE.Vector3()
    const matrix = new THREE.Matrix4()
    const paint = new THREE.Color()
    let i = 0
    const add = (size, color) => {
      mesh.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(point))
      mesh.setColorAt(i++, paint.set(color))
    }
    for (const { worldX, y, worldZ } of bridgeLanterns) {
      point.set(worldX, y + 0.29, worldZ)
      add(1.95, '#ffaa43')
    }
    for (const island of available) {
      const base = placement(island.cabana)
      for (const light of cabanaLights) {
        point.set(light.x, light.y, light.z).applyMatrix4(base)
        add(1.26, light.color)
      }
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
  }, [available])
  useFrame(() => { lamps.current.visible = SKY_UNIFORMS.uNight.value > 0.01 })
  const count = bridgeLanterns.length + cabanaLights.length * available.length
  return (
    <instancedMesh ref={lamps} args={[null, material, count]} frustumCulled={false} renderOrder={1} raycast={() => null}>
      <planeGeometry />
    </instancedMesh>
  )
}

function BeachBalls({ available }) {
  const balls = useRef(null)
  const geometry = useMemo(() => beachFurniture('ball').translate(0, -0.42, 0), [])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(({ scene, clock }, delta) => {
    const mesh = balls.current
    if (!mesh) return
    const visitor = visitorPosition(scene, clock.elapsedTime)
    if (mesh.userData.islands !== available) {
      mesh.userData.islands = available
      mesh.userData.balls = available.map(({ ball, cabana }) => ({
        ...ball, home: ball, cabana, y: 0, vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, ready: true,
      }))
    }
    let update = false
    mesh.userData.balls.forEach((ball, i) => {
      const active = !motion.matches && rollBall(ball, visitor, delta)
      if (!active && ball.placed) return
      dummy.position.set(ball.x, heightAt(ball.x, ball.z) + 0.43 + ball.y, ball.z)
      dummy.rotation.set(ball.rx, ball.cabana.turn, ball.rz, 'XZY')
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      ball.placed = true
      update = true
    })
    if (update) mesh.instanceMatrix.needsUpdate = true
  })
  if (!available.length) return null
  return <instancedMesh ref={balls} args={[geometry, toon('#ffffff', { vertexColors: true }), available.length]} castShadow frustumCulled={false} />
}

function Windmills({ available }) {
  const wheels = useRef(null)
  const geometry = useMemo(() => pinwheel(), [])
  const rotors = useMemo(() => {
    const list = []
    const add = (origin, x, y, z, size) => {
      const base = placement(origin).multiply(new THREE.Matrix4().makeTranslation(x, y, z)).scale(new THREE.Vector3(size, size, size))
      const position = new THREE.Vector3().setFromMatrixPosition(base)
      list.push({ base, position, angle: origin.turn, speed: 0.61 + size * 0.55 })
    }
    for (const island of miniIslands()) add(island.board, -1.25, 3.36, 0.11, 0.48)
    for (const island of available) {
      if (island.theme.scene === 'windmill') add(island.scene, 0, 2.64, 1.56, 1.66)
    }
    return list
  }, [available])
  const spin = useMemo(() => new THREE.Matrix4(), [])
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(({ scene, clock }, delta) => {
    const mesh = wheels.current
    if (!mesh || (motion.matches && mesh.userData.placed === rotors)) return
    const visitor = visitorPosition(scene, clock.elapsedTime)
    rotors.forEach((rotor, i) => {
      const distance = visitorDistance(visitor, rotor.position.x, rotor.position.z)
      const gust = 1 - THREE.MathUtils.smoothstep(distance, 1.8, 7)
      if (!motion.matches) rotor.angle += Math.min(delta, 0.08) * (rotor.speed + gust * 5.2)
      mesh.setMatrixAt(i, spin.makeRotationZ(-rotor.angle).premultiply(rotor.base))
    })
    mesh.userData.placed = rotors
    mesh.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={wheels} args={[geometry, toon('#ffffff', { vertexColors: true }), rotors.length]} frustumCulled={false} />
}

export default function IslandBeaches({ sold, editing }) {
  const available = useMemo(() => miniIslands().filter(p => !sold.has(p.id) && p.id !== editing), [sold, editing])
  const paving = useMemo(() => sundial(), [])
  const centres = useMemo(() => available.map(p => placement(p.lawn)), [available])
  useEffect(() => {
    // Use the same removable obstacles as the seasonal scenery. A new
    // owner can start building as soon as their plot arrives from the server.
    const solids = available.flatMap(({ scene, theme, cabana }) => [
      { x: scene.x, z: scene.z, r: theme.scene === 'windmill' ? 1.21 : 1.7 },
      { x: cabana.x, z: cabana.z, r: 0.25 },
    ])
    PIECE_SOLIDS.push(...solids)
    return () => {
      for (const solid of solids) {
        const index = PIECE_SOLIDS.indexOf(solid)
        if (index >= 0) PIECE_SOLIDS.splice(index, 1)
      }
    }
  }, [available])
  return (
    <>
      <Gardens kind="garden" />
      <Gardens kind="shell" />
      <Gardens kind="reef" />
      <Instances geometry={paving} matrices={centres} color="#ffffff" line={false} cast={false} />
      {THEMES.map(theme => <Hangouts key={theme.scene} theme={theme} available={available} />)}
      <BeachBalls available={available} />
      <Lanterns available={available} />
      <Windmills available={available} />
    </>
  )
}
