import { corner, crest, facePart, plane, ring, SQUASH, toPoints } from './elixirShapes'
import Badge from './ElixirBadge'
import Tower, { Bubbles, Collar, INK, Pipe, TowerDefs } from './ElixirTower'
import styles from './ElixirMachine.module.scss'

// The basin stands on the drawing's axis; heights are its distance down the page.
const BODY = { top: 270.7, bottom: 341.4, rim: 87.7, foot: 111.5 }
const PLINTH = { top: 343.4, bottom: 359.8, rim: 121.4, foot: 121.4 }
const OPENING = 71.7
const RIM_TONES = ['#a98c69', '#a08566', '#947a61', '#9d8567', '#957b62', '#917861', '#87725f', '#987e62']
const BODY_TONES = { 2: '#4b3b31', 1: '#67513f', 0: '#5d493c', [-1]: '#4f3f36', [-2]: '#3b2f2a' }
const PLINTH_TONES = { 1: '#54402f', 0: '#50433a', [-1]: '#3e3330' }

const WINDOW = [[0.1, 0.9], [0.13, 0.66]]
const FRAME = [[0.066, 0.934], [0.1, 0.7]]
const WAVELENGTH = 56

// The elixir's line in the windows when the basin is full, how far its surface then lies under
// the rim, and how far both drop to leave it empty.
const FULL_LINE = 14
const FULL_SURFACE = 14
const DROP = 32

// How full the basin rests when no goal is set, and the least it shows so it never looks broken.
const IDLE_LEVEL = 0.62
const MIN_LEVEL = 0.06

// Each tower holds a quarter of the goal, clockwise from the front left. The right half of the
// scene is the left half mirrored.
const FRONT = { x: -151.2, y: 434, clip: 'elixir-front-pipe', pipe: 'M-132 422L-111 411.5Q-99 405.5-94 393-87 376.5-73 375.5' }
const BACK = { x: -148.7, y: 272.5, clip: 'elixir-back-pipe', pipe: 'M-128 275.5L-78 302', joint: { x: 20.5, y: 3, angle: 28 } }
const TOWERS = [FRONT, BACK, { ...BACK, mirrored: true }, { ...FRONT, mirrored: true }]

// Each inner list moves as one: a few moving sets cost far less than many moving sparks.
const MOTES = [
  [[-34, 2, 1.5], [6, -9, 1.2], [44, 6, 1]],
  [[-14, 4, 1.1], [28, -6, 1.6], [-46, -4, 0.9]],
  [[-25, -8, 1], [14, 5, 1.4], [37, -3, 1.1]],
]
const BUBBLES = [[-20, 8, 3], [-7, 22, 1], [7, 3, 1.3], [19, 29, 2.3], [-13, 37, 1.2]]
const SPLASH = [[-50, -44], [-25, -70], [3, -84], [28, -66], [52, -40]]
const DOMES = [[-24, 3, 1], [25, -3, 1], [4, 14, 0.5]]

const clamp = (value) => Math.min(Math.max(value, 0), 1)

/** Glass over the elixir: its line slides past, with the lit surface showing behind it. */
function Window({ k }) {
  const line = crest(38, WAVELENGTH, 5)
  const start = -38 - WAVELENGTH
  return (
    <>
      <polygon points={facePart(BODY, k, ...FRAME)} fill="url(#elixir-reveal)" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
      <g clipPath={`url(#elixir-window-${k + 1})`} stroke="none">
        <g transform={plane(BODY, k)}>
          <rect x="-40" width="80" height="60" fill="url(#elixir-void)" />
          <rect className={styles.elixir__glow} x="-40" width="80" height="60" fill="#e2992f" fillOpacity="0.5" />
          <g className={styles.elixir__liquid}>
            <g transform={`translate(0 ${FULL_LINE})`}>
              <path className={styles.elixir__surface} d={`${line}V50H${start}Z`} fill="#fddc73" />
              <g className={styles.elixir__wave} style={{ '--ahead': (k + 1) * 2 }}>
                <path d={`${line}V60H${start}Z`} fill="url(#elixir-liquid)" />
                <path d={line} fill="none" stroke="#fff6cc" strokeWidth="1.8" />
              </g>
              <Bubbles x={-40} width={80} ahead={(k + 1) * 5} spots={BUBBLES} />
            </g>
          </g>
          <path d="M-32 36L-6 6H4L-32 48Z" fill="#fff" opacity="0.13" />
        </g>
      </g>
      <polygon points={facePart(BODY, k, ...WINDOW)} fill="none" stroke="#ffe9a6" strokeOpacity="0.55" strokeWidth="1" strokeLinejoin="round" />
    </>
  )
}

