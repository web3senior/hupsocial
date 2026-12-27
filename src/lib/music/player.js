/**
 * @file lib/music/player.js
 * @description Hup's music player: one sound for the whole app, so a song goes on while people move
 * around. What it is doing is in stores/useMusicStore, which only this file changes. Everything that
 * starts a song has to be called from a press: browsers let no sound start otherwise.
 */

import { endSound, startSound } from '@/lib/soundTurn'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import { coverOf } from './cover'
import { useMusicStore } from '@/stores/useMusicStore'
import { addToQueue, currentSong, EMPTY_QUEUE, jumpInQueue, shuffleQueue, startQueue, stepQueue, straightenQueue, takeFromQueue } from './queue'

// Further into a song than this, "back" starts it over
const START_OVER_SECONDS = 3
// A song counts as played after this long, or half of a shorter one
const PLAYED_SECONDS = 30
// More than this between two looks at the clock is a jump, not listening
const JUMP_SECONDS = 3
// How long it says that a song could not be played before the next one is tried
const SKIP_MS = 2500
// Songs in a row that would not load: the connection is gone, not the songs
const GIVE_UP_AFTER = 3
const COVER_PIXELS = 512

const LOCK_SCREEN = Object.freeze({
  play: () => resume(),
  pause: () => pause(),
  stop: () => closePlayer(),
  nexttrack: () => goNext(),
  previoustrack: () => goBack(),
  seekto: ({ seekTime }) => moveTo(seekTime),
})

const read = useMusicStore.getState
const show = useMusicStore.setState

let audio = null
// The id of the song that is in it
let loaded = null
// Heard of that song so far, and where its clock stood last
let heard = { seconds: 0, at: 0, counted: false }
let failures = 0
let skipping = null
// While a hand is on the record: whether the song goes on when it lets go
let held = null
// Paused for something short, which brings it back
let isBrief = false

const secondsOf = (song) => (Number.isFinite(audio?.duration) && audio.duration > 0 ? audio.duration : song.seconds)

// --- The sound ---

const onPlaying = () => {
  failures = 0
  show({ state: 'playing' })
  tellLockScreen()
}

const onPause = () => {
  // At its end a song pauses too, just before the next one starts
  if (held || audio.ended) return
  endSound('music')
  show((now) => ({ state: now.state === 'failed' ? 'failed' : 'paused' }))
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'
}

const onTime = () => {
  if (held || audio.seeking || !loaded) return
  const { currentTime } = audio
  const song = currentSong(read().queue)
  const step = currentTime - heard.at
  heard.at = currentTime
  if (step > 0 && step < JUMP_SECONDS) heard.seconds += step
  show({ time: currentTime })
  if (!heard.counted && heard.seconds >= Math.min(PLAYED_SECONDS, song.seconds / 2)) {
    heard.counted = true
    fetch(`/api/v1/music/songs/${song.id}/plays`, { method: 'POST', keepalive: true }).catch(() => {})
  }
}

const onEnded = () => {
  heard = { seconds: 0, at: 0, counted: false }
  if (read().repeat === 'one') begin()
  else if (!go(1)) rest()
}

const onError = () => {
  // Closing the player empties it, which is no error
  if (!loaded) return
  loaded = null
  endSound('music')
  show({ state: 'failed' })
  failures += 1
  if (failures < GIVE_UP_AFTER && navigator.onLine) skipping = setTimeout(() => go(1), SKIP_MS)
}

// A video or a recording on the page starts to sound: the music gives way
const giveWay = ({ target }) => {
  if (target === audio || target.paused || target.muted || !target.volume) return
  if (!audio.paused) audio.pause()
}

const getAudio = () => {
  if (audio) return audio
  audio = new Audio()
  audio.volume = read().volume
  audio.muted = read().muted
  audio.addEventListener('playing', onPlaying)
  audio.addEventListener('waiting', () => !held && !audio.paused && show({ state: 'loading' }))
  audio.addEventListener('pause', onPause)
  audio.addEventListener('timeupdate', onTime)
  audio.addEventListener('ended', onEnded)
  audio.addEventListener('error', onError)
  document.addEventListener('play', giveWay, true)
  document.addEventListener('volumechange', giveWay, true)
  return audio
}

