/**
 * @file components/island/islandSocial.js
 * @description What islanders can do at each other: the emotes (server/islandPresence.mjs keeps
 * the same ids) and how long an emote or a speech bubble stays up.
 */

/** Emotes in picker order. `move` is the body animation Person plays, if any. */
export const EMOTES = [
  { id: 'wave', emoji: '👋', label: 'Wave', move: 'wave' },
  { id: 'dance', emoji: '💃', label: 'Dance', move: 'dance' },
  { id: 'cheer', emoji: '🎉', label: 'Cheer', move: 'cheer' },
  { id: 'heart', emoji: '❤️', label: 'Love', move: 'hop' },
  { id: 'laugh', emoji: '😂', label: 'Laugh', move: 'hop' },
  { id: 'thumbs', emoji: '👍', label: 'Thumbs up', move: 'hop' },
]

export const findEmote = (id) => EMOTES.find((emote) => emote.id === id) ?? null

/** Seconds an emote plays. */
export const emoteSeconds = (id) => (id === 'dance' ? 4 : 2.6)

/** The longest line the server passes on. */
export const SAY_MAX = 100

/** Seconds a speech bubble stays: long enough to read it. */
export const saySeconds = (text) => Math.min(10, 4 + text.length * 0.06)
