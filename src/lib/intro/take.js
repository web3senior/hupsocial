/**
 * @file lib/intro/take.js
 * @description An intro made ready to be said: its words in lines short enough to read at a glance,
 * each word with when it starts and ends. For a text a voice will read, these times are a guess that
 * is put right as the voice goes (components/intro/voices.js). For a recording they are laid over the
 * sound itself.
 */

export const LEVELS_PER_SECOND = 50

// How long a calm voice takes, in seconds
const LETTER = 0.055
// A digit is said as a word, and a Chinese sign as a syllable
const DIGIT = 0.18
const SIGN = 0.2
const WORD = 0.08
const COMMA = 0.2
const STOP = 0.42

// Letters: parts of a sentence share a line up to the first, and are cut in two from the second on
const LINE = 46
const LONGEST_LINE = 58

const SIGNS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const ENDS_SENTENCE = /[.!?…。！？؟]/
const ENDS_PART = /[,;:—–،、，；：]/

const count = (text, pattern) => text.match(pattern)?.length ?? 0
const widthOf = ({ text }) => text.length + count(text, SIGNS)
const sum = (numbers) => numbers.reduce((total, number) => total + number, 0)
const after = ({ text }) => text.match(/[^\p{L}\p{N}]*$/u)[0]

/** The words of a text, each with the signs that follow it. Works for languages without spaces too. */
const wordsOf = (text) => {
  const words = []
  let before = ''
  for (const { segment, index, isWordLike } of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) {
    if (isWordLike) {
      words.push({ text: before + segment, at: index })
      before = ''
    } else if (words.length) words.at(-1).text += segment
    else before += segment
  }
  return words
}

const secondsFor = ({ text }) => {
  const signs = count(text, SIGNS)
  const digits = count(text, /\p{N}/gu)
  return WORD + signs * SIGN + digits * DIGIT + (count(text, /\p{L}/gu) - signs) * LETTER
}

const pauseAfter = (word) => {
  if (ENDS_SENTENCE.test(after(word))) return STOP
  return ENDS_PART.test(after(word)) ? COMMA : 0
}

/** Lines that break where the voice pauses. A part too long for one is cut into even pieces. */
const linesOf = (words) => {
  const lines = [[]]
  let part = []
  words.forEach((word, index) => {
    part.push(word)
    if (!pauseAfter(word) && index < words.length - 1) return
    if (sum([...lines.at(-1), ...part].map(widthOf)) <= LINE) lines.at(-1).push(...part)
    else lines.push(part)
    part = []
  })

  return lines.flatMap((line) => {
    const total = sum(line.map(widthOf))
    if (total <= LONGEST_LINE) return line.length ? [line] : []
    const pieces = Array.from({ length: Math.ceil(total / LINE) }, () => [])
    let passed = 0
    line.forEach((word) => {
      const width = widthOf(word)
      pieces[Math.floor(((passed + width / 2) / total) * pieces.length)].push(word)
      passed += width
    })
    return pieces.filter((piece) => piece.length)
  })
}

/** A text for a voice to read. */
export const textTake = (text) => {
  let time = 0
  const words = wordsOf(text).map((word) => {
    const start = time
    const end = start + secondsFor(word)
    time = end + pauseAfter(word)
    return { ...word, start, end }
  })
  return { text, seconds: time, lines: linesOf(words) }
}

/** How loud a sound is over time, 0 to 1, measured against its own quiet and loud parts. */
const levelsOf = (sound) => {
  const samples = sound.getChannelData(0)
  const size = Math.floor(sound.sampleRate / LEVELS_PER_SECOND)
  const loudness = Array.from({ length: Math.floor(samples.length / size) }, (_, index) => {
    let power = 0
    for (let at = index * size; at < (index + 1) * size; at++) power += samples[at] ** 2
    return Math.sqrt(power / size)
  })
  const sorted = loudness.toSorted((a, b) => a - b)
  const quiet = sorted[Math.floor(sorted.length * 0.1)] ?? 0
  const loud = Math.max(sorted[Math.floor(sorted.length * 0.95)] ?? 0, quiet + 0.004)
  return loudness.map((value) => Math.min(1, Math.max(0, (value - quiet) / (loud - quiet))) ** 0.7)
}

// Louder than this is the voice, quieter is a breath or the room
const VOICE_LEVEL = 0.22
// Kept around the voice when the silence before and after it is cut off
const LEAD = 0.15
const TAIL = 0.35

/**
 * A recording of someone reading `text`. The words are spread over the moments that have a voice in
 * them, so pauses are given none. `hasVoice` is false when nobody was heard at all.
 */
export const recordedTake = (text, sound) => {
  const all = levelsOf(sound)
  const heard = all.flatMap((level, index) => (level > VOICE_LEVEL ? [index / LEVELS_PER_SECOND] : []))
  const from = Math.max(0, (heard[0] ?? 0) - LEAD)
  const to = Math.min(sound.duration, (heard.at(-1) ?? sound.duration) + TAIL)

  const words = wordsOf(text)
  const total = sum(words.map(secondsFor))
  let passed = 0
  const moment = () => (heard[Math.min(heard.length - 1, Math.floor((passed / total) * heard.length))] ?? from) - from
  const timed = words.map((word) => {
    const start = moment()
    passed += secondsFor(word)
    return { ...word, start, end: moment() }
  })

  const first = Math.round(from * LEVELS_PER_SECOND)
  return { text, seconds: to - from, lines: linesOf(timed), from, levels: all.slice(first), hasVoice: heard.length > 0 }
}
