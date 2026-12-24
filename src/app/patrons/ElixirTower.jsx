import clsx from 'clsx'
import { corner, facePart, ring, SQUASH, toPoints } from './elixirShapes'
import styles from './ElixirMachine.module.scss'

export const INK = '#2a1e19'

const SQUARE = { sides: 4, turn: 45 }
const CAP = { ...SQUARE, top: -80, bottom: -72.5, rim: 29.2, foot: 29.2 }
const LANTERN = { ...SQUARE, top: -73, bottom: -24.5, rim: 23.6, foot: 30.4 }
const BASE = { ...SQUARE, top: -26.3, bottom: 0, rim: 32.7, foot: 38.8 }
const GLASS = [[0.16, 0.78], [0.12, 0.91]]
const GLASS_RIGHT = [[0.22, 0.84], [0.12, 0.91]]

// Where the elixir's surface sits in a full tower, and how far it drops to leave one empty.
const FULL = -60
const DROP = 35

const BUBBLES = [[-18, 6, 1.7], [-9, 19, 1.1], [10, 11, 1.6], [18, 27, 1.1]]

const FACETS = {
  left: 'M0-41L-13.8-20.6-7.5-15Z',
  front: 'M0-41L-7.5-15H7.5Z',
  right: 'M0-41L7.5-15 13.8-20.6Z',
  leftBase: 'M-13.8-20.6L-7.5-15-3 1Z',
  frontBase: 'M-7.5-15H7.5L3 1H-3Z',
  rightBase: 'M7.5-15L13.8-20.6 3 1Z',
}
const STONE_GEM = { left: '#574b43', front: '#6d5d52', right: '#94805f', leftBase: '#3b312d', frontBase: '#443a35', rightBase: '#655548' }
const LIT_GEM = { left: '#f0b04c', front: '#fbd06a', right: '#fff0b4', leftBase: '#e0912f', frontBase: '#f2ab3f', rightBase: '#fbcb62' }

/** The plinth: a square slab, corner to the viewer, with its corners cut off. */
function slab(y, radius, cut) {
  const reach = radius - cut
  return [[reach, cut], [cut, reach], [-cut, reach], [-reach, cut], [-reach, -cut], [-cut, -reach], [cut, -reach], [reach, -cut]]
    .map(([x, z]) => [x, y + z * SQUASH])
}

function Gem({ tones, ink }) {
  return Object.entries(FACETS).map(([name, d]) => (
    <path key={name} d={d} fill={tones[name]} stroke={ink ?? tones[name]} strokeOpacity={ink ? 0.5 : 1} strokeWidth="0.6" />
  ))
}

/** A buttress standing against the front left side of the base. */
function Foot({ tones: [slope, front, side, top] }) {
  return (
    <g stroke={INK} strokeWidth="1.1" strokeLinejoin="round">
      <path d="M-18-2L-13-4-13 21-24 29.3V17.7Z" fill={side} />
      <path d="M-36.4 10.3L-24 17.7V29.3L-37 21.5Z" fill={front} />
      <path d="M-27-8L-18-2-24 17.7-36.4 10.3Z" fill={slope} />
      <path d="M-27-8L-22.4-9.4-13-4-18-2Z" fill={top} />
      <path d="M-26.6-7L-18.2-1.4-24 17.2" fill="none" stroke="#e8cfa6" strokeOpacity="0.35" strokeWidth="0.8" />
    </g>
  )
}

