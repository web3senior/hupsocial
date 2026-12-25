/**
 * @file lib/apps.js
 * @description The rules the Apps directory, its listing form and its API share. A wallet lists
 * its app by signing in; a reviewer decides whether the app may run inside Hup. Kept free of
 * server imports so the form checks exactly what the API will.
 */

export const APP_LIMITS = { name: 60, description: 500, url: 512, tags: 8, tag: 30 }

// Listing is free, so this is what keeps one wallet from filling the directory
export const APPS_PER_WALLET = 10

// Where a listing sits when its category is unknown; nobody picks it
export const UNCATEGORIZED_ID = 99

/** The shapes an app's frame can have, as `width:height`. */
export const APP_SHAPES = [
  { value: '1:1', label: 'Square' },
  { value: '4:3', label: 'Landscape' },
  { value: '16:9', label: 'Wide' },
  { value: '3:4', label: 'Portrait' },
  { value: '9:16', label: 'Tall' },
]

export const appPath = (id) => `/apps/${id}`

const isId = (value) => Number.isSafeInteger(value) && value > 0

/**
 * Where a post's mini app reference is looked up. Posts carry the listing's own id; the ones made
 * while apps were registered onchain carry a chain and the contract's id for the app instead.
 * @param {{appId: number|string, chainId?: number|string}|null|undefined} reference
 * @returns {string|null} null when the reference names nothing.
 */
export const miniAppUrl = (reference) => {
  const appId = Number(reference?.appId)
  if (!isId(appId)) return null
  if (reference.chainId == null) return `/api/v1/apps/${appId}`

  const chainId = Number(reference.chainId)
  return isId(chainId) ? `/api/v1/apps/${chainId}/${appId}` : null
}

// --- What an owner types ---

