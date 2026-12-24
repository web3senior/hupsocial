import styles from './ElixirMachine.module.scss'

// The gold checkmark from public/icons, in its own 22 by 22 space.
const OUTLINE = 'M13.324 3.848L11 1.6 8.676 3.848l-3.201-.453-.559 3.184L2.06 8.095 3.48 11l-1.42 2.904 2.856 1.516.559 3.184 3.201-.452L11 20.4l2.324-2.248 3.201.452.559-3.184 2.856-1.516L18.52 11l1.42-2.905-2.856-1.516-.559-3.184z'
const CHECK = 'M6.234 11.423l3.428 3.428 5.683-6.206-1.347-1.247-4.4 4.795-2.072-2.072z'
const STAR = 'M0-10Q.8-.8 8.4 0 .8.8 0 10-.8.8-8.4 0-.8-.8 0-10Z'

// Each set twinkles together: stars as [x, y, scale], dots as [x, y, radius].
const SPARKLES = [
  { stars: [[60, -65, 1], [-75, 36, 0.5]], dots: [[54, 66, 1.4]] },
  { stars: [[74, 49, 0.76]], dots: [[-47, -70, 1.4], [-57, 62, 2]] },
  { stars: [[-68, -45, 0.56]], dots: [[79, -41, 2], [84, 25, 1.2]] },
]

// The sides are built from slices close enough together to read as one surface.
const slices = (depth, count) => Array.from({ length: count }, (_, i) => (depth * (count - i)) / count)

/** The checkmark that floats over the basin: thick, bevelled, with the check carved into it. */
export default function Badge({ y }) {
  return (
    <g transform={`translate(0 ${y})`}>
      <circle r="128" fill="url(#elixir-glow)" opacity="0.75" />
      <circle className={styles.elixir__flash} r="128" fill="url(#elixir-glow)" />
      <defs>
        <path id="elixir-badge" d={OUTLINE} />
        <path id="elixir-check" d={CHECK} />
        <clipPath id="elixir-badge-face"><path d={OUTLINE} /></clipPath>
      </defs>
      <g className={styles.elixir__badge}>
        <g transform="rotate(12) scale(7.2) translate(-11 -11)">
          {slices(0.72, 9).map((depth) => <use key={depth} href="#elixir-badge" x={depth * 0.3} y={depth} fill={depth > 0.4 ? '#8f4e14' : '#ad651c'} />)}
          <use href="#elixir-badge" fill="url(#elixir-bevel)" />
          <g transform="translate(1.12 1.12) scale(.898)">
            <use href="#elixir-badge" fill="url(#elixir-gold)" />
            <use href="#elixir-badge" fill="none" stroke="#fff6cf" strokeOpacity="0.55" strokeWidth="0.13" />
          </g>
          <use href="#elixir-check" x="-0.06" y="1.26" fill="none" stroke="#fff3bd" strokeOpacity="0.8" strokeWidth="0.16" />
          {slices(1.2, 12).map((depth) => <use key={depth} href="#elixir-check" x={depth * -0.05} y={depth} fill="#e29f37" />)}
          <use href="#elixir-check" fill="url(#elixir-carved)" stroke="#9b611c" strokeWidth="0.2" strokeLinejoin="round" />
          <g clipPath="url(#elixir-badge-face)">
            <g transform="skewX(-22)">
              <rect className={styles.elixir__sheen} x="-2" y="0" width="5" height="22" fill="url(#elixir-sheen)" />
            </g>
          </g>
        </g>
      </g>
      {SPARKLES.map(({ stars, dots }, i) => (
        <g key={i} className={styles.elixir__sparkle} style={{ '--ahead': i * 2 }}>
          {stars.map(([x, top, size]) => <path key={x} d={STAR} transform={`translate(${x} ${top}) scale(${size})`} />)}
          {dots.map(([x, top, r]) => <circle key={x} cx={x} cy={top} r={r} />)}
        </g>
      ))}
    </g>
  )
}
