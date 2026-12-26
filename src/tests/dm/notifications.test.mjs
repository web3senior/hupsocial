import test from 'node:test'
import assert from 'node:assert/strict'
import { sealPayload } from '@/lib/dm/dmEnvelope'
import { buildPayload, buildReactionPayload } from '@/lib/dm/dmLines'
import { incomingDmSenders } from '@/lib/dm/dmNotifications'

const me = '0x1111111111111111111111111111111111111111'
const address = '0x2222222222222222222222222222222222222222'
const senderKey = '0x3333333333333333333333333333333333333333'
const room = {
  topic: '0x' + 'ab'.repeat(32),
  contentSeed: '0x' + 'cd'.repeat(32),
  sender: { address: '0x4444444444444444444444444444444444444444' },
}
const contact = { address, rooms: [room] }
const message = buildPayload({ senderKey, body: 'Hello', me: address })

async function check(options = {}, payload = message) {
  const last = {
    id: 8,
    topic: room.topic,
    senderKey: payload.senderKey,
    envelope: JSON.stringify(await sealPayload(room.contentSeed, room.topic, payload)),
  }
  return incomingDmSenders({
    me,
    conversations: [contact],
    before: new Map([[room.topic, { last: { id: 7 }, unread: 1 }]]),
    heads: new Map([[room.topic, { last, unread: 1 }]]),
    reads: {},
    ...options,
  })
}

test('a newer incoming line counts even when the unread count stays flat', async () => {
  assert.deepEqual(await check(), [address])
  assert.deepEqual(await check({ activePeer: me }), [address])
  assert.deepEqual(await check({ activePeer: address }), [])
})

test('initial inbox and repeated polls are quiet, including existing requests', async () => {
  assert.deepEqual(await check({ before: new Map() }), [])
  assert.deepEqual(await check({ before: new Map(), conversations: [{ ...contact, isRequest: true }] }), [])
  assert.deepEqual(await check({ before: new Map([[room.topic, { last: { id: 8 } }]]) }), [])
  assert.deepEqual(await check({ reads: { [room.topic]: 8 } }), [])
})

test('the first line of a newly discovered request can trigger a card', async () => {
  const request = { ...contact, isRequest: true, newRequest: true }
  assert.deepEqual(await check({ before: new Map(), conversations: [request] }), [address])
})

test('outgoing lines, reactions and unreadable rows never trigger message cards', async () => {
  assert.deepEqual(await check({}, buildPayload({ senderKey: room.sender.address, body: 'Mine', me })), [])
  assert.deepEqual(await check({}, buildReactionPayload({ senderKey, target: { id: 7 }, emoji: '❤️' })), [])
  const last = { id: 8, topic: room.topic, senderKey, envelope: '{}' }
  assert.deepEqual(await check({ heads: new Map([[room.topic, { last, unread: 1 }]]) }), [])
})