// Control characters, and the marks that reorder text so one name can read as another. The joiners
// Persian and emoji are written with (U+200C, U+200D) stay.
const UNSAFE_CHARACTERS = /[\p{Cc}\u200B\u2028\u2029\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/gu

const cleanLine = (value) => value.replace(UNSAFE_CHARACTERS, ' ').replace(/\s+/g, ' ').trim()

/** Text as it is stored: hidden characters gone, spaces collapsed, line breaks kept if asked. */
export const cleanText = (raw, { multiline = false } = {}) => {
  const text = typeof raw === 'string' ? raw : ''
  if (!multiline) return cleanLine(text)
  return text.split(/\r?\n/).map(cleanLine).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// An app being built runs on http://localhost, which is only worth listing on a local Hup
const allowsLocalLinks = process.env.NODE_ENV !== 'production'

const isPublicHost = (hostname) => hostname.includes('.') && !/^[\d.]+$/.test(hostname)

/**
 * The link someone typed, spelled the way a browser would; a bare domain gets https.
 * @param {string} raw
 * @returns {string|null} null for anything that isn't a public https page.
 */
export const readAppUrl = (raw) => {
  const text = String(raw ?? '').trim()
  if (!text) return null

  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`)
    const isPublic = url.protocol === 'https:' && isPublicHost(url.hostname)
    if (!isPublic && !(allowsLocalLinks && url.protocol === 'http:')) return null
    // A link that carries a login reads as one site and opens another
    if (url.username || url.password || url.href.length > APP_LIMITS.url) return null
    return url.href
  } catch {
    return null
  }
}

const bareHost = (host) => host.toLowerCase().replace(/^www\./, '')

/** `burntpix.app` out of a full link, for saying where an app lives. */
export const appHost = (url) => {
  try {
    return bareHost(new URL(url).host)
  } catch {
    return ''
  }
}

/**
 * Whether a link is Hup itself. A frame may use its own storage, so framing Hup inside Hup would
 * hand the page inside it everything Hup keeps in the browser. Unreadable links count as Hup.
 * @param {string} url
 * @param {(string|null|undefined)[]} hosts Every host this Hup answers on.
 */
export const isHupLink = (url, hosts) => {
  const host = appHost(url)
  return !host || hosts.some((candidate) => candidate && bareHost(candidate) === host)
}

const linkKey = (value) => {
  try {
    const url = new URL(value)
    return `${bareHost(url.host)}${url.pathname.replace(/\/+$/, '')}${url.search}${url.hash}`
  } catch {
    return null
  }
}

/** Whether two links open the same app: http or https, www and a last slash make no difference. */
export const isSameLink = (a, b) => {
  const key = linkKey(a)
  return key !== null && key === linkKey(b)
}

/** Tags out of a comma separated line or a list, each kept once. */
export const readTags = (raw) => {
  const tags = []
  for (const part of Array.isArray(raw) ? raw.map(String) : String(raw ?? '').split(',')) {
    const tag = cleanText(part.replace(/,/g, ' ')).replace(/^#+\s*/, '')
    if (tag && tag !== '?' && !tags.some((kept) => kept.toLowerCase() === tag.toLowerCase())) tags.push(tag)
  }
  return tags
}

// What an icon upload hands back. An outside link could be swapped after the review.
const UPLOADED_ICON = /^ipfs:\/\/[a-z\d]+$/i

/**
 * Reads a filled-in listing form and says what is wrong with it.
 * @param {object} raw The form's values, or a request body.
 * @param {object} context
 * @param {number[]} context.categories Category ids an owner can choose.
 * @param {number[]} context.networks Network ids an app can be listed on.
 * @param {(string|null)[]} context.hosts Every host this Hup answers on.
 * @param {object} [context.current] The listing being edited: what it already has stays allowed.
 * @returns {{values: object, problems: Record<string, string>|null}}
 */
export const checkListing = (raw, { categories, networks, hosts, current = null }) => {
  const values = {
    name: cleanText(raw?.name),
    url: readAppUrl(raw?.url),
    description: cleanText(raw?.description, { multiline: true }),
    categoryId: Number(raw?.categoryId) || null,
    networkId: Number(raw?.networkId) || null,
    aspectRatio: String(raw?.aspectRatio ?? ''),
    logo: raw?.logo ? String(raw.logo) : null,
    repo: readAppUrl(raw?.repo),
    tags: readTags(raw?.tags),
  }
  // Same link, stored spelling: an edit elsewhere in the form must not look like a new link
  if (current?.url && readAppUrl(current.url) === values.url) values.url = current.url

  const problems = {}
  const expect = (field, isFine, message) => {
    if (!isFine && !problems[field]) problems[field] = message
  }

  expect('name', values.name, 'Give your app a name.')
  expect('name', values.name.length <= APP_LIMITS.name, `Keep the name to ${APP_LIMITS.name} characters.`)
  expect('url', values.url, 'Enter the public link to your app, starting with https://.')
  expect('url', !values.url || !isHupLink(values.url, hosts), 'That link is Hup itself. Enter your app’s own link.')
  expect('description', values.description, 'Say what people can do with your app.')
  expect('description', values.description.length <= APP_LIMITS.description, `Keep the description to ${APP_LIMITS.description} characters.`)
  expect('categoryId', categories.includes(values.categoryId) || values.categoryId === current?.category.id, 'Choose a category.')
  expect('networkId', networks.includes(values.networkId) || values.networkId === current?.network.id, 'Choose a network.')
  expect('aspectRatio', APP_SHAPES.some(({ value }) => value === values.aspectRatio) || values.aspectRatio === current?.aspectRatio, 'Choose a shape.')
  expect('logo', !values.logo || values.logo === current?.logo || UPLOADED_ICON.test(values.logo), 'Upload the icon again.')
  expect('repo', values.repo || !String(raw?.repo ?? '').trim(), 'Enter a full link, such as https://github.com/you/app.')
  expect('tags', values.tags.length <= APP_LIMITS.tags, `Use up to ${APP_LIMITS.tags} tags.`)
  expect('tags', values.tags.every((tag) => tag.length <= APP_LIMITS.tag), `Keep each tag to ${APP_LIMITS.tag} characters.`)

  return { values, problems: Object.keys(problems).length ? problems : null }
}

// --- Featuring ---

/** A spot in the Featured row: what an owner pays for it, in dollars, and how many days it lasts. */
export const FEATURE = { priceUsd: 5, days: 30 }

/** Whether an app can take a paid spot: up, and looked at by a reviewer. */
export const canFeature = (app) => ['runs', 'link'].includes(reviewState(app))

// --- Review ---

/** Whether an edit changes what a reviewer approved: where the app goes and who it says it is. */
export const changesReview = (current, values) =>
  cleanText(current.name) !== values.name ||
  current.url !== values.url ||
  current.logo !== values.logo ||
  current.network.id !== values.networkId

/** Where a listing stands with the reviewers. */
export const reviewState = (app) => {
  if (app.hidden) return 'hidden'
  if (app.embeddable) return 'runs'
  return app.reviewedAt ? 'link' : 'waiting'
}

const REVIEW_ACTIONS = {
  approve: 'Let this app run inside Hup.',
  link: 'Keep this app on Hup as a link only.',
  hide: 'Hide this app from Hup.',
  restore: 'Show this app on Hup again.',
  feature: 'Feature this app on Hup.',
  unfeature: 'Stop featuring this app on Hup.',
}

export const isReviewAction = (value) => typeof value === 'string' && Object.hasOwn(REVIEW_ACTIONS, value)

/**
 * What a reviewer signs. The browser builds it from the listing on screen and the server from the
 * listing in its database, so an edit made in between leaves the signature worthless: nobody can
 * swap the link under an approval.
 * @param {{action: string, app: object, nonce: string}} params
 * @returns {string}
 */
export const reviewMessage = ({ action, app, nonce }) =>
  [
    REVIEW_ACTIONS[action],
    '',
    `App: ${app.name}`,
    `Link: ${app.url}`,
    `Network: ${app.network.name}`,
    `Listing: ${app.id}`,
    `Last edited: ${app.updatedAt ? new Date(app.updatedAt * 1000).toISOString() : 'never'}`,
    `Nonce: ${nonce}`,
  ].join('\n')
