'use client'

/**
 * @file components/intro/useIntro.js
 * @description Says one intro at a time, and nothing before it is asked to. The radio and the music
 * player wait while it talks.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { pauseSounds } from '@/lib/soundTurn'
import { playRecording, QUIET, readAloud } from './voices'

const SILENT = Object.freeze({ phase: 'silent', take: null })

/**
 * @returns {{
 *   phase: 'silent' | 'loading' | 'talking',
 *   take: Object | null,
 *   say: (take: Object, options: Object) => void,
 *   stop: () => void,
 *   read: () => { time: number, levelAt: (ago?: number) => number },
 * }} `take` is what is being said (lib/intro/take.js). `say` has to be called from a tap: browsers
 *   let no sound start otherwise. `read` is the same function between renders.
 */
export const useIntro = () => {
  const [state, setState] = useState(SILENT)
  const voice = useRef(null)

  const stop = useCallback(() => {
    if (!voice.current) return
    const { stop: hush, bringBack } = voice.current
    voice.current = null
    hush()
    bringBack()
    setState(SILENT)
  }, [])

  // A person who leaves the page is not talked to any more
  useEffect(() => stop, [stop])

  /**
   * @param {Object} take textTake()
   * @param {Object} options
   * @param {() => Promise<AudioBuffer>} [options.load] The recording of it. Without one the browser reads it.
   * @param {string} options.locale
   * @param {() => void} [options.onVoiceless]
   * @param {(error: Error) => void} [options.onFail]
   */
  const say = (take, { load, locale, onVoiceless, onFail }) => {
    stop()
    const mine = { bringBack: pauseSounds(stop) }
    const ifMine = (then) => (value) => {
      if (voice.current === mine) then(value)
    }
    const onEnd = ifMine(stop)
    const started = load
      ? playRecording(take.text, load, {
          onStart: ifMine((recorded) => setState({ phase: 'talking', take: recorded })),
          onEnd,
          onFail: ifMine((error) => {
            stop()
            onFail?.(error)
          }),
        })
      : readAloud(take, { locale, onVoiceless, onEnd })
    voice.current = Object.assign(mine, started)
    setState({ phase: load ? 'loading' : 'talking', take })
  }

  const read = useCallback(() => voice.current?.now() ?? QUIET, [])

  return { ...state, say, stop, read }
}