/** The stone parts of a tower, drawn for the left side of the basin: warm where they face it. */
export function TowerDefs() {
  const [top, bottom] = [slab(0, 50, 5.4), slab(8.4, 50, 5.4)]
  const slabSide = (from) => toPoints([top[from], top[from + 1], bottom[from + 1], bottom[from]])
  const front = (solid, y, radius) => toPoints([1, 0, -1].map((k) => corner(solid, y, radius, k)))
  return (
    <>
      <clipPath id="elixir-tower-glass">
        <polygon points={facePart(LANTERN, 0, ...GLASS)} />
        <polygon points={facePart(LANTERN, -1, ...GLASS_RIGHT)} />
      </clipPath>
      <g id="elixir-tower" stroke={INK} strokeWidth="1.3" strokeLinejoin="round">
        <ellipse cx="-2" cy="12" rx="66" ry="31" fill="url(#elixir-shadow)" stroke="none" />
        <polygon points={slabSide(0)} fill="#54412f" />
        <polygon points={slabSide(1)} fill="#4a3c36" />
        <polygon points={slabSide(2)} fill="#382d2a" />
        <polygon points={toPoints(top)} fill="url(#elixir-slab)" />
        <polygon points={facePart(BASE, 0)} fill="url(#elixir-cool)" />
        <polygon points={facePart(BASE, -1)} fill="url(#elixir-warm)" />
        <polygon points={ring(BASE, BASE.top, BASE.rim)} fill="#7d6652" />
        <polygon points={facePart(LANTERN, 0)} fill="#584739" />
        <polygon points={facePart(LANTERN, -1)} fill="#86684a" />
        <g fill="none" stroke="#f0d3a0" strokeWidth="0.9">
          <polyline points={front(BASE, BASE.top + 0.8, BASE.rim)} strokeOpacity="0.45" />
          <path d={`M0 ${BASE.top + BASE.rim * SQUASH + 2}V${BASE.foot * SQUASH - 2}`} strokeOpacity="0.4" />
          <polyline points={toPoints(top.slice(0, 4).map(([x, y]) => [x, y + 0.9]))} strokeOpacity="0.28" />
        </g>
      </g>
      <g id="elixir-tower-cap" stroke={INK} strokeWidth="1.3" strokeLinejoin="round">
        <polygon points={facePart(CAP, 0)} fill="#4f3f38" />
        <polygon points={facePart(CAP, -1)} fill="#82644a" />
        <polygon points={ring(CAP, CAP.top, CAP.rim)} fill="url(#elixir-cap)" />
        <polyline points={front(CAP, CAP.top + 0.9, CAP.rim)} fill="none" stroke="#fbe0b0" strokeOpacity="0.55" strokeWidth="0.9" />
        <polygon points={ring(CAP, CAP.top, 19.3)} fill="#43362f" strokeWidth="1" />
        <polygon points={ring(CAP, CAP.top + 2.4, 16.4)} fill="#5a4a3f" stroke="none" />
      </g>
      <g id="elixir-foot"><Foot tones={['#574c47', '#3d3231', '#4a3d37', '#6d5f55']} /></g>
      <g id="elixir-foot-warm"><Foot tones={['#806650', '#4e4036', '#3f332e', '#94785a']} /></g>
    </>
  )
}

/** A stone nut where a pipe meets a wall; the pipe leaves along `angle`. */
export function Collar({ x, y, angle, tones = ['#5d4c41', '#8d7259'] }) {
  const nut = (offset, scale = 1) => toPoints(Array.from({ length: 8 }, (_, k) => {
    const turn = ((k + 0.5) * Math.PI) / 4
    return [offset + Math.cos(turn) * 6.6 * scale, Math.sin(turn) * 13 * scale]
  }))
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`} stroke={INK} strokeWidth="1.2" strokeLinejoin="round">
      <polygon points={nut(-7.5)} fill={tones[0]} />
      <path d="M-7.5-12H0V12H-7.5Z" fill={tones[0]} stroke="none" />
      <path d="M-5-12H2.5M-5 12H2.5M-7.5-5H0" fill="none" />
      <polygon points={nut(0)} fill={tones[1]} />
      <polygon points={nut(0.4, 0.72)} fill="#1d1410" />
    </g>
  )
}

// How far a set of bubbles rises before the copy below it has taken its place.
const RISE = 44

/** Bubbles rising without a seam, hidden once they reach the surface at the top of their box. */
export function Bubbles({ x, width, ahead, spots }) {
  return (
    <svg x={x} y="3" width={width} height={RISE} viewBox={`${x} 0 ${width} ${RISE}`}>
      <g className={styles.elixir__bubbles} style={{ '--rise': `${-RISE}px`, '--ahead': ahead }}>
        {[0, RISE].map((below) => spots.map(([cx, cy, r]) => (
          <circle key={`${cx} ${below}`} className={clsx(r > 2 && styles.elixir__ring)} cx={cx} cy={cy + below} r={r} />
        )))}
      </g>
    </svg>
  )
}

/** Glass tubing: elixir runs through it toward the basin once its tower holds any. */
export function Pipe({ d, clip, live }) {
  return (
    <g className={styles.elixir__pipe}>
      <path d={d} stroke={INK} strokeWidth="18.6" />
      <path d={d} stroke="#a5a79b" strokeWidth="16.4" />
      <path d={d} stroke="#5f5b4f" strokeWidth="13.2" />
      <path d={d} stroke="#86816f" strokeWidth="6" transform="translate(1 -1)" />
      <g className={clsx(styles.elixir__light, live && styles['elixir__light--on'])}>
        <path d={d} stroke="#ffeeb4" strokeWidth="16.4" />
        <path d={d} stroke="#e39a34" strokeWidth="13" />
        <path d={d} stroke="#f7bd4a" strokeWidth="8.5" />
        {/* Three sets of highlights light up in turn, which reads as light running along the pipe. */}
        {live && (
          <g clipPath={`url(#${clip})`} strokeLinecap="round">
            {[0, 1, 2].map((step) => (
              <g key={step} className={styles.elixir__flow} style={{ '--ahead': 3 - step }} strokeDashoffset={step * -13}>
                <path d={d} pathLength="100" stroke="#ffe792" strokeWidth="6" strokeDasharray="10 29" />
                <path d={d} pathLength="100" stroke="#fffbe2" strokeWidth="2.4" strokeDasharray="0.1 38.9" transform="translate(1.5 2)" />
              </g>
            ))}
          </g>
        )}
      </g>
      <g clipPath={`url(#${clip})`}>
        <path d={d} stroke="#fff" strokeOpacity="0.5" strokeWidth="1.7" transform="translate(-1.2 -4)" />
      </g>
    </g>
  )
}

