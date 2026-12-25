/**
 * @file lib/searchPages.js
 * @description Finds Hup's own pages by name for the search popup, so "gas" or "nfts" jumps there.
 */

const MAX_PAGES = 3

// Accents, case and the zero-width joiner in Persian labels are all easy to leave out when typing.
// toLowerCase rather than the locale's: in a Turkish browser that turns "Insights" into "ınsights".
const normalize = (text) =>
  String(text ?? '')
    .normalize('NFKD')
    .replace(/[\p{M}\u200c]/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

// Lower is closer; Infinity is no match
const rankOf = ({ label, names }, needle) => {
  const title = normalize(label)
  const others = names.map(normalize)
  if (title === needle || others.includes(needle)) return 0
  if (title.startsWith(needle)) return 1
  if (title.split(' ').some((word) => word.startsWith(needle))) return 2
  if (others.some((name) => name.startsWith(needle))) return 3
  return Infinity
}

/**
 * The pages a query names, closest first.
 * @param {Array<{label: string, names: string[]}>} pages `names` are the other words for a page.
 * @param {string} query
 * @param {number} [limit]
 * @returns {Array<object>} The pages, each with `isExact`: the query is one of its names in full.
 */
export const matchPages = (pages, query, limit = MAX_PAGES) => {
  const needle = normalize(query)
  if (!needle) return []

  return pages
    .map((page) => ({ page, rank: rankOf(page, needle) }))
    .filter(({ rank }) => rank < Infinity)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ page, rank }) => ({ ...page, isExact: rank === 0 }))
}
