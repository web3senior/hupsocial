// Recording a launch retries only what may pass: a lagging RPC or a passing outage, never a refusal.
//   node --import ./src/tests/launchpad/loader.mjs --test src/tests/launchpad/recordLaunch.test.mjs
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { recordLaunch } from '@/lib/launchpad/recordLaunch'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** Answers each call with the next reply; a reply of null throws as a network failure would. */
function serve(replies) {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    const reply = replies[calls.length - 1]
    if (!reply) throw new TypeError('Failed to fetch')
    return { status: reply.status, json: async () => reply.json }
  }
  return calls
}

const options = { backoff: [1, 1, 1, 1], wait: async () => {} }
const body = { token: '0x186C770BFB232935ebEA0b23a22041839D09E944', creator: '0xa73Df4e0DFd29ebE07B0802429a7e325F1aB5446', params: {} }
const notYet = { status: 409, json: { success: false, error: 'The factory has no record of this launch yet; try again once the transaction confirms' } }
const listed = { status: 200, json: { success: true, data: { token: body.token, chains: [{ chainKey: 'arbitrum', status: 'launched' }] } } }

test('tries again while the factory record is not visible yet', async () => {
  const calls = serve([notYet, null, { status: 503, json: null }, listed])
  const data = await recordLaunch(body, options)
  assert.equal(data.chains[0].status, 'launched')
  assert.equal(calls.length, 4)
  assert.equal(calls[0].url, '/api/v1/launchpad')
  assert.deepEqual(calls[3].body, body)
})

test('a taken ticker is final', async () => {
  const calls = serve([{ status: 409, json: { success: false, error: '$TIMO is already taken on Hup' } }, listed])
  await assert.rejects(recordLaunch(body, options), /already taken/)
  assert.equal(calls.length, 1)
})

test('gives up after the last attempt with the last error', async () => {
  const calls = serve([notYet, notYet, notYet, notYet, notYet, listed])
  await assert.rejects(recordLaunch(body, options), /no record of this launch yet/)
  assert.equal(calls.length, 5)
})
