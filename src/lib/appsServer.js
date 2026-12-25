/**
 * @file lib/appsServer.js
 * @description Server-only reads and writes for the Apps directory (rules in lib/apps.js). The
 * `apps` table is the whole record: an owner writes to it with a signed-in session, a reviewer
 * with a signature per decision.
 *
 * Three columns decide what a visitor sees. `status` is '1' while a listing is up, `hidden` is a
 * reviewer's decision and `delisted` the owner's. Removed rows are kept, so an id a post already
 * embeds can never come back as somebody else's app.
 *
 * Two put an app in the Featured row: `featured`, a reviewer's pick, and `featured_until`, a spot
 * its owner paid for (lib/appFeatures.js).
 */

import pool from '@/lib/db'
import { appChains } from '@/config/contracts'
import { normalizeAddress } from '@/lib/address'
import { APPS_PER_WALLET, changesReview, isSameLink, readTags, UNCATEGORIZED_ID } from '@/lib/apps'
import { isChatAdmin } from '@/lib/chatSession'
import { APP_REVIEWER } from '@/lib/roles'
import { holdsRole } from '@/lib/rolesServer'

// Either way an app only stands there while what it shows has been reviewed: an edit that needs a
// new look gives up the spot, and gets it back with the approval
const PICKED = 'a.featured = 1 AND a.embeddable = 1'
const PAID = 'a.featured_until > UNIX_TIMESTAMP() AND (a.embeddable = 1 OR a.reviewed_at IS NOT NULL)'

const SELECT_APPS = `
  SELECT a.id, a.network_id, a.app_category_id, a.owner, a.name, a.tags, a.repo, a.links, a.url, a.logo, a.description,
         a.aspect_ratio, a.embeddable, a.hidden, a.reviewed_at, a.listed_at, a.updated_at,
         a.featured AS is_pick, a.featured_until, (${PAID}) OR (${PICKED}) AS is_featured,
         ac.name AS category_name, n.name AS network_name
    FROM apps a
    LEFT JOIN apps_category ac ON ac.id = a.app_category_id
    LEFT JOIN networks n ON n.id = a.network_id`

const LIVE = `a.status = '1' AND a.hidden = 0 AND a.delisted = 0`

// Paid spots first, the longest still to run ahead, then Hup's picks, then what runs inside Hup
const DIRECTORY_ORDER = `IF(${PAID}, a.featured_until, 0) DESC, (${PICKED}) DESC, a.embeddable DESC, COALESCE(a.listed_at, 0) DESC, a.id DESC`

const DAY_S = 24 * 60 * 60
const nowSeconds = () => Math.floor(Date.now() / 1000)

/** An error whose message is safe to show, for failFrom (lib/stocks/http.js). */
const refusal = (message, status = 409) => Object.assign(new Error(message), { status })