/** The open top: inner walls, then the elixir with its bubbles, rising and falling between them. */
function Surface() {
  const walls = { top: BODY.top, bottom: BODY.top + 62, rim: OPENING, foot: OPENING - 3 }
  return (
    <g clipPath="url(#elixir-opening)">
      {[2, 6, 3, 5, 4].map((k) => (
        <polygon key={k} points={facePart(walls, k)} fill={k === 4 ? '#5e4a3b' : k > 4 ? '#4c3b31' : '#554336'} stroke={INK} strokeOpacity="0.6" strokeWidth="0.9" />
      ))}
      <g transform={`translate(0 ${BODY.top + FULL_SURFACE})`}>
        <g className={styles.elixir__liquid}>
          <ellipse cy="-24" rx="104" ry="58" fill="url(#elixir-wall-glow)" />
          <g className={styles.elixir__slosh}>
            <path d="M-72-15C-60-21-52-23-45-29-37-37-27-39.5-18-38.5-6-37 8-37 20-38.5 32-39.5 38-34 46-29 53-24 61-21 72-14V20L30 42H-30L-72 20Z" fill="url(#elixir-surface)" />
            <path d="M-72-15C-60-21-52-23-45-29-37-37-27-39.5-18-38.5-6-37 8-37 20-38.5 32-39.5 38-34 46-29 53-24 61-21 72-14" fill="none" stroke="#fff5c4" strokeWidth="1.8" />
          </g>
          <g transform={`scale(1 ${SQUASH})`} fill="none" strokeLinecap="round">
            <g className={styles.elixir__swirl} stroke="#fff6cf">
              <path d="M-52-16A55 55 0 0 1-22-50" strokeWidth="3.6" strokeOpacity="0.75" />
              <path d="M10-53A54 54 0 0 1 44-31" strokeWidth="2.8" strokeOpacity="0.55" />
              <path d="M53 14A55 55 0 0 1 24 49" strokeWidth="3.8" strokeOpacity="0.8" />
              <path d="M-8 53A54 54 0 0 1-38 38" strokeWidth="2.8" strokeOpacity="0.55" />
              <path d="M-30 10A32 32 0 0 1-12-29M30-6A32 32 0 0 1 10 30" strokeWidth="2.4" strokeOpacity="0.5" />
              <path d="M-62 6A62 62 0 0 0-46 41M62-8A62 62 0 0 0 49-38" stroke="#dc8f27" strokeWidth="3" strokeOpacity="0.5" />
            </g>
            <circle className={styles.elixir__ripple} r="68" />
            <circle className={styles.elixir__shock} r="68" />
          </g>
          {DOMES.map(([x, y, size], i) => (
            <g key={x} transform={`translate(${x} ${y}) scale(${size})`}>
              <g className={styles.elixir__dome} style={{ '--ahead': i * 4 }}>
                <path d="M-8.5 1.5C-8.5-10 8.5-10 8.5 1.5 8 6-8 6-8.5 1.5Z" fill="#ffe58a" fillOpacity="0.85" stroke="#fff6cc" strokeWidth="1.1" />
                <path d="M-5.5-2.5C-4-5.5-1-6.5 1.5-6" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
                <path d="M-6.5 2.5C-3 5 4 5 6.5 2" fill="none" stroke="#dd8d25" strokeOpacity="0.7" strokeWidth="1" strokeLinecap="round" />
              </g>
            </g>
          ))}
        </g>
      </g>
    </g>
  )
}

