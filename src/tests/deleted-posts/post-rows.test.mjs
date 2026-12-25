// A deleted post keeps its row, and often its words, so every read has to leave it out itself.
//   node --import ./src/tests/achievements/loader.mjs --test src/tests/deleted-posts/*.test.mjs
import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import './next-cache.mjs'

const state = { posts: new Map(), down: false, afterRead: null, fetched: [], reply: null }

// Answers the single-post queries as the database would: a deleted row is left out only when the
// query itself asks for that
globalThis.__hupDbPool = {
  execute: async (sql, params) => {
    if (state.down) throw new Error('connect ECONNREFUSED')
    if (sql.includes('information_schema')) return [[]]
    const [id, networkId] = params.slice(-2)
    const row = state.posts.get(`${networkId}/${id}`)
    const leftOut = row?.is_deleted && /is_deleted = 0\s+LIMIT 1\s*$/.test(sql)
    const answer = [row && !leftOut ? [{ ...row }] : []]
    state.afterRead?.()
    return answer
  },
}
globalThis.fetch = async (url) => {
  state.fetched.push(String(url))
  return state.reply
}

const { readPostForPage, readPostRow, readPublicPost } = await import('@/lib/postRows')
const { getPostById } = await import('@/lib/api')

const publish = (id, text, more = {}) => {
  const content = JSON.stringify({ elements: [{ type: 'text', data: { text } }] })
  state.posts.set(`42/${id}`, { id, network_id: 42, is_deleted: 0, is_repost: null, content, ...more })
}
const remove = (id) => { state.posts.get(`42/${id}`).is_deleted = 1 }
const textOf = (post) => post?.content?.elements[0].data.text

beforeEach(() => {
  state.down = false
  state.afterRead = null
  state.fetched = []
})

test('a deleted post leaves its page at once, though an old copy is still cached', async () => {
  publish(1, 'first words')
  assert.equal(textOf(await readPostForPage('42', '1')), 'first words')

  remove(1)
  assert.equal(await readPostForPage('42', '1'), null)
  assert.equal(await readPostRow('42', '1'), null)
})

test('a repost outlives the post it frames, but not with that post inside', async () => {
  publish(2, 'framed words')
  publish(3, '', { is_repost: 2 })
  assert.equal(textOf((await readPostForPage('42', '3')).repost_original), 'framed words')

  remove(2)
  const cached = await readPostForPage('42', '3')
  assert.deepEqual([cached.id, cached.repost_original], [3, null])

  publish(4, '', { is_repost: 2 })
  const firstOpen = await readPostForPage('42', '4')
  assert.deepEqual([firstOpen.id, firstOpen.repost_original], [4, null])
})

test('a link opened before its post is indexed works as soon as it is', async () => {
  assert.equal(await readPostForPage('42', '5'), null)
  publish(5, 'late words')
  assert.equal(textOf(await readPostForPage('42', '5')), 'late words')
})

test('a post deleted while its page is being read is missing, not an error', async () => {
  publish(8, 'brief words')
  state.afterRead = () => remove(8)
  assert.equal(await readPostForPage('42', '8'), null)
})

test('a database that does not answer is not a missing post', async () => {
  publish(6, 'safe words')
  state.down = true
  await assert.rejects(readPostForPage('42', '6'), /ECONNREFUSED/)
  await assert.rejects(readPublicPost('42', '6'), /ECONNREFUSED/)
})

test('what is drawn from a post outside the app never asks for a deleted one', async () => {
  publish(7, 'public words')
  state.reply = Response.json({ success: true, data: { id: 7 } })
  assert.deepEqual(await readPublicPost('42', '7'), { id: 7 })
  assert.equal(state.fetched.length, 1)

  remove(7)
  assert.equal(await readPublicPost('42', '7'), null)
  assert.equal(state.fetched.length, 1)
})

test('the app can tell a missing post from a request that failed', async () => {
  state.reply = Response.json({ success: false, error: 'Post not found' }, { status: 404 })
  assert.deepEqual(await getPostById(42, 9), { success: false, data: null })

  state.reply = Response.json({ success: false }, { status: 500 })
  await assert.rejects(getPostById(42, 9), /Post fetch failed/)
})
