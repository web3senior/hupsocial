/**
 * @file lib/profileForm.js
 * @description What the profile editor starts with, what is wrong with what was typed, and what is
 * saved. Kept out of the editor so the rules can be tested on their own (src/tests/profile).
 */

import { normalizeInterests } from '@/config/interestOptions'
import { linksToRows } from '@/lib/lsp3'
import { parseTunnelAddress, tunnelLookupText } from '@/lib/tunnel'

// Names an account carries before its owner chose one. The editor shows an empty field instead
const PLACEHOLDER_NAMES = new Set(['new-user', 'hup-user'])

/** The earliest birthday taken: a year typed as "90" arrives here as 0090. */
export const BIRTHDAY_MIN = '1900-01-01'

/** Accents to pick from. Each one reads under white text and against the dark theme's cards. */
export const ACCENT_CHOICES = [
  { name: 'Red', value: '#d72923' },
  { name: 'Orange', value: '#ba500a' },
  { name: 'Green', value: '#178143' },
  { name: 'Teal', value: '#0e7c80' },
  { name: 'Blue', value: '#126ce1' },
  { name: 'Indigo', value: '#5f5fe3' },
  { name: 'Purple', value: '#9c44d7' },
  { name: 'Pink', value: '#d41e73' },
]

/** Today where the person is, written the way a date field writes it. */
export const localToday = (now = new Date()) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-')

/** Which community tag this is. A community's id is only unique within one deployment. */
export const badgeKey = (badge) => (badge ? `${badge.networkId}:${badge.contractAddress}:${badge.communityId}` : '')

// --- Tags ---

