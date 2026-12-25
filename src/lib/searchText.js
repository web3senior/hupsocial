/**
 * @file lib/searchText.js
 * @description What a post search looks for, said once: the route finds posts by these words, and
 * the popup and the results page mark the same ones.
 */

const MAX_WORDS = 8
// How many characters may lead up to a match in a one-line preview
const LEAD = 24

const escapePattern = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The words a post has to contain, all of them and in any order. Words in double quotes stay
 * together: `hup "island pets"` asks for `hup` and `island pets`.
 * @param {string} query
 * @returns {Array<string>}
 */
export const searchWords = (query) => {
  // Phone keyboards turn straight quotes into curly ones
  const parts = String(query ?? '').replace(/[“”„]/g, '"').matchAll(/"([^"]+)"|[^\s"]+/g)

  const words = new Map()
  for (const [word, phrase] of parts) {
    // "gm!" and "what is hup?" ask for the words, not for the punctuation after them
    const text = phrase ? phrase.trim() : word.replace(/[,.;:!?]+$/, '') || word
    if (text && !words.has(text.toLowerCase())) words.set(text.toLowerCase(), text)
  }
  return [...words.values()].slice(0, MAX_WORDS)
}

// Marking every "a" in a post marks nothing
const markableWords = (query) =>
  searchWords(query)
    .filter((word) => word.length > 1)
    .map(escapePattern)

/**
 * Matches every place a query shows up in a text, as one match where its words stand together.
 * A pattern rather than two lowercased strings: lowercasing "İ" makes it longer and shifts the match.
 * @param {string} query
 * @returns {RegExp|null} Null when there is nothing worth marking.
 */
export const markPattern = (query) => {
  const words = markableWords(query)
  if (words.length === 0) return null
  // At one spot the first alternative wins, so the longest goes first: "hupsocial" before "hup"
  return new RegExp([words.join('\\s+'), ...words.toSorted((a, b) => b.length - a.length)].join('|'), 'gi')
}

/**
 * What a short preview of a text should show: the query as it was typed, or else its first word in
 * there.
 * @param {string} text
 * @param {string} query
 * @returns {RegExpExecArray|null}
 */
export const firstMatch = (text, query) => {
  const words = markableWords(query)
  if (words.length === 0) return null
  return new RegExp(words.join('\\s+'), 'i').exec(text) ?? new RegExp(words.join('|'), 'i').exec(text)
}

/**
 * A text from just before its first match, for a line with no room for all of it.
 * @param {string} text
 * @param {string} query
 * @returns {string} The whole text when the match is near its start, or when there is none.
 */
export const textFromMatch = (text, query) => {
  const index = firstMatch(text, query)?.index ?? 0
  if (index <= LEAD) return text
  // On from the next space, so it opens with a whole word and never with half an emoji
  const space = text.slice(index - LEAD, index).search(/\s/)
  return `…${text.slice(space === -1 ? index : index - LEAD + space + 1)}`
}