const takeTurn = () => {
  startSound('music', {
    pause: ({ brief = false } = {}) => {
      isBrief = brief
      audio.pause()
    },
    resume: () => isBrief && begin(),
  })
  document.querySelectorAll('video, audio').forEach((other) => {
    if (!other.paused && !other.muted && other.volume > 0) other.pause()
  })
}

/** Plays the song that is on, from where it was. */
const begin = () => {
  const song = currentSong(read().queue)
  if (!song) return
  const sound = getAudio()
  clearTimeout(skipping)
  isBrief = false
  if (loaded !== song.id) {
    loaded = song.id
    heard = { seconds: 0, at: 0, counted: false }
    sound.src = song.audio
    show({ time: 0 })
  }
  show({ state: sound.readyState > HTMLMediaElement.HAVE_CURRENT_DATA ? 'playing' : 'loading' })
  takeTurn()
  sound.play().catch((error) => {
    // Without a press the browser refuses. Other errors are told by the element itself
    if (error.name === 'NotAllowedError') show({ state: 'paused' })
  })
}

/** Goes some songs on or back. False when there is none. */
const go = (by) => {
  const { queue, repeat } = read()
  const next = stepQueue(queue, by, { around: repeat === 'all' })
  if (!next) return false
  show({ queue: next, time: 0 })
  // The same song again, when it is the only one
  if (currentSong(next).id === loaded) audio.currentTime = 0
  begin()
  return true
}

/** The last song is over: it lies ready to be played again. */
const rest = () => {
  endSound('music')
  audio.currentTime = 0
  show({ state: 'paused', time: 0 })
}

const moveTo = (seconds) => {
  const song = currentSong(read().queue)
  if (!song) return
  const time = Math.min(Math.max(0, seconds), secondsOf(song))
  // Not on its way yet: it starts over there
  if (loaded === song.id) audio.currentTime = time
  heard.at = time
  show({ time })
  tellPosition()
}

// --- The lock screen ---

const tellPosition = () => {
  if (!('mediaSession' in navigator) || !Number.isFinite(audio.duration)) return
  navigator.mediaSession.setPositionState?.({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1 })
}

const tellLockScreen = () => {
  if (!('mediaSession' in navigator)) return
  const song = currentSong(read().queue)
  const cover = resolveStorageImageUrl(coverOf(song), { width: COVER_PIXELS, still: true })
  navigator.mediaSession.metadata = new MediaMetadata({
    title: song.title,
    artist: song.artist.name,
    album: song.album?.title ?? 'Hup Music',
    artwork: cover ? [{ src: new URL(cover, window.location.origin).href, sizes: `${COVER_PIXELS}x${COVER_PIXELS}` }] : [],
  })
  Object.entries(LOCK_SCREEN).forEach(([action, handler]) => {
    try {
      navigator.mediaSession.setActionHandler(action, handler)
    } catch {
      // This browser has no such button
    }
  })
  navigator.mediaSession.playbackState = 'playing'
  tellPosition()
}

