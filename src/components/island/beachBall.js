import { visitorDistance } from './visitor'

/** Kick once per approach. A gentle restoring force keeps the shared beach
 * toys close to their own sunbeds. Placed objects never use this simulation. */
export function rollBall(ball, visitor, delta) {
  const d = visitorDistance(visitor, ball.x, ball.z)
  if (!ball.ready && d > 1.15 && visitorDistance(visitor, ball.touchX, ball.touchZ) > 0.85) ball.ready = true
  if (ball.ready && d < 0.91 && ball.y < 0.55) {
    const { turn } = ball.cabana
    let x = d > 0.001 ? (ball.x - visitor.x) / d : Math.sin(turn)
    let z = d > 0.001 ? (ball.z - visitor.z) / d : Math.cos(turn)
    // Deflect kicks towards the furniture along the front of the chairs.
    if (x * Math.sin(turn) + z * Math.cos(turn) < -0.23) {
      const side = x * Math.cos(turn) - z * Math.sin(turn) < 0 ? -1 : 1
      x = side * Math.cos(turn)
      z = -side * Math.sin(turn)
    }
    ball.vx = 5.3 * x
    ball.vz = 5.3 * z
    ball.vy = 4.65
    ball.touchX = visitor.x
    ball.touchZ = visitor.z
    ball.ready = false
  }
  if (!ball.vx && !ball.vz && !ball.vy && !ball.y) return false

  // Bound the integration step on a slow frame or when returning to the tab.
  let remaining = Math.min(delta, 0.1)
  while (remaining > 0) {
    const dt = Math.min(remaining, 1 / 60)
    remaining -= dt
    ball.vy -= 9.81 * dt
    ball.y += ball.vy * dt
    if (ball.y <= 0) {
      ball.y = 0
      ball.vy = ball.vy < -1 ? -ball.vy * 0.48 : 0
    }
    const drag = ball.y > 0 ? 1.35 : 3.2
    ball.vx += ((ball.home.x - ball.x) * 2.5 - drag * ball.vx) * dt
    ball.vz += ((ball.home.z - ball.z) * 2.5 - drag * ball.vz) * dt
    ball.x += ball.vx * dt
    ball.z += ball.vz * dt
    ball.rx += ball.vz * dt / 0.43
    ball.rz -= ball.vx * dt / 0.43
  }
  if (!ball.y && !ball.vy && Math.hypot(ball.vx, ball.vz, ball.x - ball.home.x, ball.z - ball.home.z) < 0.013) {
    ball.x = ball.home.x
    ball.z = ball.home.z
    ball.vx = 0
    ball.vz = 0
  }
  return true
}
