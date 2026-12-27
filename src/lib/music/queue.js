/**
 * @file lib/music/queue.js
 * @description What plays and in which order. `songs` is the list as it was started, `order` the order
 * its songs play in, as places in `songs`, and `at` where in that order the music is. Every function
 * here gives back a new queue.
 */

export const EMPTY_QUEUE = Object.freeze({ songs: [], order: [], at: 0 })

const inOrder = (songs) => songs.map((_, place) => place)

const mixed = (items) => {
  const result = [...items]
  for (let last = result.length - 1; last > 0; last -= 1) {
    const other = Math.floor(Math.random() * (last + 1))
    ;[result[last], result[other]] = [result[other], result[last]]
  }
  return result
}

/** The song that plays, or null. */
export const currentSong = ({ songs, order, at }) => songs[order[at]] ?? null

/** The songs after it, each with a `key` of its own: a song can be in the queue twice. */
export const comingSongs = ({ songs, order, at }) => order.slice(at + 1).map((place) => ({ key: place, song: songs[place] }))

/** Everything else in a random order, after the song that plays. */
export const shuffleQueue = (queue) => {
  const { songs, order, at } = queue
  if (!songs.length) return queue
  return { songs, order: [order[at], ...mixed(order.filter((_, index) => index !== at))], at: 0 }
}

/** Back to the order of the list. */
export const straightenQueue = (queue) => {
  const { songs, order, at } = queue
  return songs.length ? { songs, order: inOrder(songs), at: order[at] } : queue
}

/**
 * @param {Object[]} songs
 * @param {{ first?: number, shuffle?: boolean }} [options] `first`: the id of the song to begin with.
 */
export const startQueue = (songs, { first, shuffle = false } = {}) => {
  const queue = { songs, order: inOrder(songs), at: Math.max(0, songs.findIndex(({ id }) => id === first)) }
  return shuffle ? shuffleQueue(queue) : queue
}

/** Puts a song right after the one that plays, or at the end. */
export const addToQueue = (queue, song, { next = false } = {}) => {
  const { songs, order, at } = queue
  if (!songs.length) return startQueue([song])
  const place = next ? order[at] + 1 : songs.length
  const moved = order.map((other) => (other >= place ? other + 1 : other))
  return { songs: songs.toSpliced(place, 0, song), order: moved.toSpliced(next ? at + 1 : moved.length, 0, place), at }
}

/** Takes out a coming song by its `key`. */
export const takeFromQueue = (queue, key) => {
  const { songs, order, at } = queue
  if (order.indexOf(key) <= at) return queue
  return { songs: songs.toSpliced(key, 1), order: order.filter((place) => place !== key).map((place) => (place > key ? place - 1 : place)), at }
}

/** Goes to a coming song by its `key`. */
export const jumpInQueue = (queue, key) => ({ ...queue, at: Math.max(0, queue.order.indexOf(key)) })

/** One song on (1) or back (-1), or null past an end. `around` goes on at the other end. */
export const stepQueue = (queue, by, { around = false } = {}) => {
  const length = queue.order.length
  const at = queue.at + by
  if (at >= 0 && at < length) return { ...queue, at }
  return around && length ? { ...queue, at: (at + length) % length } : null
}
