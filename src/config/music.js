/**
 * @file config/music.js
 * @description What a song, its artist and an album can be, and the limits on making them. Shared by
 * the browser and the server. `brief` is how a choice is described to the music model.
 */

export const ARTIST_NAME_MIN = 2
export const ARTIST_NAME_MAX = 40
export const ARTIST_BIO_MAX = 160
export const SONG_TITLE_MAX = 80
export const SONG_IDEA_MAX = 300
export const SONG_WORDS_MAX = 1500
// Fewer letters than this are no song
export const SONG_WORDS_MIN = 40
export const SONG_SECONDS_MIN = 10
export const ALBUM_TITLE_MAX = 80
// Of an artist, a song or an album
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024

export const ARTISTS_EACH = 3
export const ALBUMS_EACH = 30
export const ALBUM_SONGS_MAX = 30
// Bars in a song's wave
export const WAVE_BARS = 56

// --- Uploads ---

/* A song that was made somewhere else comes to Hup as an MP3. The browser makes one of whatever other
   file it can play (lib/music/songFile.js). */
export const UPLOAD_MAX_BYTES = 30 * 1024 * 1024
export const UPLOAD_SECONDS_MAX = 600
export const UPLOAD_KBPS = 192
// More than ten minutes of studio sound take up. Opening a larger file could end the browser
export const UPLOAD_SOURCE_MAX_BYTES = 200 * 1024 * 1024
// Nothing has to sing them, only people to read them
export const UPLOAD_WORDS_MAX = 5000

// --- Colours ---

/* `glow` is a song's light, `accent` its second colour. They colour the record, the wave and the page of
   a song. Each song gets one by its number, so one artist's songs can be told apart. */
export const LIGHTS = Object.freeze([
  { glow: '#35d2ff', accent: '#e052ff' },
  { glow: '#ff5c9c', accent: '#a56bff' },
  { glow: '#ffb52e', accent: '#ff5c7e' },
  { glow: '#3d72ff', accent: '#8f6bff' },
  { glow: '#ff5a1f', accent: '#ffcb2e' },
  { glow: '#8a5cff', accent: '#4f9dff' },
  { glow: '#ff9a45', accent: '#e0577f' },
])

// --- Music models ---

/* What songs can be made with, the usual one first. `costUsd` is what one song costs Hup, whatever its length,
   and `priceUsd` what its maker pays until the admin sets another price. A new model needs its line here and
   its order in lib/music/studio.js; from the second one on, people pick. */
export const SONG_MODELS = Object.freeze([{ id: 'lyria-4', name: 'Lyria 4', maker: 'Google', costUsd: 0.1, priceUsd: 0.25 }])

/** Undefined for a song that was made elsewhere. */
export const modelById = (id) => SONG_MODELS.find((model) => model.id === id)

// --- Artists ---

export const VOICES = Object.freeze([
  { id: 'female', label: 'Female', brief: 'an adult woman' },
  { id: 'male', label: 'Male', brief: 'an adult man' },
])

export const TONES = Object.freeze([
  { id: 'soft', label: 'Soft', brief: 'soft, breathy and close to the microphone' },
  { id: 'warm', label: 'Warm', brief: 'warm and rounded' },
  { id: 'bright', label: 'Bright', brief: 'bright, clear and high' },
  { id: 'deep', label: 'Deep', brief: 'deep and calm' },
  { id: 'raspy', label: 'Raspy', brief: 'raspy, with grit' },
  { id: 'powerful', label: 'Powerful', brief: 'powerful, with long held notes' },
])

