import { islanderLook, styleText } from './islanderFigure'

// Adult locals doing laps on either side of the arrival pier. The gender
// codes select the two adult body rigs, just as they do for a player.
export const SWIMMERS = [
  { seed: 'lap-iris', gender: 'girl', x: -10.4, z: 70.5, rx: 2.5, rz: 1.95, phase: 0.5, rate: 0.063, hair: 'bob', outfit: 0, floating: true, nude: true },
  { seed: 'lap-joel', gender: 'boy', x: -6.9, z: 78.5, rx: 5.1, rz: 2.7, phase: 2.4, rate: -0.3, hair: 'buzz', outfit: 4 },
  { seed: 'lap-ada', gender: 'girl', x: -8, z: 86.9, rx: 6.1, rz: 3.35, phase: 1.2, rate: -0.26, hair: 'bun', outfit: 2, nude: true },
  { seed: 'lap-hugo', gender: 'boy', x: -26, z: 73, rx: 3.35, rz: 4.2, phase: 4.1, rate: 0.36, hair: 'tied', outfit: 3, nude: true },
  { seed: 'lap-mara', gender: 'girl', x: -29, z: 83, rx: 3.4, rz: 3.2, phase: 5.2, rate: -0.39, hair: 'ponytail', outfit: 1 },
]

export function swimmerLook(swimmer, adult = false) {
  const { seed, gender, hair, outfit, nude } = swimmer
  const suit = gender === 'girl' ? 'swimsuit' : 'shirtless'
  const top = nude && adult === true ? 'nude' : suit
  const style = styleText({ top, bottom: 'board', hair, outfit })
  return { ...islanderLook(seed, gender, style, adult), shoes: 'bare' }
}

// The tangent gives a continuous heading even at a tight turn.
export function swimPose(out, lane, time) {
  const angle = lane.phase + time * lane.rate
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  out.x = lane.x + lane.rx * cos
  out.z = lane.z + lane.rz * sin
  out.heading = Math.atan2(-lane.rx * sin * lane.rate, lane.rz * cos * lane.rate)
  out.stroke = lane.phase + time * (2.1 + 4.2 * Math.abs(lane.rate))
  return out
}
