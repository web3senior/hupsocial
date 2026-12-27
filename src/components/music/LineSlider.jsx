'use client'

/**
 * @file components/music/LineSlider.jsx
 * @description A slider drawn as a thin line, for the time of a song and how loud it is.
 */

import clsx from 'clsx'
import styles from './LineSlider.module.scss'

/**
 * @param {Object} props
 * @param {string} props.label
 * @param {number} props.value 0 to `max`.
 * @param {number} props.max
 * @param {number} [props.step] How far an arrow key goes.
 * @param {string} props.valueText The value in words.
 * @param {(value: number) => void} props.onChange
 * @param {boolean} [props.disabled]
 * @param {string} [props.className]
 */
export default function LineSlider({ label, value, max, step = 1, valueText, onChange, disabled = false, className }) {
  return (
    <input
      type="range"
      className={clsx(styles.line, className)}
      style={{ '--value': `${max ? (value / max) * 100 : 0}%` }}
      min={0}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(Number(event.target.value))}
      aria-label={label}
      aria-valuetext={valueText}
    />
  )
}
