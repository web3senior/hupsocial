// Runs every list that can carry a post's words against the real table layouts, with a deleted post
// in them. Temporary tables stand in for the real ones on this connection alone and vanish with it.
//   DELETED_POSTS_DB_TEST=1 node --env-file=.env --import ./src/tests/achievements/loader.mjs --test src/tests/deleted-posts/*.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import mysql from 'mysql2/promise'
import './next-cache.mjs'

const TABLES = ['posts', 'users', 'tips', 'store_sales', 'task_bounties']
const AUTHOR = `0x${'a1'.repeat(20)}`
const FAN = `0x${'b2'.repeat(20)}`
const TOKEN = `0x${'0'.repeat(40)}`

const LIVE = 1
const DELETED = 2
const REPOST_OF_LIVE = 3
const REPOST_OF_DELETED = 4
const LIVE_WORDS = 'words that are still up'
const DELETED_WORDS = 'words their author deleted'

test('no read gives out the words of a deleted post', { skip: process.env.DELETED_POSTS_DB_TEST !== '1' }, async (t) => {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  })
  t.after(() => connection.end())

  // An empty table proves the stand-in is the one being written to
  for (const table of TABLES) {
    await connection.query(`CREATE TEMPORARY TABLE stand_in_${table} LIKE ${table}`)
    await connection.query(`ALTER TABLE stand_in_${table} RENAME TO ${table}`)
    const [[{ total }]] = await connection.query(`SELECT COUNT(*) AS total FROM ${table}`)
    assert.equal(total, 0, `${table} is still the real table`)
  }

  const [[{ id: networkId }]] = await connection.query('SELECT id FROM networks ORDER BY id LIMIT 1')
  const insert = (table, row) => connection.query(`INSERT INTO ${table} SET ?`, [row])
  const event = (post_id) => ({ network_id: networkId, post_id, tx_hash: `0x${post_id}`, log_index: 0, block_number: 1 })
  const publish = (id, text, more = {}) => insert('posts', {
    id,
    network_id: networkId,
    wallet_address: AUTHOR,
    content: JSON.stringify({ elements: [{ type: 'text', data: { text } }] }),
    created_at: new Date(),
    ...more,
  })

  // Named, so no list goes looking for their profiles onchain
  await insert('users', { wallet_address: AUTHOR, name: 'Author' })
  await insert('users', { wallet_address: FAN, name: 'Fan' })
  await publish(LIVE, LIVE_WORDS)
  await publish(DELETED, DELETED_WORDS, { is_deleted: 1 })
  await publish(REPOST_OF_LIVE, '', { is_repost: LIVE })
  await publish(REPOST_OF_DELETED, '', { is_repost: DELETED })
  for (const postId of [LIVE, DELETED]) {
    await insert('tips', { ...event(postId), tipper: FAN, creator: AUTHOR, token: TOKEN, amount: '1', tipped_at: 1 })
    await insert('store_sales', { ...event(postId), seller: AUTHOR, buyer: FAN, payment_token: TOKEN, unit_price: '1', quantity: 1, amount: '1', sold_at: 1 })
    await insert('task_bounties', { ...event(postId), contract_address: TOKEN, poster: AUTHOR, category: 'test', payment_token: TOKEN, reward_per_slot: '1', slots: 1, deadline: 1, posted_at: 1 })
  }

  globalThis.__hupDbPool = { execute: connection.execute.bind(connection), query: connection.query.bind(connection) }
  globalThis.fetch = async () => { throw new Error('this test stays offline') }

  const get = async (route, query = '', params = {}) => {
    const { GET } = await import(`@/app/${route}/route.js`)
    const response = await GET(new Request(`http://localhost/?${query}`), { params: Promise.resolve(params) })
    const body = await response.text()
    assert.ok(!body.includes(DELETED_WORDS), `${route}?${query} gives out the deleted words`)
    return { status: response.status, body }
  }
  const rowsOf = ({ status, body }) => {
    assert.equal(status, 200)
    assert.ok(body.includes(LIVE_WORDS), 'the live post is missing too, so this proves nothing')
    const { data } = JSON.parse(body)
    return data.rows ?? data
  }
  const post = (postId) => ({ networkId: String(networkId), postId: String(postId) })

  await t.test('the post itself', async () => {
    assert.equal((await get('api/v1/networks/[networkId]/[postId]', '', post(LIVE))).status, 200)
    assert.equal((await get('api/v1/networks/[networkId]/[postId]', '', post(DELETED))).status, 404)
    assert.equal((await get('networks/[networkId]/[postId]/markdown', '', post(DELETED))).status, 404)
    assert.equal((await get('networks/[networkId]/[postId]/embed', '', post(DELETED))).status, 404)
  })

  await t.test('the feed, and a repost whose original is gone', async () => {
    const rows = rowsOf(await get('api/v1/networks/posts', `wallet_address=${AUTHOR}`))
    const byId = new Map(rows.map((row) => [Number(row.id), row]))
    assert.deepEqual([...byId.keys()].sort(), [LIVE, REPOST_OF_LIVE, REPOST_OF_DELETED])
    assert.equal(byId.get(REPOST_OF_LIVE).repost_original.id, LIVE)
    assert.equal(byId.get(REPOST_OF_DELETED).repost_original ?? null, null)
  })

  await t.test('search, in both orders', async () => {
    for (const order of ['', '&sort=top']) {
      const rows = rowsOf(await get('api/v1/search', `q=words${order}`))
      assert.deepEqual(rows.map((row) => Number(row.id)), [LIVE])
    }
  })

  await t.test('tips and sales, which stay in the record without the words', async () => {
    for (const source of ['tips', 'bazaar']) {
      const rows = rowsOf(await get('api/v1/users/[address]/revenue', `source=${source}`, { address: AUTHOR }))
      assert.equal(rows.length, 2)
      assert.equal(rows.find((row) => Number(row.post_id) === DELETED).content, null)
    }
  })

  await t.test('tasks, which stay listed without the words', async () => {
    const rows = rowsOf(await get('api/v1/tasks', `status=all&poster=${AUTHOR}`))
    assert.equal(rows.length, 2)
    assert.equal(rows.find((row) => Number(row.post_id) === DELETED).post_text, '')
  })
})
