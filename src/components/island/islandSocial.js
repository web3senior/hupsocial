/**
 * @file components/island/islandSocial.js
 * @description What islanders can do at each other: the emotes (server/islandPresence.mjs keeps
 * the same ids) and how long an emote or a speech bubble stays up.
 */

/**
 * Emotes in picker order. `move` is the body animation Person plays, if any. `key` is the letter
 * that picks it on the keyboard (EmoteWheel): its first letter, or the next free one in its name
 * when another got there first (Hug's H is Heart's) or walking and digging use it (W, A, S, D
 * and E, and F for fishing), so every one plays straight from walking: Wave is V, Dance N,
 * Sunbathe B, and of the grumpy ones Angry G, Cry R, Thumbs down M and Facepalm P.
 */
export const EMOTES = [
  { id: 'wave', emoji: '👋', label: 'Wave', move: 'wave', key: 'V' },
  { id: 'dance', emoji: '💃', label: 'Dance', move: 'dance', key: 'N' },
  { id: 'cheer', emoji: '🎉', label: 'Cheer', move: 'cheer', key: 'C' },
  { id: 'hug', emoji: '🤗', label: 'Hug', move: 'hug', key: 'U' },
  { id: 'heart', emoji: '❤️', label: 'Heart', move: 'hop', key: 'H' },
  { id: 'laugh', emoji: '😂', label: 'Laugh', move: 'hop', key: 'L' },
  { id: 'thumbs', emoji: '👍', label: 'Thumbs up', move: 'hop', key: 'T' },
  { id: 'sunbathe', emoji: '☀️', label: 'Sunbathe', move: 'lie', key: 'B' },
  // The grumpy ones
  { id: 'angry', emoji: '😠', label: 'Angry', move: 'stomp', key: 'G' },
  { id: 'cry', emoji: '😢', label: 'Cry', move: 'sob', key: 'R' },
  { id: 'thumbsdown', emoji: '👎', label: 'Thumbs down', move: 'boo', key: 'M' },
  { id: 'facepalm', emoji: '🤦', label: 'Facepalm', move: 'facepalm', key: 'P' },
  // Not on the wheel: a kiss for the club's own, for someone with a drink from its bar running
  { id: 'kiss', emoji: '💋', label: 'Kiss', move: 'kiss', hidden: true },
]

export const findEmote = (id) => EMOTES.find((emote) => emote.id === id) ?? null

/** Seconds an emote plays. Sunbathing lasts a good while (walking off gets you up sooner). */
export const emoteSeconds = (id) => (id === 'sunbathe' ? 120 : id === 'dance' ? 8 : id === 'hug' || id === 'cry' ? 3.5 : 2.6)

/** The figures a player can choose to walk as (the server takes only these). */
export const GENDERS = ['girl', 'boy']

/** The longest line the server passes on. */
export const SAY_MAX = 100

/** Seconds a speech bubble stays: long enough to notice it, walk over and read it at ease. */
export const saySeconds = (text) => Math.min(20, 9 + text.length * 0.12)
// How many of someone's recent lines show over their head at once, stacked
export const SAY_STACK = 3
