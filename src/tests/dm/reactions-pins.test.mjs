// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/dm/reactions-pins.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { ethers } from 'ethers'
import { sealPayload } from '@/lib/dm/dmEnvelope'
import { buildPayload, buildReactionPayload, foldReactions, lineSummary, openRow, REACTION_PAYLOAD_VERSION } from '@/lib/dm/dmLines'
import { EMPTY_BOOK, MAX_PINNED, withContact, withPinned, withoutContact } from '@/lib/dm/dmBook'

const ME = '0x1111111111111111111111111111111111111111'
const PEER = '0x2222222222222222222222222222222222222222'

const room = {
  topic: ethers.hexlify(ethers.randomBytes(32)),
  contentSeed: ethers.hexlify(ethers.randomBytes(32)),
  sender: { address: '0x3333333333333333333333333333333333333333' },
}
const PEER_KEY = '0x4444444444444444444444444444444444444444'

/** Seals a payload and wraps it as the server would return the row. */
const rowFor = async (id, payload, senderKey) => ({
  id,
  topic: room.topic,
  senderKey,
  digest: `d${id}`,
  envelope: JSON.stringify(await sealPayload(room.contentSeed, room.topic, payload)),
  createdAt: '2026-11-14T10:00:00.000Z',
  editedAt: null,
})

const parties = { me: ME, peer: PEER }

test('a reaction seals and opens as a reaction line, never a message', async () => {
  const message = await openRow(await rowFor(1, buildPayload({ senderKey: PEER_KEY, body: 'see you tomorrow', me: PEER }), PEER_KEY), [room], parties)
  const payload = buildReactionPayload({ senderKey: room.sender.address, target: message, emoji: '❤️' })
  assert.equal(payload.v, REACTION_PAYLOAD_VERSION)

  const line = await openRow(await rowFor(2, payload, room.sender.address), [room], parties)
  assert.equal(line.kind, 'reaction')
  assert.deepEqual(line.reaction, { targetId: 1, emoji: '❤️', quote: 'see you tomorrow' })
  assert.equal(line.sender, ME)
})

test('a reaction outside the allowed set, or naming no line, does not open', async () => {
  const bad = { v: REACTION_PAYLOAD_VERSION, senderKey: PEER_KEY, react: { id: 1, emoji: '💩' } }
  assert.equal(await openRow(await rowFor(3, bad, PEER_KEY), [room], parties), null)
  const noTarget = { v: REACTION_PAYLOAD_VERSION, senderKey: PEER_KEY, react: { id: 0, emoji: '👍' } }
  assert.equal(await openRow(await rowFor(4, noTarget, PEER_KEY), [room], parties), null)
})

test('a reaction relayed by a key that did not write it is not shown', async () => {
  const payload = { v: REACTION_PAYLOAD_VERSION, senderKey: PEER_KEY, react: { id: 1, emoji: '👍' } }
  assert.equal(await openRow(await rowFor(5, payload, room.sender.address), [room], parties), null)
})

test('foldReactions hangs reactions on their lines and drops the reaction rows', () => {
  const lines = [
    { id: 1, kind: 'text', sender: PEER, body: 'hi' },
    { id: 2, kind: 'text', sender: ME, body: 'hello' },
    { id: 3, kind: 'reaction', sender: ME, reaction: { targetId: 1, emoji: '❤️' } },
    { id: 4, kind: 'reaction', sender: PEER, reaction: { targetId: 1, emoji: '❤️' } },
    { id: 5, kind: 'reaction', sender: PEER, reaction: { targetId: 1, emoji: '👍' } },
    // The same person twice on one emoji counts once
    { id: 6, kind: 'reaction', sender: PEER, reaction: { targetId: 1, emoji: '👍' } },
    // A reaction to a line that is not loaded shows nowhere
    { id: 7, kind: 'reaction', sender: PEER, reaction: { targetId: 99, emoji: '🔥' } },
  ]
  const folded = foldReactions(lines, ME)
  assert.deepEqual(folded.map((line) => line.id), [1, 2])
  // REACTIONS order: 👍 before ❤️
  assert.deepEqual(folded[0].reactions.map(({ emoji, count, mine }) => ({ emoji, count, mine })), [
    { emoji: '👍', count: 1, mine: false },
    { emoji: '❤️', count: 2, mine: true },
  ])
  assert.equal(folded[1].reactions, undefined)
})

test('a reaction reads as a reaction in the list preview', () => {
  assert.equal(lineSummary({ kind: 'reaction', reaction: { emoji: '😂', quote: 'that meme' } }), 'Reacted 😂 to "that meme"')
  assert.equal(lineSummary({ kind: 'reaction', reaction: { emoji: '😂', quote: '' } }), 'Reacted 😂')
})

test('pins: newest first, capped, and kept through other contact changes', () => {
  let book = EMPTY_BOOK
  for (let index = 0; index < MAX_PINNED + 2; index += 1) {
    const address = `0x${String(index + 1).padStart(40, 'a')}`
    book = withContact(address, null)(book)
    book = withPinned(address, true)(book)
  }
  assert.equal(book.pinned.length, MAX_PINNED)
  // The newest pin leads
  assert.equal(book.pinned[0], `0x${String(MAX_PINNED + 2).padStart(40, 'a')}`)

  const kept = book.pinned[1]
  book = withContact(PEER, null)(book)
  assert.ok(book.pinned.includes(kept), 'adding a contact keeps the pins')

  book = withPinned(kept, false)(book)
  assert.ok(!book.pinned.includes(kept))

  const removed = book.pinned[0]
  book = withoutContact(removed)(book)
  assert.ok(!book.pinned.includes(removed), 'a removed conversation is unpinned')
})
