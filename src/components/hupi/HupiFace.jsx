import clsx from 'clsx'
import styles from './HupiFace.module.scss'

// The drawing of public/hupi.svg, on a 32 x 32 grid
const BODY = 'M4.5 8a4.25 4.25 0 0 1 8.5 0v5.6a3 3 0 0 0 5.9.8 4.45 4.45 0 0 1 8.6 1.6v8a4.5 4.5 0 0 1-4.5 4.5h-1.9a2.4 2.4 0 0 1-2.4-2.4 2.7 2.7 0 0 0-5.4 0 2.4 2.4 0 0 1-2.4 2.4H9A4.5 4.5 0 0 1 4.5 24Z'
const SPARK = 'M23.05 1.4Q23.66 4.49 26.75 5.1Q23.66 5.71 23.05 8.8Q22.44 5.71 19.35 5.1Q22.44 4.49 23.05 1.4Z'

/**
 * @file components/hupi/HupiFace.jsx
 * @description The assistant's logo, alive: the H of Hup's own mark, taller on the left, as an owl
 * with two ears and two round eyes, the "oo" in Hoot. The spark over the short ear is its idea. It is
 * drawn in currentColor, with the eyes in the colour behind it (--face-paper).
 *
 * @param {Object} props
 * @param {'idle'|'thinking'|'still'} [props.mood='idle'] It blinks and breathes at rest, and its spark
 *   turns through its colours while it is answering. `still` is for a place that is always on screen.
 * @param {boolean} [props.isOutlined=false] In line, to sit among icons that are.
 * @param {number} [props.size=32] In px, both ways.
 * @param {string} [props.className]
 */
export default function HupiFace({ mood = 'idle', isOutlined = false, size = 32, className }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={clsx(styles.face, styles[`face--${mood}`], isOutlined && styles['face--outlined'], className)}
    >
      <g className={styles.face__body}>
        <path d={BODY} className={styles.face__shape} />
        {/* Two groups, so a glance (translate) and a blink (scale) never fight over one transform */}
        <g className={styles.face__look}>
          <path d="M11.5 20.4v.01M20.5 20.4v.01" className={styles.face__eyes} />
        </g>
      </g>
      <path d={SPARK} className={styles.face__spark} />
    </svg>
  )
}

/** The logo for lists that take an icon component: in line like its neighbours, filled where they are. */
export function HupiIcon({ size, weight }) {
  return <HupiFace mood="still" isOutlined={weight !== 'fill'} size={size} />
}