// A comma (the Persian, Chinese and Japanese ones too), a new line, or the # of the next tag
const BETWEEN_TAGS = /[,،，、\n]|\s+(?=#)/

/** Stored tags as a list: Hup's row keeps them as JSON text, a Universal Profile as a list. */
export const readTags = (raw) => {
  let tags = raw
  if (typeof raw === 'string') {
    try {
      tags = JSON.parse(raw)
    } catch {
      return []
    }
  }
  return Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string' && tag.trim() !== '') : []
}

/**
 * The list with what was typed or pasted added to it. A tag that is already there is not added twice.
 * @param {string[]} tags
 * @param {string} text
 * @returns {string[]}
 */
export const addTags = (tags, text) => {
  const next = [...tags]
  for (const part of String(text ?? '').split(BETWEEN_TAGS)) {
    const tag = part.trim().replace(/^#+\s*/, '')
    if (tag && !next.some((one) => one.toLowerCase() === tag.toLowerCase())) next.push(tag)
  }
  return next
}

// --- Links ---

const UNSAFE_PROTOCOLS = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:'])
// The digit rules out `hup.social:3000`, which is a site and its port
const HAS_PROTOCOL = /^[a-z][a-z\d+.-]*:(?!\d)/i

/**
 * The address somebody typed for a link, with https:// in front when it has no protocol.
 * @param {string} text
 * @returns {string|null} Null when it leads nowhere a profile can link to.
 */
export const readLinkUrl = (text) => {
  const typed = String(text ?? '').trim()
  if (!typed || /\s/.test(typed)) return null

  const full = HAS_PROTOCOL.test(typed) ? typed : `https://${typed.replace(/^\/+/, '')}`
  try {
    const { protocol, hostname, username, password } = new URL(full)
    // `me@site.com` reads as a login to site.com, which is not what was meant
    if (UNSAFE_PROTOCOLS.has(protocol) || username || password) return null
    const isWeb = protocol === 'https:' || protocol === 'http:'
    return isWeb && !hostname.includes('.') ? null : full
  } catch {
    return null
  }
}

/** `hup.social` out of a full address. Cut from the text, because URL would spell نه.com as xn--…. */
const siteOf = (url) =>
  url
    .replace(/^[a-z][a-z\d+.-]*:(?:\/\/)?/i, '')
    .replace(/^www\./i, '')
    .split(/[/?#]/)[0]

let lastRowId = 0

/** An empty row for the links field. The id tells rows apart while they are edited and moved. */
export const newLinkRow = () => ({ id: ++lastRowId, name: '', url: '' })

/** Stored links as rows. `saved` is what a row said when it was read, to know one nobody touched. */
export const linkRows = (raw) => linksToRows(raw).map((link) => ({ ...newLinkRow(), ...link, saved: link }))

// --- The form ---

/**
 * What the editor starts with.
 * @param {object} profile As the profile API serves it.
 */
export const profileForm = (profile) => ({
  name: PLACEHOLDER_NAMES.has(profile.name) ? '' : (profile.name ?? ''),
  description: profile.description ?? '',
  // The stored one comes without its year, which a date field can't show (lib/birthday.js)
  birthday: '',
  removeBirthday: false,
  origin: profile.origin?.code ?? '',
  links: linkRows(profile.links),
  interests: normalizeInterests(profile.interests),
  tags: readTags(profile.tags),
  // Typed in the tags field and not added yet
  tag: '',
  accent: profile.accent ?? '',
  badge: profile.badge ?? null,
  readableNumber: profile.readableNumber ?? '',
  tunnelAddress: profile.tunnelAddress ?? '',
})

/**
 * What would be saved, and what is wrong with it. A problem with a link goes by `link-<its row's id>`,
 * any other by its field's name. Whether a Readable number exists is only known to the registry, which
 * the editor asks when it saves.
 * @param {ReturnType<typeof profileForm>} form
 * @returns {{ values: object, problems: Record<string, string> | null }}
 */
export const checkProfile = (form) => {
  const problems = {}

  const links = []
  for (const { id, saved, ...row } of form.links) {
    const name = row.name.trim()
    const url = row.url.trim()
    if (!name && !url) continue
    // One that nobody touched goes back exactly as it came
    if (saved && saved.name === name && saved.url === url) {
      links.push(saved)
      continue
    }
    const full = readLinkUrl(url)
    if (!full) problems[`link-${id}`] = url ? 'That is not a web address. Write it like hup.social.' : 'Add the address this link opens.'
    links.push(full ? { name: name || siteOf(full), url: full } : { name, url })
  }

  if (form.birthday && form.birthday > localToday()) problems.birthday = 'That day is still to come.'
  else if (form.birthday && form.birthday < BIRTHDAY_MIN) problems.birthday = 'Check the year.'

  const tunnelAddress = form.tunnelAddress.trim()
  if (tunnelAddress && !parseTunnelAddress(tunnelAddress) && !tunnelLookupText(tunnelAddress)) {
    problems.tunnelAddress = 'That is not a Tunnel address or Readable number. Paste the 0x… address, a number like +0 4242, or the link from My QR code in Tunnel.'
  }

  return {
    values: {
      name: form.name.trim(),
      description: form.description.trim(),
      birthday: form.birthday,
      removeBirthday: form.removeBirthday && !form.birthday,
      origin: form.origin,
      links,
      interests: form.interests,
      tags: addTags(form.tags, form.tag),
      accent: form.accent,
      badge: badgeKey(form.badge),
      readableNumber: form.readableNumber.trim(),
      tunnelAddress,
    },
    problems: Object.keys(problems).length > 0 ? problems : null,
  }
}

/** The names of the fields that would be saved differently from how they started. */
export const changedFields = (form, start) => {
  const now = checkProfile(form).values
  const before = checkProfile(start).values
  return Object.keys(now).filter((field) => JSON.stringify(now[field]) !== JSON.stringify(before[field]))
}

/**
 * What a Universal Profile says onchain for the fields that are empty here. Hup's row can be thinner than
 * the document: one made while the LUKSO indexer was unreachable has no name at all, and saving it would
 * write blanks over the real ones. Anything typed or stored already stays.
 * @param {object} doc The LSP3Profile object.
 * @param {ReturnType<typeof profileForm>} form
 * @param {ReturnType<typeof profileForm>} start
 * @returns {object|null} The fields to put in, or null when there are none.
 */
export const fieldsFromChain = (doc, form, start) => {
  const held = {
    name: String(doc.name ?? '').trim(),
    description: String(doc.description ?? '').trim(),
    tags: readTags(doc.tags),
    links: linkRows(doc.links),
  }
  const missing = Object.entries(held).filter(([field, value]) => value.length > 0 && form[field].length === 0 && start[field].length === 0)
  return missing.length > 0 ? Object.fromEntries(missing) : null
}