export const STYLES = Object.freeze([
  { id: 'pop', label: 'Pop', brief: 'modern pop with polished drums, synths and a big chorus' },
  { id: 'electronic', label: 'Electronic', brief: 'electronic pop with analog pads, round sub bass and programmed drums' },
  { id: 'house', label: 'House', brief: 'house music with a four-on-the-floor kick, deep bass and piano stabs' },
  { id: 'hiphop', label: 'Hip-hop', brief: 'hip-hop with a heavy beat, deep bass and rapped verses' },
  { id: 'rnb', label: 'R&B', brief: 'smooth R&B with electric piano, slow drums and rich harmonies' },
  { id: 'rock', label: 'Rock', brief: 'rock with electric guitars, bass guitar and live drums' },
  { id: 'folk', label: 'Folk', brief: 'acoustic folk with fingerpicked guitar and light strings' },
  { id: 'jazz', label: 'Jazz', brief: 'jazz with upright bass, brushed drums, piano and a muted trumpet' },
  { id: 'lofi', label: 'Lo-fi', brief: 'lo-fi with dusty drums, mellow keys and tape noise' },
  { id: 'latin', label: 'Latin', brief: 'Latin pop with percussion, nylon guitar and a dancing bass' },
  { id: 'afrobeats', label: 'Afrobeats', brief: 'Afrobeats with log drums, shakers and bright guitar lines' },
  { id: 'cinematic', label: 'Cinematic', brief: 'cinematic music with a string orchestra, piano and wide drums' },
])

export const styleById = (id) => STYLES.find((style) => style.id === id) ?? STYLES[0]

/** How an artist sounds, in a few words: "Pop, soft female voice". */
export const soundOf = ({ style, tone, voice }) => {
  const labelOf = (choices, id) => choices.find((choice) => choice.id === id)?.label.toLowerCase() ?? ''
  return `${styleById(style).label}, ${labelOf(TONES, tone)} ${labelOf(VOICES, voice)} voice`
}

/** The same for listeners. The voice is that of songs made with AI, so an artist without any has none. */
export const heardAs = (artist) => (artist.ai ? soundOf(artist) : styleById(artist.style).label)

// --- Languages ---

/* Google names the first eight as sung well. The others are sung too, but words can come out wrong,
   which the form says. */
export const SONG_LANGUAGES = Object.freeze([
  { id: 'en', label: 'English', name: 'English', sure: true },
  { id: 'fr', label: 'Français', name: 'French', sure: true },
  { id: 'de', label: 'Deutsch', name: 'German', sure: true },
  { id: 'hi', label: 'हिन्दी', name: 'Hindi', sure: true },
  { id: 'ja', label: '日本語', name: 'Japanese', sure: true },
  { id: 'ko', label: '한국어', name: 'Korean', sure: true },
  { id: 'pt', label: 'Português', name: 'Portuguese', sure: true },
  { id: 'es', label: 'Español', name: 'Spanish', sure: true },
  { id: 'ar', label: 'العربية', name: 'Arabic' },
  { id: 'zh', label: '中文', name: 'Mandarin Chinese' },
  { id: 'nl', label: 'Nederlands', name: 'Dutch' },
  { id: 'id', label: 'Bahasa Indonesia', name: 'Indonesian' },
  { id: 'it', label: 'Italiano', name: 'Italian' },
  { id: 'fa', label: 'فارسی', name: 'Persian' },
  { id: 'pl', label: 'Polski', name: 'Polish' },
  { id: 'ru', label: 'Русский', name: 'Russian' },
  { id: 'tr', label: 'Türkçe', name: 'Turkish' },
  { id: 'uk', label: 'Українська', name: 'Ukrainian' },
])
export const languageById = (id) => SONG_LANGUAGES.find((language) => language.id === id) ?? SONG_LANGUAGES[0]

// --- What the admin sets ---

/* Who may make and upload songs. Whoever makes one pays for it, the admin too. */
export const MUSIC_DOORS = Object.freeze([
  { id: 'off', label: 'Nobody' },
  { id: 'admin', label: 'Only the admin wallet' },
  { id: 'everyone', label: 'Everyone' },
])

/* `total` is how many songs all of Hup can make on one day, and `uploads` how many songs from elsewhere one
   person can have here. */
export const MUSIC_DEFAULTS = Object.freeze({ door: 'everyone', total: 200, uploads: 50 })
export const MUSIC_LIMITS = Object.freeze({ total: 5000, uploads: 1000 })

/* What a song can be sold for, in dollars. */
export const SONG_PRICE_MIN = 0.01
export const SONG_PRICE_MAX = 100

// --- Addresses ---

export const MUSIC_PATH = '/music'
export const songPath = (id) => `${MUSIC_PATH}/songs/${id}`
export const artistPath = (id) => `${MUSIC_PATH}/artists/${id}`
export const albumPath = (id) => `${MUSIC_PATH}/albums/${id}`
