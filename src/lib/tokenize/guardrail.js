/**
 * @file lib/tokenize/guardrail.js
 * @description Keeps Tokenize on the right side of the line between a thing and a security.
 *
 * A token that gives a thing or access (a ticket, a pass, a product) can be made with a tool. One
 * that promises profit from someone else's work (a share of revenue, dividends, returns) is a
 * security almost everywhere and needs licences, so the wizard refuses wording that sells one.
 * This is a filter on intent, not legal advice: it catches the honest mistake, and the creator
 * still confirms in their own words what the token is.
 */

const RULES = [
  { pattern: /\b(profit|revenue|income|earnings)[\s-]*(share|sharing|split|cut)\b/i, reason: 'a share of profits or revenue' },
  { pattern: /\b(share|cut|percent(age)?|%)\s+of\s+(the\s+|my\s+|our\s+)?(profits?|revenue|income|sales|earnings|rent|royalt(y|ies))\b/i, reason: 'a percentage of profits, sales, rent or royalties' },
  { pattern: /\bdividends?\b/i, reason: 'dividends' },
  { pattern: /\b(equity|shares?\s+in\s+(the\s+|my\s+|our\s+)?(company|business|startup))\b/i, reason: 'ownership of a company' },
  { pattern: /\b(guaranteed|fixed|monthly|annual|passive)\s+(returns?|income|yield|payouts?)\b/i, reason: 'promised returns or income' },
  { pattern: /\b(roi|apy|apr|yield)\b/i, reason: 'investment yield' },
  { pattern: /\b(investment|investors?|invest\s+in)\b/i, reason: 'an investment' },
  { pattern: /\b(interest\s+payments?|bond|loan\s+repayment|invoice\s+financing)\b/i, reason: 'a loan or debt' },
  { pattern: /\b(fraction(al)?|piece)\s+of\s+(a\s+|my\s+|the\s+)?(house|property|building|real\s+estate|land)\b/i, reason: 'fractional property' },
]

/**
 * Checks the text a token will be sold with.
 * @param {...string} texts Name, description, template details.
 * @returns {{ok: boolean, reasons: string[]}}
 */
export const checkTokenizeText = (...texts) => {
  const text = texts.filter(Boolean).join('\n')
  const reasons = [...new Set(RULES.filter((rule) => rule.pattern.test(text)).map((rule) => rule.reason))]
  return { ok: reasons.length === 0, reasons }
}