/** An id out of a URL or a request body, or null. */
export const readId = (value) => {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** Every host this Hup answers on. Behind the proxy the request's own URL can say localhost. */
export const hupHosts = (request) => {
  let configured = null
  try {
    configured = new URL(process.env.NEXT_PUBLIC_BASE_URL).host
  } catch {
    // Not configured: the request's own hosts still count
  }
  return [configured, request.headers.get('host'), request.headers.get('x-forwarded-host')?.split(',')[0].trim()]
}

// --- Reading ---

const webLink = (value) => (/^https?:\/\//i.test(value ?? '') ? value : null)

const HANDLE_SITES = {
  x: 'https://x.com/',
  twitter: 'https://x.com/',
  discord: 'https://discord.gg/',
  telegram: 'https://t.me/',
  github: 'https://github.com/',
}

// Older listings keep a mix of full links and bare handles ({"name":"X","url":"stakingverse_io"})
const readLinks = (raw) => {
  let links
  try {
    links = JSON.parse(raw ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(links)) return []

  return links.flatMap((link) => {
    if (!link?.name || !link.url) return []
    const site = HANDLE_SITES[String(link.name).toLowerCase()]
    const url = webLink(link.url) ?? (site ? `${site}${String(link.url).replace(/^@/, '')}` : null)
    return url ? [{ name: String(link.name), url }] : []
  })
}

const serialize = (row, users) => ({
  id: row.id,
  name: row.name || 'Untitled app',
  description: row.description || '',
  url: webLink(row.url),
  logo: row.logo || null,
  aspectRatio: row.aspect_ratio || '1:1',
  embeddable: row.embeddable === 1,
  featured: row.is_featured === 1,
  isPick: row.is_pick === 1,
  featuredUntil: row.featured_until > nowSeconds() ? row.featured_until : null,
  hidden: row.hidden === 1,
  repo: webLink(row.repo),
  tags: readTags(row.tags),
  links: readLinks(row.links),
  category: { id: row.app_category_id, name: row.category_name || 'Uncategorized' },
  network: { id: row.network_id, name: row.network_name || null },
  owner: row.owner || null,
  // Shaped for profileFallbackFromRow, so a card names its maker without a request of its own
  ownerRow: users.get(row.owner) ?? null,
  reviewedAt: row.reviewed_at ?? null,
  listedAt: row.listed_at ?? null,
  updatedAt: row.updated_at ?? null,
})

const readApps = async (where, params = [], order = DIRECTORY_ORDER) => {
  const [rows] = await pool.execute(`${SELECT_APPS} WHERE ${where} ORDER BY ${order}`, params)

  const users = new Map()
  const owners = [...new Set(rows.map((row) => row.owner).filter(Boolean))]
  if (owners.length) {
    const [profiles] = await pool.query('SELECT wallet_address, name, profileImage, username FROM users WHERE wallet_address IN (?)', [owners])
    for (const { wallet_address, name, profileImage, username } of profiles) {
      users.set(wallet_address.toLowerCase(), { wallet_address, display_name: name, profile_image: profileImage, username })
    }
  }

  return rows.map((row) => serialize(row, users))
}

const isListable = (networkId) => appChains.some((chain) => chain.id === networkId && !chain.testnet)

/** The categories an owner can choose, and the networks with whether an app can be listed on each. */
export const readChoices = async () => {
  const [[categories], [networks]] = await Promise.all([
    pool.execute('SELECT id, name FROM apps_category WHERE id <> ? ORDER BY name', [UNCATEGORIZED_ID]),
    pool.execute('SELECT id, name FROM networks ORDER BY name'),
  ])
  return { categories, networks: networks.map(({ id, name }) => ({ id, name, listable: isListable(id) })) }
}

/** Everything the directory shows, best first, with the choices its filters and form offer. */
export const readDirectory = async () => {
  const [apps, choices] = await Promise.all([readApps(LIVE), readChoices()])
  return { apps, ...choices }
}

/** One listing that is up, or null. */
export const readLiveApp = async (id) => (await readApps(`a.id = ? AND ${LIVE}`, [id]))[0] ?? null

/** One listing in any state its owner has not removed it from, or null. */
export const readApp = async (id) => (await readApps('a.id = ? AND a.delisted = 0', [id]))[0] ?? null

/** What a wallet has listed, newest first, including anything a reviewer has hidden. */
export const readOwnedApps = (wallet) =>
  readApps('a.owner = ? AND a.delisted = 0', [normalizeAddress(wallet)], 'COALESCE(a.listed_at, 0) DESC, a.id DESC')

/** What reviewers still have to look at, oldest first, and what they have hidden. */
export const readReviewQueue = async () => {
  const [waiting, hidden] = await Promise.all([
    readApps(`${LIVE} AND a.embeddable = 0 AND a.reviewed_at IS NULL`, [], 'COALESCE(a.updated_at, a.listed_at, 0), a.id'),
    readApps('a.hidden = 1 AND a.delisted = 0', [], 'a.id DESC'),
  ])
  return { waiting, hidden }
}

/**
 * The app behind a post's reference, if it may run inside Hup. The conditions sit in the query so
 * that a client bug fails closed: anything unreviewed, hidden or removed is simply not found.
 * @param {{id: number}|{legacyRef: string}} reference
 */
export const readRunnableApp = async ({ id, legacyRef }) => {
  const [column, value] = legacyRef ? ['a.legacy_ref', legacyRef] : ['a.id', id]
  const [app] = await readApps(`${column} = ? AND ${LIVE} AND a.embeddable = 1`, [value])
  return app?.url ? app : null
}

/** Whether a wallet decides which apps run inside Hup: the admin, and whoever the admin added. */
export const isAppReviewer = async (address) => isChatAdmin(address) || holdsRole(address, APP_REVIEWER)

// --- Writing ---

/**
 * Runs `work` with no other listing write beside it. The limit per wallet and the one listing per
 * link are both read before the write, so two requests at once would otherwise both pass.
 */
const alone = async (work) => {
  const db = await pool.getConnection()
  try {
    const [[lock]] = await db.query("SELECT GET_LOCK('hup-apps-listing', 5) AS held")
    if (lock.held !== 1) throw refusal('Hup is busy right now. Try again in a moment.', 503)
    try {
      return await work(db)
    } finally {
      await db.query("SELECT RELEASE_LOCK('hup-apps-listing')")
    }
  } finally {
    db.release()
  }
}

// A link a reviewer hid stays taken after its owner removes it, or listing it again would undo that
const expectFreeLink = async (db, url, exceptId = 0) => {
  const [rows] = await db.execute('SELECT url, hidden FROM apps WHERE (delisted = 0 OR hidden = 1) AND id <> ?', [exceptId])
  const taken = rows.find((row) => isSameLink(row.url, url))
  if (taken) throw refusal(taken.hidden ? 'A reviewer hid this link, so it can’t be listed.' : 'This link is already listed on Hup.')
}

/**
 * Lists an app. It is up at once as a link; running inside Hup waits for a reviewer.
 * @param {string} wallet
 * @param {object} values From checkListing.
 * @returns {Promise<number>} The new listing's id.
 */
export const listApp = (wallet, values) =>
  alone(async (db) => {
    const owner = normalizeAddress(wallet)
    const now = nowSeconds()

    if (!isChatAdmin(owner)) {
      // Counting what was removed today too: listing and removing in a loop is still filling it
      const [[{ used }]] = await db.execute('SELECT COUNT(*) AS used FROM apps WHERE owner = ? AND (delisted = 0 OR listed_at > ?)', [owner, now - DAY_S])
      if (used >= APPS_PER_WALLET) throw refusal(`A wallet can list ${APPS_PER_WALLET} apps. Remove one and try again tomorrow.`)
    }
    await expectFreeLink(db, values.url)

    const [result] = await db.execute(
      `INSERT INTO apps (network_id, app_category_id, owner, name, description, url, logo, repo, tags, aspect_ratio, status, listed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?)`,
      [values.networkId, values.categoryId, owner, values.name, values.description, values.url, values.logo, values.repo, values.tags.join(','), values.aspectRatio, now, now],
    )
    return result.insertId
  })

/**
 * Saves an owner's edit. Changing what a reviewer approved sends the app back to them.
 * @param {object} app The listing as it was read; an edit saved since then wins over this one.
 * @param {object} values From checkListing.
 * @returns {Promise<{needsReview: boolean}>}
 */
export const editApp = (app, values) =>
  alone(async (db) => {
    if (!isSameLink(app.url, values.url)) await expectFreeLink(db, values.url, app.id)

    const needsReview = changesReview(app, values)
    const [result] = await db.execute(
      `UPDATE apps
          SET name = ?, description = ?, url = ?, logo = ?, repo = ?, tags = ?, app_category_id = ?, network_id = ?, aspect_ratio = ?,
              ${needsReview ? 'embeddable = 0, reviewed_at = NULL,' : ''}
              updated_at = GREATEST(?, COALESCE(updated_at, 0) + 1)
        WHERE id = ? AND delisted = 0 AND updated_at <=> ?`,
      [values.name, values.description, values.url, values.logo, values.repo, values.tags.join(','), values.categoryId, values.networkId, values.aspectRatio, nowSeconds(), app.id, app.updatedAt],
    )
    if (!result.affectedRows) throw refusal('This listing changed while you were editing it. Reload the page and try again.')
    return { needsReview }
  })

/** Takes a listing down for good. Posts that embed it say it is no longer available. */
export const removeApp = async (id) => {
  await pool.execute("UPDATE apps SET delisted = 1, embeddable = 0, featured = 0, status = '0' WHERE id = ?", [id])
}

const REVIEW_WRITES = {
  approve: { set: 'embeddable = 1, reviewed_at = UNIX_TIMESTAMP()', when: "hidden = 0 AND status = '1'" },
  link: { set: 'embeddable = 0, reviewed_at = UNIX_TIMESTAMP()', when: 'hidden = 0' },
  hide: { set: "hidden = 1, embeddable = 0, featured = 0, reviewed_at = NULL, status = '0'", when: 'hidden = 0' },
  restore: { set: "hidden = 0, status = '1'", when: 'hidden = 1' },
  feature: { set: 'featured = 1', when: 'embeddable = 1' },
  unfeature: { set: 'featured = 0', when: 'featured = 1' },
}

/**
 * Applies a reviewer's decision to the listing they signed for, and only if it is still that one:
 * `updated_at` moves with every edit.
 * @param {string} action One of the actions in lib/apps.js.
 * @param {object} app The listing the signature was checked against.
 */
export const applyReview = async (action, app) => {
  const { set, when } = REVIEW_WRITES[action]
  const [result] = await pool.execute(`UPDATE apps SET ${set} WHERE id = ? AND delisted = 0 AND updated_at <=> ? AND ${when}`, [app.id, app.updatedAt])
  if (!result.affectedRows) throw refusal('This listing changed in the meantime. Reload the page and look again.')
}
