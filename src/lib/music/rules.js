/**
 * @file lib/music/rules.js
 * @description What an artist, a song and an album may be made of. Kept free of server imports, so the
 * forms check exactly what the API will.
 */

import {
  ALBUM_SONGS_MAX,
  ALBUM_TITLE_MAX,
  ARTIST_BIO_MAX,
  ARTIST_NAME_MAX,
  ARTIST_NAME_MIN,
  SONG_IDEA_MAX,
  SONG_LANGUAGES,
  SONG_MODELS,
  SONG_SECONDS_MIN,
  SONG_TITLE_MAX,
  SONG_WORDS_MAX,
  SONG_WORDS_MIN,
  STYLES,
  TONES,
  UPLOAD_SECONDS_MAX,
  UPLOAD_WORDS_MAX,
  VOICES,
} from '@/config/music'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { cleanText } from '@/lib/apps'

/** Letters as people count them, so an accent or an emoji is one. */
const lengthOf = (text) => Array.from(text).length
const known = (choices, id) => choices.some((choice) => choice.id === id)
const clean = (value, options) => cleanText(typeof value === 'string' ? value.normalize('NFC') : '', options)

// What an upload hands back (lib/ipfs.js)
const UPLOADED_PICTURE = /^ipfs:\/\/[a-z\d]+$/i
// Addresses that begin like this belong to the networks themselves, or to nobody
const NOBODYS = /^0x0{30}/

const result = (values, problems) => ({ values, problems: Object.keys(problems).length ? problems : null })

/** A picture that was uploaded, or null for none. */
const pictureOf = (raw, problems) => {
  const picture = typeof raw?.picture === 'string' && raw.picture ? raw.picture : null
  if (picture && !UPLOADED_PICTURE.test(picture)) problems.picture = 'Upload the picture again.'
  return picture
}

/** The wallet an artist gets its tips in, or null when its maker gets them. */
const tipWalletOf = (raw, problems) => {
  const wallet = normalizeAddress(raw?.wallet)
  if (wallet !== null && (!isEvmAddress(wallet) || NOBODYS.test(wallet))) problems.wallet = 'Enter the address of a wallet.'
  return wallet
}

/**
 * Reads a filled-in artist form and says what is wrong with it.
 * @returns {{ values: object, problems: Record<string, string>|null }}
 */
export const checkArtist = (raw) => {
  const problems = {}
  const values = {
    name: clean(raw?.name),
    bio: clean(raw?.bio),
    picture: pictureOf(raw, problems),
    voice: raw?.voice,
    tone: raw?.tone,
    style: raw?.style,
    wallet: tipWalletOf(raw, problems),
  }
  const length = lengthOf(values.name)
  if (length < ARTIST_NAME_MIN) problems.name = 'Give your artist a name.'
  else if (length > ARTIST_NAME_MAX) problems.name = `Keep the name to ${ARTIST_NAME_MAX} letters.`
  // A name of signs alone cannot be searched for or read out
  else if (!/[\p{L}\p{N}]/u.test(values.name)) problems.name = 'The name needs letters or numbers.'
  if (lengthOf(values.bio) > ARTIST_BIO_MAX) problems.bio = `Keep this to ${ARTIST_BIO_MAX} letters.`
  if (!known(VOICES, values.voice)) problems.voice = 'Pick a voice.'
  if (!known(TONES, values.tone)) problems.tone = 'Pick how the voice sounds.'
  if (!known(STYLES, values.style)) problems.style = 'Pick a style.'
  return result(values, problems)
}

/** What a song should be about, before it has words. */
export const checkIdea = (raw) => {
  const values = {
    idea: clean(raw?.idea),
    language: known(SONG_LANGUAGES, raw?.language) ? raw.language : SONG_LANGUAGES[0].id,
  }
  const problems = {}
  if (!values.idea) problems.idea = 'Say in a few words what the song is about.'
  else if (lengthOf(values.idea) > SONG_IDEA_MAX) problems.idea = `Keep this to ${SONG_IDEA_MAX} letters.`
  return result(values, problems)
}

