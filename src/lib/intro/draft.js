/**
 * @file lib/intro/draft.js
 * @description A first intro out of someone's name and bio, for them to change.
 */

import { INTRO_MAX_SECONDS } from '@/config/intro'
import { toSpeakable } from '@/lib/voice/commands'
import { textTake } from './take'

const ENDED = /[.!?…。！？؟]$/
// A letter that English does not have
const FOREIGN = /[^\P{L}a-zA-Z]/u

/** As many whole sentences as fit, or else as many words. */
const fitting = (text) => {
  let kept = ''
  for (const sentence of text.match(/[^.!?…。！？؟]+[.!?…。！？؟]*\s*/gu) ?? []) {
    if (textTake(kept + sentence).seconds > INTRO_MAX_SECONDS) break
    kept += sentence
  }
  if (kept) return kept.trim()
  const last = textTake(text).lines.flat().findLast(({ end }) => end <= INTRO_MAX_SECONDS)
  return text.slice(0, last.at + last.text.length).replace(/[\s,;:]+$/, '')
}

export const draftIntro = ({ name, description }) => {
  const bio = toSpeakable(description)
    .replace(/\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/gu, '')
    .split('\n')
    .map((line) => line.replace(/\s*[|•·]\s*/g, ', ').replace(/^[\s,;:+\-–—/]+|[\s,;:+\-–—/]+$/g, ''))
    .filter(Boolean)
    .map((line) => (ENDED.test(line) ? line : `${line}.`))
    .join(' ')
    // Where a link or an emoji stood between two commas
    .replace(/,(?:\s*,)+/g, ',')
  // Another language is better off without an English greeting
  if (FOREIGN.test(bio)) return fitting(bio)
  const hello = `Hi, I'm ${name}`
  // A bio in the third person carries on from the name: "Sara is a painter" becomes "I'm Sara, a painter"
  const about = `${name} is `
  const rest = bio.toLowerCase().startsWith(about.toLowerCase()) ? `, ${bio.slice(about.length)}` : `. ${bio || 'Welcome to my profile.'}`
  return fitting(hello + rest)
}