function Basin() {
  const sides = [2, -2, 1, -1, 0]
  const seam = (y, radius) => toPoints([2, 1, 0, -1].map((k) => corner({}, y, radius, k)))
  return (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      <ellipse cy="372" rx="162" ry="74" fill="url(#elixir-shadow)" stroke="none" />

      {[1, -1, 0].map((k) => <polygon key={k} points={facePart(PLINTH, k)} fill={PLINTH_TONES[k]} />)}
      <polygon points={ring(PLINTH, PLINTH.top, PLINTH.rim)} fill="url(#elixir-plinth)" />
      <polyline points={seam(PLINTH.top + 1, PLINTH.rim)} fill="none" stroke="#e2c08e" strokeOpacity="0.4" strokeWidth="1" />
      <g stroke="none">
        <path d="M-6 404.8L8 404.8 4 408.8-2 407.6ZM28 404.8L44 404.8 39 409.6 33 407.4ZM-92 382L-78 389.4-83 391.6-90 387Z" fill="#9b8166" />
        <path d="M-46 409L-20 420H-44ZM10 420L24 408 36 420ZM56 414L84 394 82 402 60 414Z" fill="#fff" fillOpacity="0.045" />
        <path d="M-12 406L6 420H-16ZM-104 372L-84 384-90 394Z" fill="#000" fillOpacity="0.12" />
      </g>

      {sides.map((k) => <polygon key={k} points={facePart(BODY, k)} fill={BODY_TONES[k]} />)}
      <polygon points={toPoints([...[2, 1, 0, -1].map((k) => corner({}, BODY.top, BODY.rim, k)), ...[-1, 0, 1, 2].map((k) => corner({}, BODY.bottom, BODY.foot, k))])} fill="url(#elixir-fall)" stroke="none" />
      <g className={styles.elixir__glow} stroke="none">
        <polygon points={facePart(BODY, 2, [0.16, 0.8], [0.14, 0.62])} fill="#f2b84c" />
        <polygon points={facePart(BODY, -2, [0.2, 0.84], [0.14, 0.62])} fill="#e9a840" />
      </g>
      {[1, -1, 0].map((k) => <Window key={k} k={k} />)}
      <g fill="none" stroke="#e8c795" strokeOpacity="0.4" strokeWidth="1">
        {[1, 0].map((k) => <polyline key={k} points={toPoints([corner({}, BODY.top, BODY.rim, k), corner({}, BODY.bottom, BODY.foot, k)])} />)}
      </g>
      <g stroke="none">
        <path d="M-41 376L-16 376-28 396H-43ZM14 396L30 374 42 384 43 396ZM-96 352L-74 362-80 370-98 362ZM62 372L84 356 96 362 70 378Z" fill="#fff" fillOpacity="0.05" />
        <path d="M-8 376L12 376 4 396H-14ZM-64 368L-50 376-50 388-62 380ZM88 336L100 344 101 356 92 350Z" fill="#000" fillOpacity="0.13" />
      </g>
      <path d="M-40 380l6 3.5 3 5 6 2M21 379l-7 4.5-2 6-8 3.5M-84 350l5 3 1 5M92 343l-5 4-1 5" fill="none" strokeOpacity="0.7" strokeWidth="0.9" />

      <Surface />

      {RIM_TONES.map((tone, k) => (
        <polygon
          key={tone}
          points={toPoints([corner({}, BODY.top, BODY.rim, k), corner({}, BODY.top, BODY.rim, k + 1), corner({}, BODY.top, OPENING, k + 1), corner({}, BODY.top, OPENING, k)])}
          fill={tone}
          stroke="#ecd0a0"
          strokeOpacity="0.45"
          strokeWidth="0.9"
        />
      ))}
      <path className={styles.elixir__glow} d={`M${ring({}, BODY.top, BODY.rim).replaceAll(' ', 'L')}ZM${ring({}, BODY.top, OPENING).replaceAll(' ', 'L')}Z`} fillRule="evenodd" fill="#ffc45a" fillOpacity="0.24" stroke="none" />
      <g stroke="none">
        <path d="M-65 298.4L-50 306-55 306.4-58 303.4ZM-6 314.4L10 314.4 6 311.6 0 312ZM50 306.6L64 299.2 60 303.6 55 304Z" fill="#6d5645" />
        <path d="M-52 243.8L-38 236.8-42 241.4-47 243ZM40 238.6L54 245.6 48 244.6 44 241.8Z" fill="#ffdc93" />
        <path d="M-79 262L-70 268-69 288-78 284ZM30 236L48 246 60 252 40 232Z" fill="#fff" fillOpacity="0.06" />
      </g>
      <path d="M-72 268l-5-3-1-5M73 266l5-3 1-5" fill="none" strokeOpacity="0.6" strokeWidth="0.8" />
      <g fill="none">
        <polygon points={ring({}, BODY.top, BODY.rim)} />
        <polygon points={ring({}, BODY.top, OPENING)} />
        <polygon className={styles.elixir__glow} points={ring({}, BODY.top, OPENING + 1.4)} stroke="#ffdf96" strokeWidth="1.2" />
      </g>
    </g>
  )
}

