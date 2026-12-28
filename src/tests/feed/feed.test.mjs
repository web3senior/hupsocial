// What keeps the feed quick: quotes counted through a column of their own, one copy of a page for
// everybody without a wallet, and the NFT feed's way to its listings. Run with `pnpm feed:test`.
// Nothing here touches a database.
import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'

const MINUTE = 60_000
const VIEWER = `0x${'a1'.repeat(20)}`

// Answers every question with no rows, and keeps the questions
const db = { hasQuoteColumn: false, down: false, asked: [] }
globalThis.__hupDbPool = {
  execute: async (sql, params) => {
    if (/information_schema/i.test(sql)) return [params[1] === 'quote_of' && db.hasQuoteColumn ? [{ 1: 1 }] : []]
    db.asked.push(sql)
    if (db.down) throw new Error('connect ECONNREFUSED')
    return [[]]
  },
}

const { createBriefCache } = await import('@/lib/briefCache')
const { buildPostSelect } = await import('@/lib/feedPostQuery')
const { postRowSelect } = await import('@/lib/postRowQuery')
const { quotedIdSql } = await import('@/lib/quoteCount')
const { GET } = await import('@/app/api/v1/networks/posts/route')

const ask = (query) => GET(new Request(`https://hup.test/api/v1/networks/posts?${query}`))
const questions = async (work) => {
  db.asked = []
  await work()
  return db.asked.length
}

beforeEach(() => {
  db.down = false
  db.asked = []
})

// --- Counting quotes ---

test('quotes are read out of every post until the column is there, and looked up from then on', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const everyRead = async () => [await buildPostSelect(null), await buildPostSelect(VIEWER, true), await postRowSelect(true)]

  for (const sql of await everyRead()) assert.match(sql, /JSON_EXTRACT\(q\.content, '\$\.quoteOf'\)[^,]*as total_reposts/)
  assert.match(await quotedIdSql(), /JSON_VALUE\(p\.content, '\$\.quoteOf'\)/)

  db.hasQuoteColumn = true
  t.mock.timers.tick(5 * MINUTE)
  for (const sql of await everyRead()) {
    assert.match(sql, /q\.quote_of = p\.id AND q\.is_deleted = 0\) as total_reposts/)
    assert.doesNotMatch(sql, /q\.content/)
  }
  assert.equal(await quotedIdSql(), 'p.quote_of')
})

// --- The NFT feed ---

test('the NFT feed looks up the listing of each post, not the posts of each listing', async () => {
  await ask('page=1&limit=20&feed_type=nft')
  const sql = db.asked.find((question) => /nft_listings/.test(question))
  assert.match(sql, /p\.nft_listing_id IS NOT NULL AND \(\s*SELECT nl\.status FROM nft_listings nl\s[^()]*\) IN \(1, 2\)/)
})

// --- One copy for everybody without a wallet ---

test('readers without a wallet share one page for 20 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const perPage = await questions(() => ask('page=1&limit=20&network_id=1'))
  assert.ok(perPage > 0)

  // Asked at the same moment, then again later, with the parts of the address in another order
  assert.equal(await questions(() => Promise.all([ask('page=1&limit=20&network_id=2'), ask('page=1&limit=20&network_id=2')])), perPage)
  t.mock.timers.tick(19_000)
  assert.equal(await questions(() => ask('network_id=2&limit=20&page=1')), 0)
  assert.equal(await questions(() => ask('page=2&limit=20&network_id=2')), perPage)

  t.mock.timers.tick(2_000)
  assert.equal(await questions(() => ask('page=1&limit=20&network_id=2')), perPage)
})

test('a shared page says what a fresh one does', async () => {
  const [fresh, copy] = [await ask('page=1&limit=20&network_id=3'), await ask('page=1&limit=20&network_id=3')]
  assert.deepEqual([copy.status, [...copy.headers]], [fresh.status, [...fresh.headers]])
  assert.match(copy.headers.get('content-type'), /application\/json/)
  assert.match(copy.headers.get('cache-control'), /s-maxage=20\b/)
  assert.deepEqual(await copy.json(), await fresh.json())
})

test('a reader with a wallet always gets a page of their own', async () => {
  const query = `page=1&limit=20&network_id=4&viewer_address=${VIEWER}`
  const perPage = await questions(() => ask(query))
  assert.equal(await questions(() => ask(query)), perPage)
  assert.equal((await ask(query)).headers.get('cache-control'), 'private, no-store')
})

test('a page that failed is not handed to the next reader', async () => {
  db.down = true
  assert.equal((await ask('page=1&limit=20&network_id=5')).status, 500)
  db.down = false
  assert.equal((await ask('page=1&limit=20&network_id=5')).status, 200)
})

// --- The copies themselves ---

const answerOf = (body, status = 200) => async () => ({ status, body })

test('an answer that never comes holds nobody up for longer than a kept one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 })
  const read = createBriefCache({ ttlMs: 1000, maxEntries: 5, maxLength: 100 })
  read('page', () => new Promise(() => {}))
  t.mock.timers.tick(1000)
  assert.equal((await read('page', answerOf('late'))).body, 'late')
})

test('an answer too long to keep still reaches whoever asked while it was being built', async () => {
  const read = createBriefCache({ ttlMs: 1000, maxEntries: 5, maxLength: 4 })
  const both = await Promise.all([read('page', answerOf('too long')), read('page', answerOf('second'))])
  assert.deepEqual(both.map((answer) => answer.body), ['too long', 'too long'])
  assert.equal((await read('page', answerOf('next'))).body, 'next')
})

test('a build that throws reaches its readers and is forgotten', async () => {
  const read = createBriefCache({ ttlMs: 1000, maxEntries: 5, maxLength: 100 })
  await assert.rejects(read('page', async () => { throw new Error('no') }), /no/)
  assert.equal((await read('page', answerOf('fine'))).body, 'fine')
})

test('the oldest answer makes room for a new one', async () => {
  const read = createBriefCache({ ttlMs: 1000, maxEntries: 2, maxLength: 100 })
  for (const key of ['a', 'b', 'c']) await read(key, answerOf(key))
  assert.equal((await read('c', answerOf('again'))).body, 'c')
  assert.equal((await read('b', answerOf('again'))).body, 'b')
  assert.equal((await read('a', answerOf('again'))).body, 'again')
})
