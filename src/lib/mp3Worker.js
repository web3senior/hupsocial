/**
 * @file lib/mp3Worker.js
 * @description Makes an MP3 beside the page instead of in it. lib/mp3Encode.js runs it, and hands it the sound
 * part by part: `parts` has the next samples of each channel, or is null after the last ones. Every message is
 * answered with the bytes that are ready by then.
 */

import { Mp3Encoder } from '@breezystack/lamejs'

const toSamples = (values) => Int16Array.from(values, (value) => Math.round(Math.min(1, Math.max(-1, value)) * 32_767))

let encoder = null

self.onmessage = ({ data: { parts, sampleRate, kbps } }) => {
  encoder ??= new Mp3Encoder(parts.length, sampleRate, kbps)
  self.postMessage(parts ? encoder.encodeBuffer(...parts.map(toSamples)) : encoder.flush())
}
