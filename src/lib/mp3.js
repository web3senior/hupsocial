/**
 * @file lib/mp3.js
 * @description Reads an MP3 frame by frame, without decoding it: whether it really is one, how long it
 * is, and how loud it is along the way. The server uses it to check what a browser sends, and to draw
 * a song's wave; the browser, to tell whether a song has to be made into an MP3 first.
 */

const BITRATES = {
  // MPEG 1 and MPEG 2/2.5, Layer III, in kbit/s by the index in the frame header
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
}
const SAMPLE_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] }
const MONO = 3
// Less of the file than this in sound frames is some other kind of file with a few lucky bytes
const LEAST_SHARE = 0.9
// Without any sound in this many bytes there is none to come, and a large file is not read for nothing
const LONGEST_LEAD = 65_536
// The gain a frame of full-scale sound has; four steps are twice as loud
const FULL_GAIN = 210
const STEPS_PER_DOUBLE = 4

/** The bits of a buffer from a byte on, read in order. */
const bitReader = (buffer, start) => {
  let at = start * 8
  return (count) => {
    let value = 0
    for (let index = 0; index < count; index += 1, at += 1) value = value * 2 + ((buffer[at >> 3] >> (7 - (at & 7))) & 1)
    return value
  }
}

/** Letters in the file from one byte to another. */
const lettersAt = (buffer, from, to) => String.fromCharCode(...buffer.subarray(from, to))

const readHeader = (buffer, at) => {
  if (at + 4 > buffer.length || buffer[at] !== 0xff || (buffer[at + 1] & 0xe0) !== 0xe0) return null
  const version = (buffer[at + 1] >> 3) & 3
  const layer = (buffer[at + 1] >> 1) & 3
  const isFirst = version === 3
  const bitrate = BITRATES[isFirst ? 1 : 2][buffer[at + 2] >> 4]
  const sampleRate = SAMPLE_RATES[version]?.[(buffer[at + 2] >> 2) & 3]
  // Layer III alone, and neither a free nor a broken bitrate
  if (layer !== 1 || !bitrate || !sampleRate) return null
  const channels = buffer[at + 3] >> 6 === MONO ? 1 : 2
  const samples = isFirst ? 1152 : 576
  const length = Math.floor(((samples / 8) * bitrate * 1000) / sampleRate) + ((buffer[at + 2] >> 1) & 1)
  const hasChecksum = !(buffer[at + 1] & 1)
  const sideAt = at + 4 + (hasChecksum ? 2 : 0)
  const sideLength = isFirst ? (channels === 1 ? 17 : 32) : channels === 1 ? 9 : 17
  return { isFirst, channels, samples, sampleRate, length, sideAt, sideLength }
}

/** How loud a frame is, 0 to 1, from the gains it tells the decoder to use. */
const loudnessOf = (buffer, { isFirst, channels, sideAt, sideLength }) => {
  if (sideAt + sideLength > buffer.length) return 0
  const read = bitReader(buffer, sideAt)
  if (isFirst) read(9 + (channels === 1 ? 5 : 3) + channels * 4)
  else read(8 + (channels === 1 ? 1 : 2))
  let loudest = 0
  for (let part = 0; part < (isFirst ? 2 : 1) * channels; part += 1) {
    const size = read(12)
    read(9)
    const gain = read(8)
    // The rest of what is said about this part: 59 bits long with an MPEG 1 frame, 63 with an MPEG 2 one
    read((isFirst ? 59 : 63) - 29)
    if (size) loudest = Math.max(loudest, 2 ** ((gain - FULL_GAIN) / STEPS_PER_DOUBLE))
  }
  return Math.min(1, loudest)
}

const tagLength = (buffer) => {
  if (buffer.length < 10 || lettersAt(buffer, 0, 3) !== 'ID3') return 0
  // Seven bits to a byte
  const size = (buffer[6] << 21) | (buffer[7] << 14) | (buffer[8] << 7) | buffer[9]
  return 10 + size + (buffer[5] & 0x10 ? 10 : 0)
}

/**
 * @param {Uint8Array} buffer
 * @returns {{ seconds: number, loudness: number[] } | null} One loudness for each frame, about 26
 *   milliseconds of sound. Null when the file is not an MP3 from start to end.
 */
export const readMp3 = (buffer) => {
  const start = tagLength(buffer)
  let at = start
  let covered = 0
  let seconds = 0
  const loudness = []

  while (at + 4 <= buffer.length) {
    if (!loudness.length && at - start > LONGEST_LEAD) return null
    const header = readHeader(buffer, at)
    // One frame proves nothing: the next has to begin where this one ends
    const next = header && at + header.length
    if (!header || (next + 4 <= buffer.length && !readHeader(buffer, next) && lettersAt(buffer, next, next + 3) !== 'TAG')) {
      at += 1
      continue
    }
    const info = lettersAt(buffer, header.sideAt + header.sideLength, header.sideAt + header.sideLength + 4)
    // The first frame often holds facts about the file instead of sound
    if (!(loudness.length === 0 && (info === 'Xing' || info === 'Info'))) {
      loudness.push(loudnessOf(buffer, header))
      seconds += header.samples / header.sampleRate
    }
    covered += header.length
    at = next
  }

  if (loudness.length < 2 || covered / Math.max(1, buffer.length - start) < LEAST_SHARE) return null
  return { seconds, loudness }
}

const LETTERS = '0123456789abcdefghijklmnopqrstuvwxyz'

/**
 * A song's loudness as a short text, a character for each bar: 0 for silence, z for its loudest.
 * @param {number[]} loudness From readMp3().
 * @param {number} bars
 */
export const waveOf = (loudness, bars) => {
  const heights = Array.from({ length: bars }, (_, bar) => {
    const from = Math.floor((bar * loudness.length) / bars)
    const part = loudness.slice(from, Math.max(from + 1, Math.floor(((bar + 1) * loudness.length) / bars)))
    return part.reduce((total, value) => total + value, 0) / part.length
  })
  const sorted = heights.toSorted((a, b) => a - b)
  const quiet = sorted[Math.floor(sorted.length * 0.02)]
  const loud = Math.max(sorted[Math.floor(sorted.length * 0.98)], quiet + 1e-6)
  return heights.map((height) => LETTERS[Math.round(Math.min(1, Math.max(0, (height - quiet) / (loud - quiet))) * 35)]).join('')
}
