/**
 * @file lib/soundTurn.js
 * @description One sound at a time. Players that go on by themselves (the radio, the music player)
 * tell when they start and how to pause them: starting one pauses the others. Something short, like a
 * talking intro, pauses them only while it lasts.
 */

const playing = new Map()
// The short sound that lasts now: how to end it, and what waits for it
let short = null

/**
 * @param {string} who
 * @param {{ pause: (options?: { brief?: boolean }) => void, resume: () => void }} controls `brief`: it
 * will be brought back in a moment, so nothing on the page has to change
 */
export const startSound = (who, controls) => {
  const others = [...playing].filter(([name]) => name !== who)
  playing.set(who, controls)
  others.forEach(([, { pause }]) => pause())
  // Somebody chose what to hear next, so nothing that waited comes back
  const ended = short
  short = null
  if (!ended) return
  ended.waiting = []
  ended.end?.()
}

export const endSound = (who) => {
  playing.delete(who)
}

/**
 * Pauses what is playing.
 * @param {() => void} [end] Ends the short sound, for when somebody starts a player meanwhile.
 * @returns {() => void} Brings back what was paused.
 */
export const pauseSounds = (end) => {
  short?.end?.()
  const mine = { end, waiting: [...playing.values()] }
  mine.waiting.forEach(({ pause }) => pause({ brief: true }))
  short = mine
  return () => {
    if (short === mine) short = null
    mine.waiting.forEach(({ resume }) => resume())
    mine.waiting = []
  }
}
