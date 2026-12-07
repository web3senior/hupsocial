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
  { id: 'hug', emoji: '🤗', label: 'Hug', move: 'hug' },
  { id: 'heart', emoji: '❤️', label: 'Love', move: 'hop' },
  { id: 'laugh', emoji: '😂', label: 'Laugh', move: 'hop' },
  { id: 'thumbs', emoji: '👍', label: 'Thumbs up', move: 'hop' },
  { id: 'sunbathe', emoji: '☀️', label: 'Sunbathe', move: 'lie' },
]

export const findEmote = (id) => EMOTES.find((emote) => emote.id === id) ?? null

/** Seconds an emote plays. Sunbathing lasts a good while (walking off gets you up sooner). */
export const emoteSeconds = (id) => (id === 'sunbathe' ? 120 : id === 'dance' ? 4 : id === 'hug' ? 3.5 : 2.6)

/** The figures a player can choose to walk as (the server takes only these). */
export const GENDERS = ['girl', 'boy']

/** The longest line the server passes on. */
export const SAY_MAX = 100

/** Seconds a speech bubble stays: long enough to notice it, walk over and read it at ease. */
export const saySeconds = (text) => Math.min(20, 9 + text.length * 0.12)
// How many of someone's recent lines show over their head at once, stacked
export const SAY_STACK = 3
