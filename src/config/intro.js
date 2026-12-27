/**
 * @file config/intro.js
 * @description Talking intros on profile pages: how long one may be, who can read it aloud, and how
 * its hologram can look. Shared by the editor, the profile page and the server.
 */

export const INTRO_MAX_SECONDS = 20
export const INTRO_MAX_LENGTH = 500

// --- Voices ---

// The person's own recording
export const OWN_VOICE = 'own'
// Nothing recorded: the device of whoever listens reads the text
export const DEVICE_VOICE = 'device'

/* Hup's reading voices, offered once they are installed on the server (lib/speechEngine.js). Every
   Piper voice has a licence of its own, and some forbid commercial use: one belongs here only when
   its model card says otherwise. These were trained on public-domain recordings alone. */
export const INTRO_VOICES = [
  { id: 'en_US-kristin-medium', name: 'Kristin', language: 'en' },
  { id: 'en_US-norman-medium', name: 'Norman', language: 'en' },
  { id: 'en_US-john-medium', name: 'John', language: 'en' },
]

// 20 seconds come to about 160 KB at this rate
export const INTRO_RECORDING_KBPS = 64
export const INTRO_RECORDING_MAX_BYTES = 400_000

// --- Looks ---

export const INTRO_LIGHTS = [
  { id: 'mint', name: 'Mint', value: '#74efc4' },
  { id: 'sky', name: 'Sky', value: '#79cdfd' },
  { id: 'violet', name: 'Violet', value: '#b9a2ff' },
  { id: 'rose', name: 'Rose', value: '#ff9dbf' },
  { id: 'amber', name: 'Amber', value: '#ffc766' },
]
// The colour Premium members give their profile, as the light
export const ACCENT_LIGHT = 'accent'

export const INTRO_BASES = [
  { id: 'stone', name: 'Stone' },
  { id: 'night', name: 'Night' },
  { id: 'gold', name: 'Gold', premium: true },
]

/**
 * The colour of a hologram, for CSS. A profile colour may be too dark to shine, so it is lifted.
 * @param {string} light One of INTRO_LIGHTS, or ACCENT_LIGHT.
 * @param {string|null} [accent] The profile's own colour.
 */
export const introLight = (light, accent) => {
  if (light === ACCENT_LIGHT && accent) return `oklch(from ${accent} max(l, 0.8) c h)`
  return (INTRO_LIGHTS.find(({ id }) => id === light) ?? INTRO_LIGHTS[0]).value
}
