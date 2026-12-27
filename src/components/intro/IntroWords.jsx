'use client'

/**
 * @file components/intro/IntroWords.jsx
 * @description The words of an intro as they are said, one line at a time. Hidden from screen
 * readers, which are given the whole text once instead (IntroIdentity.jsx).
 */

import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import styles from './IntroWords.module.scss'

const NOTHING = { line: -1, said: 0 }
// A line comes up this long before its first word
const LEAD = 0.12

/**
 * @param {Object} props
 * @param {{ text: string, start: number }[][]} props.lines From lib/intro/take.js.
 * @param {string} props.locale The language they are in.
 * @param {boolean} props.talking
 * @param {() => { time: number }} props.read Where the intro is (useIntro.js).
 */
export default function IntroWords({ lines, locale, talking, read, className }) {
  const [now, setNow] = useState(NOTHING)

  useEffect(() => {
    if (!talking) return undefined
    let frame = 0
    const follow = () => {
      const { time } = read()
      const line = lines.findLastIndex(([first]) => first.start <= time + LEAD)
      const said = line < 0 ? 0 : lines[line].filter(({ start }) => start <= time).length
      setNow((last) => (last.line === line && last.said === said ? last : { line, said }))
      frame = requestAnimationFrame(follow)
    }
    frame = requestAnimationFrame(follow)
    return () => {
      cancelAnimationFrame(frame)
      setNow(NOTHING)
    }
  }, [lines, talking, read])

  return (
    <div className={clsx(styles.words, className)} lang={locale} aria-hidden="true">
      {/* A line leaves at once: fading out, it would be read through the next one, in the same place */}
      {lines[now.line] && (
        <Rise key={now.line} as="p" dir="auto" show className={styles.words__line}>
          {lines[now.line].map(({ text, at }, place) => (
            <span key={at} className={clsx(styles.words__word, place < now.said && styles['words__word--said'])}>
              {text}
            </span>
          ))}
        </Rise>
      )}
    </div>
  )
}
