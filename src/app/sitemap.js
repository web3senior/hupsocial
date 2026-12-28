import pool from '@/lib/db'
import { appPath } from '@/lib/apps'
import { readDirectory } from '@/lib/appsServer'
import { articlePath } from '@/lib/article'
import { albumPath, artistPath, songPath } from '@/config/music'
import { SKILLS } from '@/config/skills'
import { listAlbums, listArtists, listSongs } from '@/lib/music/server'
import { listPublicBaskets } from '@/lib/stocks/baskets'
import { loadMarket } from '@/lib/stocks/market'

/**
 * The site's sitemap.
 *
 * This replaced a hand-generated public/sitemap.xml that held a single URL, stamped 2025-10-03 —
 * every article, and every static route added since, was invisible to crawlers. A file under
 * public/ would shadow this route, which is why that one had to go rather than sit alongside it.
 *
 * Articles, reviewed apps, music, stocks and agent skills are the dynamic entries here: pages made
 * to be found in search, and few enough to count. Posts, profiles and markets are addressable too, but they number in the hundreds of
 * thousands and belong in their own paginated sitemaps (generateSitemaps) rather than bloating
 * this one past the 50,000-URL limit the protocol sets.
 */

/* Rebuilt at most this often. A sitemap is a hint to a crawler, not a live view, and the query
   below scans posts — paying for it on every request would be a self-inflicted load test. */
export const revalidate = 3600

/* Well inside the protocol's 50,000-URL ceiling, and far more articles than exist today. If this
   is ever the binding limit, the fix is generateSitemaps, not a bigger number. */
const ARTICLE_LIMIT = 5000

/* Songs, albums and artists, each */
const MUSIC_LIMIT = 5000

/* Everything reachable without an id. Deliberately hand-listed: the app has routes that should
   never be in an index (/compose, /settings, anything behind a wallet),
   and enumerating the app directory would sweep those in. */
const STATIC_ROUTES = [
  { path: '/', priority: 1, changeFrequency: 'hourly' },
  { path: '/shorts', priority: 0.8, changeFrequency: 'hourly' },
  { path: '/live', priority: 0.7, changeFrequency: 'hourly' },
  /* Above the other section indexes: it is the doorway to the pages here written to be found */
  { path: '/articles', priority: 0.9, changeFrequency: 'daily' },
  { path: '/apps', priority: 0.7, changeFrequency: 'daily' },
  { path: '/games', priority: 0.7, changeFrequency: 'daily' },
  { path: '/games/clash', priority: 0.6, changeFrequency: 'daily' },
  { path: '/games/sum-rush', priority: 0.6, changeFrequency: 'daily' },
  { path: '/games/odd-one', priority: 0.6, changeFrequency: 'daily' },
  { path: '/islands', priority: 0.7, changeFrequency: 'daily' },
  { path: '/music', priority: 0.8, changeFrequency: 'daily' },
  { path: '/radio', priority: 0.7, changeFrequency: 'daily' },
  { path: '/stocks', priority: 0.8, changeFrequency: 'daily' },
  { path: '/bazaar', priority: 0.7, changeFrequency: 'daily' },
  { path: '/launchpad', priority: 0.7, changeFrequency: 'hourly' },
  { path: '/launchpad/vaults', priority: 0.5, changeFrequency: 'daily' },
  { path: '/launchpad/bridge', priority: 0.4, changeFrequency: 'monthly' },
  { path: '/token', priority: 0.7, changeFrequency: 'weekly' },
  { path: '/communities', priority: 0.7, changeFrequency: 'daily' },
  { path: '/drops', priority: 0.7, changeFrequency: 'daily' },
  { path: '/tokenize', priority: 0.6, changeFrequency: 'weekly' },
  { path: '/fund', priority: 0.7, changeFrequency: 'daily' },
  { path: '/proposals', priority: 0.5, changeFrequency: 'daily' },
  { path: '/tasks', priority: 0.6, changeFrequency: 'daily' },
  { path: '/events', priority: 0.7, changeFrequency: 'daily' },
  { path: '/swap', priority: 0.6, changeFrequency: 'monthly' },
  { path: '/bridge', priority: 0.6, changeFrequency: 'monthly' },
  { path: '/ai', priority: 0.6, changeFrequency: 'monthly' },
  { path: '/agents/skills', priority: 0.6, changeFrequency: 'weekly' },
  { path: '/premium', priority: 0.6, changeFrequency: 'monthly' },
  { path: '/patrons', priority: 0.5, changeFrequency: 'weekly' },
  { path: '/activity', priority: 0.5, changeFrequency: 'hourly' },
  { path: '/leaderboard', priority: 0.6, changeFrequency: 'daily' },
  { path: '/achievements', priority: 0.6, changeFrequency: 'daily' },
  { path: '/nfts', priority: 0.7, changeFrequency: 'daily' },
  { path: '/nfts/audit', priority: 0.5, changeFrequency: 'monthly' },
  { path: '/p2p', priority: 0.7, changeFrequency: 'daily' },
  { path: '/polls', priority: 0.7, changeFrequency: 'daily' },
  { path: '/predict', priority: 0.7, changeFrequency: 'daily' },
  { path: '/networks', priority: 0.5, changeFrequency: 'weekly' },
  { path: '/help', priority: 0.4, changeFrequency: 'monthly' },
  { path: '/docs', priority: 0.5, changeFrequency: 'monthly' },
  { path: '/fees', priority: 0.4, changeFrequency: 'monthly' },
  { path: '/status', priority: 0.3, changeFrequency: 'daily' },
  { path: '/install', priority: 0.4, changeFrequency: 'monthly' },
  { path: '/privacy-policy', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/terms', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/cookies', priority: 0.2, changeFrequency: 'yearly' },
]

