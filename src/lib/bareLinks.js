/**
 * @file lib/bareLinks.js
 * @description Finds web addresses typed without a protocol ("hup.social/apps"). Shared by the post
 * renderer, the preview cards and the embed, so all three agree on what counts as a link.
 */

// Only known endings count, so "node.js", "readme.md" and a missing space after a full stop stay text
const TLDS =
  'com|org|net|edu|gov|io|ai|app|dev|xyz|social|co|info|biz|finance|exchange|network|foundation|community|money|cash|fund|capital|trade|markets|market|tech|cloud|online|site|website|store|shop|blog|news|media|studio|design|digital|agency|games|game|fun|live|world|space|club|art|gallery|music|video|tv|fm|gg|gl|ly|sh|cc|vc|wtf|lol|link|page|wiki|tools|systems|software|solutions|global|today|life|pro|academy|events|bio|fyi|trading|eu|uk|de|fr|es|nl|ch|se|pl|pt|cz|dk|fi|gr|ie|ro|hu|ua|ru|tr|ir|ae|il|jp|cn|kr|hk|tw|sg|vn|th|ph|au|nz|ca|mx|br|ar|cl|za|ng|ke'

// Endings that are also everyday words: "ok.so" is a typo, "t.me/hup" is a link
const WORD_TLDS = 'so|to|me|it|is|in|at|be|no|my|us|am|id|as'

const LABELS = '(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+'
const HOST_END = '(?![\\p{L}\\p{N}_@-]|\\.[\\p{L}\\p{N}])'
const PATH = '[/?#][^\\s<>"\'`]*'

/** Regex source for one bare address. Needs the `i` and `u` flags. */
export const BARE_LINK_SOURCE =
  `(?<![\\p{L}\\p{N}_@./:$&=#%-])${LABELS}` +
  `(?:(?:${TLDS})${HOST_END}(?::\\d{2,5})?(?:${PATH})?|(?:${WORD_TLDS})${HOST_END}(?::\\d{2,5})?/[^\\s<>"'\`]+)`

const BARE_LINK = new RegExp(BARE_LINK_SOURCE, 'giu')
const BARE_HREF = new RegExp(`^${LABELS}(?:${TLDS}|${WORD_TLDS})${HOST_END}(?::\\d{2,5})?(?:${PATH})?$`, 'iu')

// Punctuation a sentence hangs on the end of a link without the link owning it
const TRAILING_PUNCTUATION = /[.,;:!?)\]]+$/

/**
 * A matched link without the sentence's punctuation. A Wikipedia-style "Foo_(bar)" keeps its
 * closing paren; a "(see https://…)" aside loses it.
 * @param {string} match
 * @returns {string}
 */
export function trimLink(match) {
  const stripped = match.replace(TRAILING_PUNCTUATION, '')
  const opens = (stripped.match(/\(/g) || []).length
  const closes = (stripped.match(/\)/g) || []).length
  return opens > closes && match[stripped.length] === ')' ? `${stripped})` : stripped
}

/**
 * The address with https:// in front when it was typed without a protocol; anything else unchanged.
 * @param {string} href
 * @returns {string}
 */
export function withProtocol(href) {
  const value = String(href ?? '').trim()
  return BARE_HREF.test(value) ? `https://${value}` : value
}

/**
 * Splits text around its bare addresses.
 * @param {string} text
 * @returns {Array<{ type: 'text'|'link', value: string }>}
 */
export function splitBareLinks(text) {
  const parts = []
  let last = 0
  for (const match of text.matchAll(BARE_LINK)) {
    const value = trimLink(match[0])
    if (match.index > last) parts.push({ type: 'text', value: text.slice(last, match.index) })
    parts.push({ type: 'link', value })
    last = match.index + value.length
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) })
  return parts
}
