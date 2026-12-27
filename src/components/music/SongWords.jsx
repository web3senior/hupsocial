/**
 * @file components/music/SongWords.jsx
 * @description The words of a song. Its parts are marked like [Chorus], each on a line of its own.
 */

import clsx from 'clsx'
import styles from './SongWords.module.scss'

const PART = /^\[(.+)\]$/

/** The words as parts: a name, and the lines under it. */
const partsOf = (words) =>
  words.split(/\n+/).reduce((parts, line) => {
    const name = line.trim().match(PART)?.[1]
    if (name || !parts.length) parts.push({ name: name ?? null, lines: name ? [] : [line] })
    else parts.at(-1).lines.push(line)
    return parts
  }, [])

/**
 * @param {Object} props
 * @param {string | null} props.words Null when there are none, or none to read.
 * @param {string} [props.language] Its language code, so a screen reader says it right.
 * @param {string} [props.className]
 */
export default function SongWords({ words, language, className }) {
  if (words === null) return <p className={clsx(styles.none, className)}>This one has no words to read. Just listen.</p>
  return (
    <div className={clsx(styles.words, className)} lang={language} dir="auto">
      {partsOf(words).map(({ name, lines }, index) => (
        <section key={index}>
          {name && (
            <h4 lang="en" dir="auto">
              {name}
            </h4>
          )}
          <p>{lines.join('\n')}</p>
        </section>
      ))}
    </div>
  )
}
