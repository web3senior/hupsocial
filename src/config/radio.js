/**
 * @file config/radio.js
 * @description Hup Radio: the dial, what a frequency costs, and what a station may hold.
 *
 * Frequencies are stored as whole tenths of a megahertz (880 is 88.0 FM) so they are exact
 * integers everywhere: SQL keys, URLs and the range input that draws the dial. Offchain for now;
 * a frequency becomes an LSP8/ERC721 token once the idea has proved itself.
 */

// --- Dial ---

export const RADIO_FREQ_MIN = 10
export const RADIO_FREQ_MAX = 1080
// 0.1 MHz, the same spacing as an FM receiver's fine tuning, which gives 1,071 frequencies (1.0–108.0)
export const RADIO_FREQ_STEP = 1
export const RADIO_FREQ_COUNT = (RADIO_FREQ_MAX - RADIO_FREQ_MIN) / RADIO_FREQ_STEP + 1

// --- Ownership ---

// Every frequency costs the same, paid once a year in any supported network's native coin
export const RADIO_PRICE_USD = 25
export const RADIO_TERM_SECONDS = 365 * 24 * 60 * 60
// After the year runs out, only the owner may renew for this long; then anyone can buy it
export const RADIO_GRACE_SECONDS = 7 * 24 * 60 * 60
// How long a price quote holds the frequency for one buyer
export const RADIO_QUOTE_TTL_SECONDS = 15 * 60

// --- Station ---

export const RADIO_NAME_MAX = 40
export const RADIO_DESCRIPTION_MAX = 200
export const RADIO_TRACK_TITLE_MAX = 80
export const RADIO_TRACK_MAX_BYTES = 50 * 1024 * 1024
export const RADIO_STATION_MAX_BYTES = 500 * 1024 * 1024
export const RADIO_STATION_MAX_TRACKS = 100
export const RADIO_AUDIO_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/x-m4a', 'audio/ogg', 'audio/webm', 'audio/wav', 'audio/x-wav', 'audio/flac']
export const RADIO_AUDIO_ACCEPT = [...RADIO_AUDIO_TYPES, '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.flac'].join(',')

// Station logo and per-track cover art, shown on the radio's screen
export const RADIO_IMAGE_MAX_BYTES = 2 * 1024 * 1024
export const RADIO_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const RADIO_IMAGE_ACCEPT = RADIO_IMAGE_TYPES.join(',')

// --- Speech ---

// An owner's typed script read aloud by one of Hup's voices (lib/radio/speech.js), added as a track
export const RADIO_SPEECH_MAX_CHARS = 3000
// What an owner may have read in a day, in characters: Hup pays for them, about $0.60 for this many
export const RADIO_SPEECH_CHARS_PER_DAY = 15_000

// --- Tips ---

export const RADIO_TIP_PRESETS_USD = [1, 2, 5, 10]
export const RADIO_TIP_MESSAGE_MAX = 140
// A transfer older than this cannot be recorded as a tip: it was sent for something else
export const RADIO_TIP_MAX_AGE_SECONDS = 24 * 60 * 60
