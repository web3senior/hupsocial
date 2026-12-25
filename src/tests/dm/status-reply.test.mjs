// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/dm/status-reply.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { ethers } from 'ethers'
import { sealPayload } from '@/lib/dm/dmEnvelope'
import { buildPayload, openRow } from '@/lib/dm/dmLines'

const ME = '0x1111111111111111111111111111111111111111'
const PEER = '0x2222222222222222222222222222222222222222'
const MY_KEY = '0x3333333333333333333333333333333333333333'
const PEER_KEY = '0x4444444444444444444444444444444444444444'

const topic = ethers.hexlify(ethers.randomBytes(32))
const contentSeed = ethers.hexlify(ethers.randomBytes(32))
// The same conversation as each side holds it: one room, each with its own sender key
const mine = { rooms: [{ topic, contentSeed, sender: { address: MY_KEY } }], parties: { me: ME, peer: PEER } }
const theirs = { rooms: [{ topic, contentSeed, sender: { address: PEER_KEY } }], parties: { me: PEER, peer: ME } }

/** Seals a payload and wraps it as the server would return the row. */
const rowFor = async (id, payload) => ({
  id,
  topic,
  senderKey: payload.senderKey,
  digest: `d${id}`,
  envelope: JSON.stringify(await sealPayload(contentSeed, topic, payload)),
  createdAt: '2026-12-25T10:00:00.000Z',
  editedAt: null,
})

const open = (row, side) => openRow(row, side.rooms, side.parties)

const STATUS = { status: true, sender: PEER, body: 'Merry Christmas' }

test('a reply to a status opens on both sides with the status quoted as its owner’s', async () => {
  const payload = buildPayload({ senderKey: MY_KEY, body: 'You too!', replyTo: STATUS, me: ME })
  assert.deepEqual(payload.replyTo, { status: true, from: 'peer', body: 'Merry Christmas' })

  const row = await rowFor(1, payload)
  const quote = { id: null, status: true, sender: PEER, body: 'Merry Christmas', gif: null, file: null, deleted: false }
  const sent = await open(row, mine)
  assert.equal(sent.body, 'You too!')
  assert.equal(sent.sender, ME)
  assert.deepEqual(sent.replyTo, quote)

  // The status is the reader's own here, and it still names them, not the writer
  const received = await open(row, theirs)
  assert.equal(received.sender, ME)
  assert.deepEqual(received.replyTo, quote)
})

test('whose status it was does not depend on how the wallet was written', async () => {
  const lower = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd'
  const payload = buildPayload({ senderKey: MY_KEY, body: 'note to self', replyTo: { ...STATUS, sender: ethers.getAddress(lower) }, me: lower })
  assert.equal(payload.replyTo.from, 'self')
})

test('the longest status fits the quote whole', async () => {
  const body = 'x'.repeat(160)
  const line = await open(await rowFor(2, buildPayload({ senderKey: MY_KEY, body: 'long one', replyTo: { ...STATUS, body }, me: ME })), theirs)
  assert.equal(line.replyTo.body, body)
})

test('a status quote without words, or with something else in their place, is dropped and the message kept', async () => {
  for (const [id, body] of [[3, ''], [4, undefined], [5, { nested: true }], [6, 42]]) {
    const payload = { ...buildPayload({ senderKey: PEER_KEY, body: 'hello', me: PEER }), replyTo: { status: true, from: 'peer', body } }
    const line = await open(await rowFor(id, payload), mine)
    assert.equal(line.body, 'hello')
    assert.equal(line.replyTo, null)
  }
})

test('a status quote carries nothing but its words, whatever the writer packed into it', async () => {
  const payload = {
    ...buildPayload({ senderKey: PEER_KEY, body: 'hello', me: PEER }),
    replyTo: { status: true, id: 7, from: 'self', body: 'y'.repeat(500), gif: 'https://media.giphy.com/media/abc/giphy.gif', file: { name: 'a.png', image: true } },
  }
  const line = await open(await rowFor(8, payload), mine)
  assert.deepEqual(line.replyTo, { id: null, status: true, sender: PEER, body: 'y'.repeat(160), gif: null, file: null, deleted: false })
})

test('a quoted line still opens as before, and is never taken for a status', async () => {
  const target = { id: 12, sender: PEER, body: 'see you tomorrow', gif: null, file: { name: 'plan.png', kind: 'image' } }
  const line = await open(await rowFor(9, buildPayload({ senderKey: MY_KEY, body: 'ok', replyTo: target, me: ME })), theirs)
  assert.deepEqual(line.replyTo, { id: 12, sender: PEER, body: 'see you tomorrow', gif: null, file: { name: 'plan.png', image: true, voice: false }, deleted: false })

  for (const [id, replyTo] of [[10, { from: 'peer', body: 'no id' }], [11, { id: 0, from: 'peer', body: 'bad id' }], [12, { id: 'x', from: 'peer' }], [13, { status: 'yes', from: 'peer', body: 'not a flag' }], [14, null]]) {
    const payload = { ...buildPayload({ senderKey: MY_KEY, body: 'ok', me: ME }), replyTo }
    assert.equal((await open(await rowFor(id, payload), theirs)).replyTo, null)
  }
})
