/**
 * @file lib/mp3Encode.js
 * @description Makes MP3s in the browser, of somebody's voice or of a song in another format.
 */

const RATE = 48_000
// What the worker gets at a time. A song as a whole would be in the memory twice
const PART_SECONDS = 2

/** @param {ArrayBuffer} bytes Any sound the browser can play. They are gone after this. */
export const openSound = (bytes) => new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes)

/** Surround sound as two channels. Taking the first two alone would lose the voice. */
const toStereo = (sound) => {
  const mixer = new OfflineAudioContext(2, sound.length, sound.sampleRate)
  const source = new AudioBufferSourceNode(mixer, { buffer: sound })
  source.connect(mixer.destination)
  source.start()
  return mixer.startRendering()
}

/**
 * @param {AudioBuffer} sound As openSound gives it.
 * @param {Object} options
 * @param {number} options.kbps
 * @param {boolean} [options.mono] Only its first channel.
 * @param {number} [options.from] In seconds.
 * @param {number} [options.seconds] How much of it.
 * @param {(share: number) => void} [options.onProgress] 0 to 1.
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<Blob>}
 */
export const encodeMp3 = async (sound, { kbps, mono = false, from = 0, seconds = sound.duration, onProgress, signal }) => {
  const source = mono || sound.numberOfChannels <= 2 ? sound : await toStereo(sound)
  const { sampleRate } = source
  const channels = Array.from({ length: mono ? 1 : source.numberOfChannels }, (_, channel) => source.getChannelData(channel))
  const start = Math.floor(from * sampleRate)
  const end = Math.min(source.length, start + Math.ceil(seconds * sampleRate))

  const worker = new Worker(new URL('./mp3Worker.js', import.meta.url), { type: 'module' })
  const encode = (parts) =>
    new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data)
      worker.onerror = () => reject(new Error('That could not be made into an MP3. Check your connection and try again.'))
      worker.postMessage({ parts, sampleRate, kbps }, parts ? parts.map(({ buffer }) => buffer) : [])
    })

  const pieces = []
  try {
    for (let at = start; at < end; at += PART_SECONDS * sampleRate) {
      onProgress?.((at - start) / (end - start))
      pieces.push(await encode(channels.map((channel) => channel.slice(at, Math.min(end, at + PART_SECONDS * sampleRate)))))
      signal?.throwIfAborted()
    }
    pieces.push(await encode(null))
  } finally {
    worker.terminate()
  }
  return new Blob(pieces, { type: 'audio/mpeg' })
}