/**
 * Published articles, newest first.
 *
 * JSON_VALUE on an unindexed column means a scan, which is exactly why this route caches for an
 * hour rather than running per request. Returns [] on failure: a sitemap missing its articles is
 * a bad day for SEO, but a sitemap route that throws takes the whole file down with it.
 */
async function fetchArticles() {
  try {
    const [rows] = await pool.execute(
      `SELECT p.id, p.network_id, p.created_at,
              JSON_VALUE(p.content, '$.article.title') AS title
       FROM posts p
       WHERE p.is_deleted = 0
         AND JSON_VALID(p.content)
         AND JSON_VALUE(p.content, '$.article.bodyCid') IS NOT NULL
       ORDER BY p.created_at DESC
       LIMIT ${ARTICLE_LIMIT}`
    )
    return rows
  } catch (error) {
    console.error('[sitemap] could not list articles:', error.message)
    return []
  }
}

/** Listed apps a reviewer has looked at; until then their pages ask search engines to stay away. */
async function fetchApps() {
  try {
    return (await readDirectory()).apps.filter((app) => app.reviewedAt)
  } catch (error) {
    console.error('[sitemap] could not list apps:', error.message)
    return []
  }
}

/** One list of pages, or none of them when it can't be read: the rest of the sitemap still stands. */
async function listOrNone(what, read) {
  try {
    return await read()
  } catch (error) {
    console.error(`[sitemap] could not list ${what}:`, error.message)
    return []
  }
}

/** Every page that is out in Music. */
async function fetchMusicPaths() {
  const [songs, albums, artists] = await Promise.all([
    listOrNone('songs', async () => (await listSongs(pool, { limit: MUSIC_LIMIT })).songs),
    listOrNone('albums', async () => (await listAlbums(pool, { limit: MUSIC_LIMIT })).albums),
    listOrNone('artists', async () => (await listArtists(pool, { limit: MUSIC_LIMIT })).artists),
  ])
  return [...songs.map(({ id }) => songPath(id)), ...albums.map(({ id }) => albumPath(id)), ...artists.map(({ id }) => artistPath(id))]
}

/** Each stock that can be bought, and the baskets their owners made public. */
async function fetchStockPaths() {
  const [stocks, baskets] = await Promise.all([listOrNone('stocks', async () => (await loadMarket()).stocks), listOrNone('baskets', listPublicBaskets)])
  return [...stocks.map(({ ticker }) => `/stocks/market/${encodeURIComponent(ticker)}`), ...baskets.map(({ id }) => `/stocks/${id}`)]
}

export default async function sitemap() {
  const baseUrl = (process.env.NEXT_PUBLIC_BASE_URL || 'https://hup.social').replace(/\/$/, '')
  const [articles, apps, music, stocks] = await Promise.all([fetchArticles(), fetchApps(), fetchMusicPaths(), fetchStockPaths()])
  const listed = [
    ...music.map((path) => ({ path, priority: 0.6, changeFrequency: 'weekly' })),
    ...stocks.map((path) => ({ path, priority: 0.5, changeFrequency: 'daily' })),
    ...SKILLS.map(({ slug }) => ({ path: `/agents/skills/${slug}`, priority: 0.5, changeFrequency: 'monthly' })),
  ]

  return [
    ...[...STATIC_ROUTES, ...listed].map(({ path, priority, changeFrequency }) => ({
      url: `${baseUrl}${path}`,
      changeFrequency,
      priority,
    })),
    ...articles.map((row) => ({
      url: `${baseUrl}${articlePath(row.network_id, row.id, row.title)}`,
      lastModified: row.created_at ? new Date(row.created_at) : undefined,
      changeFrequency: 'monthly',
      /* Above the section indexes: an article is a destination, a listing page is a doorway */
      priority: 0.8,
    })),
    ...apps.map((app) => ({
      url: `${baseUrl}${appPath(app.id)}`,
      lastModified: new Date((app.updatedAt ?? app.reviewedAt) * 1000),
      changeFrequency: 'monthly',
      priority: 0.6,
    })),
  ]
}
