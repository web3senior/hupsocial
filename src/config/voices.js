/**
 * @file config/voices.js
 * @description Hup's own reading voices, for talking intros and for Hup Radio. People use them for free
 * and Hup pays for every letter (lib/speechEngine.js), about $0.04 for a thousand. Every voice reads
 * whatever language the text is in.
 */

/** @type {ReadonlyArray<{ id: string, name: string, sound: string }>} */
export const HUP_VOICES = Object.freeze([
  { id: 'brian', name: 'Brian', sound: 'deep, male' },
  { id: 'sarah', name: 'Sarah', sound: 'calm, female' },
  { id: 'george', name: 'George', sound: 'warm, British, male' },
  { id: 'jessica', name: 'Jessica', sound: 'bright, female' },
  { id: 'liam', name: 'Liam', sound: 'lively, male' },
  { id: 'alice', name: 'Alice', sound: 'clear, British, female' },
])

// The most characters Hup pays for in a day, everyone together: about $4 for each of the two.
// Counted apart, so that neither can use up what the other has left
export const VOICE_CHARACTERS_A_DAY = Object.freeze({ intro: 100_000, radio: 100_000 })
