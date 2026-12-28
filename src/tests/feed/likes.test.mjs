// The faces on a post's picture and the number beside its heart come from one answer, so a face can't
// stand beside a number that doesn't count it. Run with `pnpm feed:test`. Nothing here touches a
// database.
import assert from 'node:assert/strict'
import test from 'node:test'

const VIEWER = `0x${'a1'.repeat(20)}`
const OTHER = `0x${'b2'.repeat(20)}`
const POST = { network_id: 42, id: 7 }

// Who likes the post. Answers the two questions the route asks about it
let likes = []
globalThis.__hupDbPool = {
  execute: async (sql, params) => {
    if (/information_schema/i.test(sql)) return [[]]
    assert.equal(sql.match(/\?/g).length, params.length)
    if (/AS viewer_liked/.test(sql)) return [[{ total: likes.length, viewer_liked: Number(likes.includes(params.at(-1))) }]]
    return [likes.map((wallet_address) => ({ wallet_address, liked_ts: '1767000000', display_name: null, profile_image: null }))]
  },
}

const { fetchLikes, likesUrl, likeStateKey, likeStateOf, unlessSending } = await import('@/lib/likeState')
const { GET } = await import('@/app/api/v1/networks/[networkId]/[postId]/likes/route')

// The browser's request, answered by the route itself
globalThis.fetch = (path) => {
  const url = new URL(path, 'https://hup.test')
  const [, networkId, postId] = url.pathname.match(/networks\/(\w+)\/(\w+)\/likes$/)
  return GET(new Request(url), { params: Promise.resolve({ networkId, postId }) })
}

const ask = (viewer, post = POST) => fetchLikes(likesUrl(post, viewer, 3))

test('an answer says who likes a post, how many do and whether the viewer is one of them', async () => {
  likes = [OTHER, VIEWER]
  const mine = await ask(VIEWER)
  assert.deepEqual(mine.likers.map((liker) => liker.wallet_address), [OTHER, VIEWER])
  assert.deepEqual(mine.state, { isLiked: true, likeCount: 2, isProcessing: false })

  likes = [OTHER]
  assert.deepEqual((await ask(VIEWER)).state, { isLiked: false, likeCount: 1, isProcessing: false })
  assert.deepEqual((await ask(null)).state, { isLiked: false, likeCount: 1, isProcessing: false })
})

test('a request that fails gives no number at all', async () => {
  await assert.rejects(ask(VIEWER, { network_id: 42, id: 'nothing' }), /Could not load/)
})

test('newer numbers wait while a like is being sent', () => {
  const newer = likeStateOf({ is_liked: false, total_likes: 4 })
  const sending = { isLiked: true, likeCount: 4, isProcessing: true }
  assert.equal(unlessSending(newer)(sending), sending)
  assert.equal(unlessSending(newer)({ ...sending, isProcessing: false }), newer)
  assert.equal(unlessSending(newer)(undefined), newer)
})

test('a row is read whichever way its endpoint writes it, and every viewer has a number of their own', () => {
  assert.deepEqual(likeStateOf({ is_liked: 1, total_likes: '3' }), { isLiked: true, likeCount: 3, isProcessing: false })
  assert.deepEqual(likeStateOf({}), { isLiked: false, likeCount: 0, isProcessing: false })
  assert.notEqual(likeStateKey(POST, VIEWER), likeStateKey(POST, undefined))
  assert.equal(likeStateKey({ network_id: 42 }, VIEWER), null)
})