const leaveLockScreen = () => {
  if (!('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = null
  navigator.mediaSession.playbackState = 'none'
  Object.keys(LOCK_SCREEN).forEach((action) => {
    try {
      navigator.mediaSession.setActionHandler(action, null)
    } catch {
      // This browser has no such button
    }
  })
}

// --- What people do ---

/**
 * Starts a list of songs.
 * @param {Object[]} songs As the server lists them.
 * @param {{ first?: number, shuffle?: boolean }} [options] `first`: the id of the song to begin with.
 *   `shuffle` turns it on; without it, it stays as the listener has it.
 */
export const playSongs = (songs, { first, shuffle = read().shuffle } = {}) => {
  if (!songs.length) return
  failures = 0
  const start = first ?? (shuffle ? songs[Math.floor(Math.random() * songs.length)].id : songs[0].id)
  const queue = startQueue(songs, { first: start, shuffle })
  if (loaded === currentSong(queue).id && audio) audio.currentTime = 0
  show({ queue, shuffle, time: 0 })
  begin()
}

/** A press on a song: it plays, with the list it is in, or pauses when it was playing. */
export const pressSong = (song, songs = [song]) => {
  const { queue, state } = read()
  if (currentSong(queue)?.id !== song.id) playSongs(songs, { first: song.id })
  else if (state === 'playing' || state === 'loading') pause()
  else resume()
}

export const pause = () => {
  clearTimeout(skipping)
  isBrief = false
  if (!audio) return
  // Pressed again before it began: there is nothing to pause yet, only to say
  if (audio.paused) show({ state: 'paused' })
  audio.pause()
}

export const resume = () => {
  failures = 0
  begin()
}

export const goNext = () => go(1)

export const goBack = () => {
  if (audio?.currentTime > START_OVER_SECONDS || !go(-1)) moveTo(0)
}

/** @param {number} progress 0 to 1 */
export const seek = (progress) => {
  const song = currentSong(read().queue)
  if (song) moveTo(progress * secondsOf(song))
}

/** Keeps the song at one place while a hand moves it. */
export const hold = (progress) => {
  if (!audio) return
  held ??= { goOn: !audio.paused }
  audio.pause()
  show({ time: progress * secondsOf(currentSong(read().queue)) })
}

export const letGo = (progress) => {
  if (!held) return
  const { goOn } = held
  held = null
  seek(progress)
  if (goOn) begin()
}

/** Where the song is at this very moment, 0 to 1. */
export const readProgress = () => {
  const song = currentSong(read().queue)
  if (!song) return 0
  const time = loaded === song.id && !held ? audio.currentTime : read().time
  return Math.min(1, time / secondsOf(song))
}

export const setVolume = (volume) => {
  const muted = volume === 0
  if (audio) {
    audio.volume = volume
    audio.muted = muted
  }
  show({ volume, muted })
}

export const toggleMuted = () => {
  const muted = !read().muted
  // The sound comes back at a level that can be heard
  const volume = read().volume || 0.5
  if (audio) {
    audio.volume = volume
    audio.muted = muted
  }
  show({ muted, volume })
}

export const toggleShuffle = () =>
  show(({ queue, shuffle }) => ({ shuffle: !shuffle, queue: shuffle ? straightenQueue(queue) : shuffleQueue(queue) }))

const AFTER_REPEAT = Object.freeze({ off: 'all', all: 'one', one: 'off' })
export const changeRepeat = () => show(({ repeat }) => ({ repeat: AFTER_REPEAT[repeat] }))

/** Puts a song in the queue. With nothing in the player it plays at once, and this gives false. */
export const queueSong = (song, { next = false } = {}) => {
  const isEmpty = !currentSong(read().queue)
  if (isEmpty) playSongs([song])
  else show(({ queue }) => ({ queue: addToQueue(queue, song, { next }) }))
  return !isEmpty
}

export const unqueueSong = (key) => show(({ queue }) => ({ queue: takeFromQueue(queue, key) }))

export const jumpToSong = (key) => {
  failures = 0
  show(({ queue }) => ({ queue: jumpInQueue(queue, key), time: 0 }))
  if (currentSong(read().queue).id === loaded) audio.currentTime = 0
  begin()
}

/** What changed about a song in the queue, such as its title or its likes. */
export const updateQueuedSong = (id, changes) =>
  show(({ queue }) => ({ queue: { ...queue, songs: queue.songs.map((song) => (song.id === id ? { ...song, ...changes } : song)) } }))

export const openPlayer = () => show({ isOpen: true })
export const shutPlayer = () => show({ isOpen: false })
/** @param {'words' | 'next'} view What the big player shows beside the record. */
export const showInPlayer = (view) => show({ view })

/** Stops the music and puts the player away. */
export const closePlayer = () => {
  clearTimeout(skipping)
  loaded = null
  held = null
  isBrief = false
  if (audio) {
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
  }
  endSound('music')
  leaveLockScreen()
  show({ queue: EMPTY_QUEUE, state: 'paused', time: 0, isOpen: false })
}
