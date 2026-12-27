/**
 * @file components/intro/voices.js
 * @description The two voices an intro can have: the browser reading its text, or a recording. Both
 * start inside the tap that asked for them and answer the same two calls: `now` tells where the intro
 * is and how loud, for the words and the light, and `stop` ends it without calling `onEnd`.
 */

import { LEVELS_PER_SECOND, recordedTake } from '@/lib/intro/take'
import { splitSpeech } from '@/lib/voice/commands'
import { canSpeak, stopSpeaking } from '@/lib/voice/speech'

// Before the first word: its line is up, none of its words are said
const WAITING = -0.1
export const QUIET = Object.freeze({ time: WAITING, levelAt: () => 0 })

// A voice that has not begun after this long is not going to
const PATIENCE_MS = 3000
const PATIENCE_WITHOUT_VOICES_MS = 700
const SYLLABLE = 0.19
const FADE_SECONDS = 0.012

/** The text as a voice should get it. Links and emoji become spaces, so every word keeps its place. */
const speakable = (text) =>
  text.replace(/https?:\/\/\S+|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/gu, (found) => ' '.repeat(found.length))

/** How loud a word is said. The browser keeps the sound of its voices to itself, so this is made up from syllables. */
const syllablesAt = (words, time) => {
  const word = words.findLast(({ start }) => start <= time)
  if (!word || time >= word.end) return 0
  const syllables = Math.max(1, Math.round((word.end - word.start) / SYLLABLE))
  const through = ((time - word.start) / (word.end - word.start)) * syllables
  // No two of them equally loud
  const strength = 0.6 + 0.4 * Math.abs(Math.sin((word.at + Math.floor(through)) * 12.9898))
  return strength * Math.sin(Math.PI * (through % 1)) ** 0.6
}

/**
 * Has the browser read a take. Its words are moved to where the voice says it is; a voice that tells
 * nothing is followed by the clock.
 * @param {Object} take textTake()
 * @param {Object} options
 * @param {string} options.locale
 * @param {() => void} options.onEnd
 * @param {() => void} [options.onVoiceless] No voice came, so the words go by in silence.
 */
export const readAloud = (take, { locale, onEnd, onVoiceless }) => {
  const words = take.lines.flat()
  const spoken = speakable(take.text)
  const speech = canSpeak() ? window.speechSynthesis : null
  let timer = null
  // The word last heard, when, and the time not to pass before more is heard
  let from = WAITING
  let since = null
  let limit = 0

  // Whatever Hup was reading aloud until now
  stopSpeaking()

  const wordAt = (index) => Math.max(0, words.findLastIndex(({ at }) => at <= index))
  const heard = (word, until) => {
    from = words[word].start
    limit = words[until]?.start ?? take.seconds
    since = performance.now()
  }

  let begun = false
  let over = false
  const end = () => {
    over = true
    clearTimeout(timer)
  }
  const finish = () => {
    if (over) return
    end()
    onEnd()
  }
  const goSilently = () => {
    if (over || begun) return
    begun = true
    clearTimeout(timer)
    speech?.cancel()
    heard(0, words.length)
    timer = setTimeout(finish, take.seconds * 1000)
    onVoiceless?.()
  }

  let found = 0
  const parts = speech ? splitSpeech(spoken).map((text) => {
    const at = spoken.indexOf(text, found)
    found = at + text.length
    return { text, at }
  }) : []
  // Held by the run: Chrome drops an utterance nothing refers to, and its end with it
  const utterances = parts.map(({ text, at }, index) => {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = locale
    utterance.onstart = () => {
      if (over || (begun && index === 0)) return
      begun = true
      clearTimeout(timer)
      heard(wordAt(at), index < parts.length - 1 ? wordAt(parts[index + 1].at) : words.length)
      // Some voices never say that they are done
      timer = setTimeout(finish, (take.seconds * 2 + 5) * 1000)
    }
    utterance.onboundary = ({ name, charIndex }) => {
      if (over || name === 'sentence') return
      const word = wordAt(at + charIndex)
      heard(word, word + 1)
    }
    utterance.onerror = ({ error }) => {
      if (begun || error === 'canceled' || error === 'interrupted') finish()
      else goSilently()
    }
    if (index === parts.length - 1) utterance.onend = finish
    return utterance
  })

  utterances.forEach((utterance) => speech.speak(utterance))
  timer = setTimeout(goSilently, speech?.getVoices().length ? PATIENCE_MS : PATIENCE_WITHOUT_VOICES_MS)

  const time = () => (since === null ? WAITING : Math.min(limit, from + (performance.now() - since) / 1000))

  return {
    utterances,
    now: () => {
      const at = time()
      return { time: at, levelAt: (ago = 0) => syllablesAt(words, at - ago) }
    },
    stop: () => {
      if (over) return
      end()
      speech?.cancel()
    },
  }
}

/**
 * Plays a recording of an intro. The sound may still have to come: only the asking has to happen
 * inside the tap.
 * @param {string} text What is said in it.
 * @param {() => Promise<AudioBuffer>} load
 * @param {Object} options
 * @param {(take: Object) => void} options.onStart It is heard from now on, with its words laid over it.
 * @param {() => void} options.onEnd
 * @param {(error: Error) => void} options.onFail
 */
export const playRecording = (text, load, { onStart, onEnd, onFail }) => {
  stopSpeaking()

  // An iPhone with its ringer off keeps quiet otherwise, however often play is pressed
  const session = navigator.audioSession
  if (session) session.type = 'playback'
  const context = new AudioContext()
  context.resume().catch(() => {})
  let take = null
  let startedAt = 0
  let over = false

  const close = () => {
    if (over) return
    over = true
    if (session) session.type = 'auto'
    context.close().catch(() => {})
  }

  const start = (sound) => {
    if (over) return
    take = recordedTake(text, sound)
    const source = context.createBufferSource()
    source.buffer = sound
    const volume = context.createGain()
    source.connect(volume).connect(context.destination)
    startedAt = context.currentTime
    volume.gain.setValueAtTime(0, startedAt)
    volume.gain.linearRampToValueAtTime(1, startedAt + FADE_SECONDS)
    source.start(startedAt, take.from, take.seconds)
    source.onended = () => {
      if (over) return
      close()
      onEnd()
    }
    onStart(take)
  }

  load()
    .then(start)
    .catch((error) => {
      if (over) return
      close()
      onFail(error)
    })

  return {
    now: () => {
      if (!take) return QUIET
      const time = context.currentTime - startedAt
      return { time, levelAt: (ago = 0) => take.levels[Math.floor((time - ago) * LEVELS_PER_SECOND)] ?? 0 }
    },
    stop: close,
  }
}