/**
 * One quarter of the goal, drawn for the left side of the basin; the right side mirrors it. Its
 * glass fills with that quarter, and its crystal comes alive once the quarter is complete.
 */
export default function Tower({ x, y, fill, lit, charging, index, joint }) {
  const glow = clsx(styles.elixir__light, lit && styles['elixir__light--on'], charging && styles['elixir__light--charging'])
  const ahead = { '--ahead': index * 2 }
  return (
    <g transform={`translate(${x} ${y})`} style={{ '--fill': fill, '--depth': `${DROP}px` }}>
      <g className={clsx(styles.elixir__light, fill > 0 && styles['elixir__light--on'])}>
        <ellipse cy="6" rx="92" ry="50" fill="url(#elixir-glow)" opacity="0.7" />
      </g>
      <use href="#elixir-tower" />

      <g clipPath="url(#elixir-tower-glass)">
        <rect x="-32" y="-70" width="64" height="70" fill="url(#elixir-glass)" />
        <polygon points={ring(LANTERN, -25, 27)} fill="#4b4843" />
        <path d="M0-64V-39L-28-24M0-39L28-24" fill="none" stroke="#a39c86" strokeOpacity="0.4" strokeWidth="1.6" />
        {fill > 0 && (
          <g className={styles.elixir__liquid}>
            <g transform={`translate(0 ${FULL})`}>
              <g className={styles.elixir__slosh} style={ahead}>
                <path d="M-32-2L0-19.3 32-2Q17 11 0 15.6-17 11-32-2Z" fill="#fde07a" />
                <path d="M-32-2Q-17 11 0 15.6 17 11 32-2V60H-32Z" fill="url(#elixir-tower-liquid)" />
                <path d="M-32-2Q-17 11 0 15.6 17 11 32-2" fill="none" stroke="#fff6cf" strokeWidth="1.5" />
              </g>
              <g transform="translate(0 8)"><Bubbles x={-30} width={60} ahead={index * 4} spots={BUBBLES} /></g>
            </g>
          </g>
        )}
        <path d="M-24-52L-14-66H-9L-25-34ZM9-50L17-66H20L10-40Z" fill="#fff" opacity="0.16" />
      </g>
      <g fill="none" stroke="#dcd7bd" strokeOpacity="0.5" strokeWidth="1.1" strokeLinejoin="round">
        <polygon points={facePart(LANTERN, 0, ...GLASS)} />
        <polygon points={facePart(LANTERN, -1, ...GLASS_RIGHT)} />
      </g>

      <use href="#elixir-tower-cap" />
      <use href="#elixir-foot" />
      {joint ? <Collar {...joint} /> : <use href="#elixir-foot-warm" transform="scale(-1 1)" />}

      <g className={glow}>
        <polygon points={ring(CAP, CAP.top + 2.4, 16.4)} fill="#e8a23c" />
        <circle cy="-98" r="50" fill="url(#elixir-glow)" />
      </g>
      <g transform="translate(0 -78.6)">
        <g className={clsx(lit && styles['elixir__gem--lit'])} style={ahead}>
          <path d="M0-41L-13.8-20.6-3 1H3L13.8-20.6Z" fill="none" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
          <Gem tones={STONE_GEM} ink="#c9b08c" />
          <g className={glow}>
            <Gem tones={LIT_GEM} />
            {lit && <path className={styles.elixir__facet} d={FACETS.front} fill="#fffbe6" />}
            <path d="M0-41L-7.5-15H7.5L0-41M-13.8-20.6L-7.5-15-3 1M13.8-20.6L7.5-15 3 1" fill="none" stroke="#fff6d2" strokeWidth="0.9" strokeLinejoin="round" />
            <path d="M0-41L-13.8-20.6-3 1H3L13.8-20.6Z" fill="none" stroke="#fff0b8" strokeWidth="1.2" strokeLinejoin="round" />
          </g>
        </g>
      </g>
    </g>
  )
}