/** A title, and the language of the words, which every song has. */
const nameSong = (raw) => {
  const values = { title: clean(raw?.title), language: raw?.language }
  const problems = {}
  if (!values.title) problems.title = 'Give the song a title.'
  else if (lengthOf(values.title) > SONG_TITLE_MAX) problems.title = `Keep the title to ${SONG_TITLE_MAX} letters.`
  if (!known(SONG_LANGUAGES, values.language)) problems.language = 'Pick a language.'
  return { values, problems }
}

const tooLong = (length, most) => `That is ${length - most} ${length - most === 1 ? 'letter' : 'letters'} too long for one song.`

/** The words Hup is to sing, or null for a song without singing. */
const checkSungSong = (raw) => {
  const { values, problems } = nameSong(raw)
  values.words = raw?.words === null ? null : clean(raw?.words, { multiline: true })
  if (values.words !== null) {
    const length = lengthOf(values.words)
    if (length < SONG_WORDS_MIN) problems.words = 'Write a few more lines to sing.'
    else if (length > SONG_WORDS_MAX) problems.words = tooLong(length, SONG_WORDS_MAX)
  }
  return { values, problems }
}

/** Reads a filled-in form for a song to be made. */
export const checkSong = (raw) => {
  const { values, problems } = checkSungSong(raw)
  values.model = raw?.model ?? SONG_MODELS[0].id
  if (!known(SONG_MODELS, values.model)) problems.model = 'Pick a music model.'
  return result(values, problems)
}

/** A song that was made elsewhere: `words` is null when nobody wrote them down. */
const checkOwnSong = (raw) => {
  const { values, problems } = nameSong(raw)
  values.words = clean(raw?.words, { multiline: true }) || null
  const length = values.words ? lengthOf(values.words) : 0
  if (length > UPLOAD_WORDS_MAX) problems.words = tooLong(length, UPLOAD_WORDS_MAX)
  // Only a clear no takes the sign away that it was made with AI
  values.ai = raw?.ai !== false
  return { values, problems }
}

/** Reads a filled-in form for a song to be uploaded. The file itself is looked at on its own. */
export const checkUpload = (raw) => {
  const { values, problems } = checkOwnSong(raw)
  if (raw?.rights !== true) problems.rights = 'Tick this first. Hup only takes songs you can publish.'
  return result(values, problems)
}

/** What is wrong with the length of a song from elsewhere, or undefined. An MP3 is a little longer than what it was made from. */
export const lengthProblem = (seconds) => {
  if (seconds < SONG_SECONDS_MIN) return `That is too short. A song has at least ${SONG_SECONDS_MIN} seconds.`
  if (seconds > UPLOAD_SECONDS_MAX + 1) return `That is too long. A song can have up to ${UPLOAD_SECONDS_MAX / 60} minutes.`
}

/** What is wrong with the name of an album, or undefined. */
const albumTitleProblem = (title) => {
  if (!title) return 'Give the album a name.'
  if (lengthOf(title) > ALBUM_TITLE_MAX) return `Keep the name to ${ALBUM_TITLE_MAX} letters.`
}

/**
 * Reads what a finished song is changed to. `album` is null for none, the number of one, or
 * `{ title }` for a new one.
 * @param {{ model: string | null }} was The song so far. Without a model it was made elsewhere.
 */
export const checkSongChange = (raw, { model }) => {
  const song = model ? checkSungSong(raw) : checkOwnSong(raw)
  const problems = { ...song.problems }
  const values = { ...song.values, picture: pictureOf(raw, problems), album: null }
  if (Number.isSafeInteger(raw?.album) && raw.album > 0) values.album = raw.album
  else if (raw?.album) {
    values.album = { title: clean(raw.album.title) }
    const problem = albumTitleProblem(values.album.title)
    if (problem) problems.albumTitle = problem
  }
  return result(values, problems)
}

/** Reads a filled-in album form. `songs` are the numbers of its songs, in their order. */
export const checkAlbum = (raw) => {
  const problems = {}
  const values = {
    title: clean(raw?.title),
    picture: pictureOf(raw, problems),
    songs: [...new Set(Array.isArray(raw?.songs) ? raw.songs : [])].filter((id) => Number.isSafeInteger(id) && id > 0),
  }
  const problem = albumTitleProblem(values.title)
  if (problem) problems.title = problem
  if (values.songs.length > ALBUM_SONGS_MAX) problems.songs = `An album has room for ${ALBUM_SONGS_MAX} songs.`
  return result(values, problems)
}
