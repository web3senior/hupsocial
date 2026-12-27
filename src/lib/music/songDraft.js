/**
 * @file lib/music/songDraft.js
 * @description The song somebody is writing, kept for this tab, so a reload or a wrong press does not
 * lose the words.
 */

const KEY = 'hup-song-draft'
const listeners = new Set()
let starts = 0

export const readSongDraft = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)) ?? null
  } catch {
    return null
  }
}

/** Null forgets it. */
export const keepSongDraft = (draft) => {
  try {
    if (draft) sessionStorage.setItem(KEY, JSON.stringify(draft))
    else sessionStorage.removeItem(KEY)
  } catch {
    // Storage is full or closed: the form itself still has it
  }
}

/** A song that is made already becomes the start of another one, also where the form is open. */
export const startSongFrom = ({ title, language, words, artist, model }) => {
  keepSongDraft({ idea: '', title, language, words: words ?? '', writer: words === null ? 'none' : 'own', artistId: artist.id, model })
  starts += 1
  listeners.forEach((listener) => listener())
}

/** How many have been started that way, for the open form to begin anew with each. */
export const songStarts = () => starts

export const onSongStart = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