/** Light and sparks rising from the basin, hidden where the front of the rim would cover them. */
function Beam() {
  return (
    <g clipPath="url(#elixir-above)">
      <g transform={`translate(0 ${BODY.top + 8})`}>
        <g className={styles.elixir__glow}>
          <g className={styles.elixir__beam}>
            <ellipse rx="84" ry="120" fill="url(#elixir-glow)" opacity="0.8" />
            <ellipse cx="-30" rx="15" ry="104" fill="url(#elixir-wisp)" />
            <ellipse cx="34" rx="18" ry="112" fill="url(#elixir-wisp)" />
          </g>
        </g>
        {MOTES.map((set, i) => (
          <g key={i} className={styles.elixir__mote} style={{ '--ahead': i * 3, '--drift': `${i % 2 ? 8 : -8}px` }}>
            {set.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />)}
          </g>
        ))}
        {SPLASH.map(([x, y]) => (
          <circle key={x} className={styles.elixir__splash} style={{ '--x': `${x}px`, '--y': `${y}px` }} r="3.2" />
        ))}
      </g>
    </g>
  )
}

function Gradient({ id, stops, ...ends }) {
  return (
    <linearGradient id={id} {...ends}>
      {stops.map(([offset, color, opacity]) => <stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />)}
    </linearGradient>
  )
}

function Glow({ id, stops }) {
  return (
    <radialGradient id={id}>
      {stops.map(([offset, color, opacity]) => <stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />)}
    </radialGradient>
  )
}

function Defs() {
  // Everything above the front lip of the opening: what rises out of the basin can show there.
  const lip = [-2, -1, 0, 1, 2, 3].map((k) => corner({}, BODY.top, OPENING, k))
  const down = { x2: 0, y2: 1 }
  return (
    <defs>
      <Glow id="elixir-glow" stops={[[0, '#ffc04f', 0.5], [0.4, '#f0a02e', 0.2], [1, '#d98a1c', 0]]} />
      <Glow id="elixir-floor" stops={[[0, '#a8782c', 0.7], [0.45, '#7d571f', 0.45], [1, '#5a3d15', 0]]} />
      <Glow id="elixir-wisp" stops={[[0, '#ffe7a4', 0.4], [1, '#ffe7a4', 0]]} />
      <Glow id="elixir-shadow" stops={[[0.55, '#0c0704', 0.6], [1, '#0c0704', 0]]} />
      <Glow id="elixir-wall-glow" stops={[[0, '#ffc45a', 0.95], [0.6, '#f0a33a', 0.55], [1, '#c97d1f', 0]]} />
      <Gradient id="elixir-surface" {...down} stops={[[0, '#edb74e'], [0.45, '#fee07a'], [1, '#fdea92']]} />
      <Gradient id="elixir-liquid" gradientUnits="userSpaceOnUse" x2="0" y2="32" stops={[[0.05, '#e39a38'], [0.35, '#eeab42'], [0.72, '#fdd668'], [1, '#ffec9e']]} />
      <Gradient id="elixir-tower-liquid" {...down} stops={[[0, '#e2983f'], [0.35, '#eda942'], [0.7, '#fbd663'], [1, '#ffe88c']]} />
      <Gradient id="elixir-void" {...down} stops={[[0, '#2a1c13'], [0.8, '#5c3d1c']]} />
      <Gradient id="elixir-glass" {...down} stops={[[0, '#8b7c62'], [1, '#5c584c']]} />
      <Gradient id="elixir-reveal" {...down} stops={[[0, '#4a3628'], [0.75, '#8a6438'], [1, '#e0b46c']]} />
      <Gradient id="elixir-fall" {...down} stops={[[0.35, '#1c120d', 0], [1, '#1c120d', 0.32]]} />
      <Gradient id="elixir-plinth" x2="1" y2="0.3" stops={[[0, '#96765a'], [0.5, '#7d6654'], [1, '#54463d']]} />
      <Gradient id="elixir-slab" stops={[[0, '#5b4d45'], [1, '#8a6c50']]} />
      <Gradient id="elixir-cap" x2="1" y2="0.2" stops={[[0, '#86705d'], [1, '#b8966a']]} />
      <Gradient id="elixir-cool" {...down} stops={[[0, '#54463f'], [1, '#413632']]} />
      <Gradient id="elixir-warm" {...down} stops={[[0, '#8a6847'], [1, '#54463b']]} />
      <Gradient id="elixir-gold" x1="0.1" y1="0" x2="0.75" y2="1" stops={[[0, '#fff3c4'], [0.4, '#fbdb7c'], [1, '#f6cb52']]} />
      <Gradient id="elixir-bevel" x1="0.1" y1="0" x2="0.8" y2="1" stops={[[0, '#fbe58c'], [0.45, '#f3b843'], [1, '#d78a2a']]} />
      <Gradient id="elixir-carved" x2="1" y2="0.5" stops={[[0, '#7e5a26'], [1, '#6a481d']]} />
      <Gradient id="elixir-sheen" stops={[[0, '#fff', 0], [0.5, '#fff', 0.7], [1, '#fff', 0]]} />
      <clipPath id="elixir-opening"><polygon points={ring({}, BODY.top, OPENING)} /></clipPath>
      <clipPath id="elixir-above"><polygon points={toPoints([...lip, [-150, 60], [150, 60]])} /></clipPath>
      {[-1, 0, 1].map((k) => (
        <clipPath key={k} id={`elixir-window-${k + 1}`}><polygon points={facePart(BODY, k, ...WINDOW)} /></clipPath>
      ))}
      <clipPath id="elixir-front-pipe"><rect x="-140" y="355" width="67" height="85" /></clipPath>
      <clipPath id="elixir-back-pipe"><polygon points="-133.6,286.1 -122.4,264.9 -69.4,293 -80.6,314.2" /></clipPath>
      <TowerDefs />
    </defs>
  )
}

