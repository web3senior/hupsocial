// What Hup Island's AI characters share: the island's regulars (islandLocals.mjs) and people's
// pets (islandPets.mjs). Small sums for walking about and the clock; asking the model for one short
// reply and reading its answer; keeping a few short notes about someone; and keeping wallet
// addresses, links and *actions* out of everything they say or remember.

// --- Walking about ---

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
/** The shortest turn from angle a to angle b. */
export const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
export const pick = (list) => list[Math.floor(Math.random() * list.length)]
export const between = (a, b) => a + Math.random() * (b - a)
/** How far apart two things standing on the ground are (x and z; height left out). */
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export const round1 = (value) => Math.round(value * 10) / 10
export const round2 = (value) => Math.round(value * 100) / 100

// --- The clock ---

/** The UTC day of a time (ms), as YYYYMMDD. */
export const utcDay = (now) => new Date(now).toISOString().slice(0, 10).replace(/-/g, '')
export const unix = (now) => Math.floor(now / 1000)

// --- What they say ---

/** Wallet addresses, links and e-mail addresses never go into anything they say or remember. */
export const scrub = (text) =>
  text
    .replace(/0x[0-9a-f]{6,}/gi, '')
    .replace(/\b(https?:\/\/|www\.)\S+/gi, '')
    .replace(/\S+@\S+\.\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * What they say, without the *actions* a model still slips in now and then: what they do is
 * already shown (the reply's act), so a bubble keeps only their words.
 */
export const withoutActions = (text) =>
  text
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/\*/g, '')
    .replace(/\s+([!?.,…])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s!?.,…-]+$/, '')

/**
 * One short answer from the model (`ai` from lib/hupiModel's createModelClient), given up after
 * `ms`. GPT-5 models think before answering; a line of chat needs the least of that.
 */
export const askModel = (ai, messages, ms) =>
  ai.client.chat.completions.create(
    { model: ai.model, messages, max_completion_tokens: 600, ...(/gpt-5/.test(ai.model) ? { reasoning_effort: 'minimal' } : {}) },
    { signal: AbortSignal.timeout(ms) },
  )

/**
 * The model's answer ({"say", "act", "remember", "name"} as JSON, or plain words) as a character
 * may use it; null when there's nothing to say. `acts` are what it may choose to do (anything else
 * is 'none'), `cleanLine` makes a line fit to show, and a note and a name are cut to `noteMax` and
 * `nameMax`.
 */
export function readReply(text, { acts, cleanLine, noteMax = 60, nameMax = 24 }) {
  const raw = String(text ?? '').trim()
  if (!raw) return null
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  let data
  try {
    data = start >= 0 && end > start ? JSON.parse(raw.slice(start, end + 1)) : { say: raw }
  } catch {
    return null
  }
  const said = withoutActions(scrub(cleanLine(String(data.say ?? ''))))
  if (!said) return null
  return {
    say: said,
    act: acts.has(data.act) ? data.act : 'none',
    remember: scrub(cleanLine(String(data.remember ?? ''))).slice(0, noteMax),
    name: String(data.name ?? '')
      .replace(/[^\p{L}\p{N} '-]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, nameMax),
  }
}

// --- What they remember ---

/** A note as it's kept: starting with a capital, without a full stop. */
export const tidyNote = (note) => {
  const text = String(note).trim().replace(/[.!]+$/, '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * Notes kept so far with new ones added: only those `isFact` takes for a fact about the person, a
 * new note replacing one that says the same, and the oldest let go past `most` notes or `chars`
 * characters in all.
 */
export function mergeNotes(older, newer, isFact, { most = 8, chars = 600 } = {}) {
  let notes = older.filter(isFact)
  for (const note of newer.filter(isFact).map(tidyNote)) notes = [...notes.filter((kept) => kept.toLowerCase() !== note.toLowerCase()), note]
  while (notes.length > most || notes.join('\n').length > chars) notes.shift()
  return notes
}
