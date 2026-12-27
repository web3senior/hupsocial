/**
 * @file lib/contentReports.js
 * @description Reports of what is not a post: talking intros, songs, albums and artists. Shared by the
 * browser and the server: what can be reported, and the message the admin signs to decide on it.
 * Posts have reports of their own (lib/reports.js).
 */

export const CONTENT_REPORT_KINDS = {
  intro: 'intro',
  song: 'song',
  album: 'album',
  artist: 'artist',
}
export const CONTENT_REPORT_REASON_MAX = 500

// Decision -> the status written to every report of the same thing
export const CONTENT_DECISIONS = {
  accept: 'actioned',
  dismiss: 'dismissed',
}

export const isContentReportKind = (value) => typeof value === 'string' && Object.hasOwn(CONTENT_REPORT_KINDS, value)
export const isContentDecision = (value) => typeof value === 'string' && Object.hasOwn(CONTENT_DECISIONS, value)

/** What an intro is reported as: whose it is and when it was saved, so a new intro starts clean. */
export const introSubject = (address, updatedAt) => `${String(address).toLowerCase()}@${updatedAt}`

const VERBS = { accept: 'Take down', dismiss: 'Keep' }

/**
 * The message the admin signs, built the same way on both sides.
 * @param {{ decision: 'accept'|'dismiss', kind: string, subject: string, nonce: string }} params
 */
export const contentDecisionMessage = ({ decision, kind, subject, nonce }) =>
  `${VERBS[decision]} a reported ${CONTENT_REPORT_KINDS[kind]} on Hup.\nReported: ${subject}\nNonce: ${nonce}`