/**
 * The hero artwork. The basin fills to the share of the goal raised, and each tower holds a
 * quarter of it: full towers light their crystal while the next one charges. Without a goal
 * there is no share to show, so everything rests at a fixed level.
 */
export default function ElixirMachine({ raised = 0, goal = 0 }) {
  const share = goal > 0 ? raised / goal : null
  const level = share === null ? IDLE_LEVEL : Math.max(clamp(share), MIN_LEVEL)
  const towers = TOWERS.map((tower, index) => {
    const fill = share === null ? 1 : clamp(share * TOWERS.length - index)
    const lit = fill === 1
    return { ...tower, index, fill, lit, charging: !lit && share * TOWERS.length >= index }
  })
  const [frontLeft, backLeft, backRight, frontRight] = towers
  const source = towers.findLast(({ fill }) => fill > 0) ?? frontLeft
  const side = ({ mirrored }) => (mirrored ? 'scale(-1 1)' : undefined)

  return (
    <svg
      className={styles.elixir}
      style={{ '--fill': level, '--depth': `${DROP}px`, '--wave': `${WAVELENGTH}px` }}
      viewBox="-212 66 424 412"
      aria-hidden="true"
      focusable="false"
    >
      <Defs />
      <ellipse cy="330" rx="300" ry="215" fill="url(#elixir-floor)" />
      <ellipse className={styles.elixir__glow} cy="372" rx="215" ry="112" fill="url(#elixir-glow)" />

      {[backLeft, backRight].map((tower) => (
        <g key={tower.index} transform={side(tower)}>
          <Tower {...tower} />
          <Pipe d={tower.pipe} clip={tower.clip} live={tower.fill > 0} />
        </g>
      ))}
      <Basin />
      <Beam />
      {[frontLeft, frontRight].map((tower) => (
        <g key={tower.index} transform={side(tower)}>
          <Collar x={-72} y={376} angle={172} />
          <Pipe d={tower.pipe} clip={tower.clip} live={tower.fill > 0} />
          <Tower {...tower} />
        </g>
      ))}
      <g transform={side(source)}>
        <path className={styles.elixir__drop} d={source.pipe} pathLength="100" />
      </g>
      <Badge y={148} />
    </svg>
  )
}
