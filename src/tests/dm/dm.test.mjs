// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/dm/*.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { ethers } from 'ethers'
import {
  cleanPublicKey,
  deriveContactsKey,
  deriveContactsSeed,
  deriveRoom,
  deriveSavedRoom,
  deriveTopicSenderKey,
  isSamePublicKey,
  keyBindingMessage,
  publicKeyOf,
  signPossession,
  verifyPossession,
} from '@/lib/dm/dmKeys'
import { dropReplays, isAuthentic, openBytes, openJson, openPayload, openRequest, sealBytes, sealJson, sealPayload, sealRequest } from '@/lib/dm/dmEnvelope'
import { dmActionMessage } from '@/lib/dm/dmSignature'
import { createLimiter } from '@/lib/dm/dmLimits'
import { deriveEvmKeyV2, KEY_LABELS } from '@/lib/keyDerivationV2.mjs'

const ALICE = `0x${'a1'.repeat(32)}`
const BOB = `0x${'b2'.repeat(32)}`
const CAROL = `0x${'c3'.repeat(32)}`
const ALICE_WALLET = '0x00000000000000000000000000000000000a11ce'

test('the messages key has its own label and a pinned vector', () => {
  const master = new Uint8Array(32).fill(7)
  const key = deriveEvmKeyV2(master, KEY_LABELS.dm)
  // Pinned on first run. If this changes, every wallet's conversations moved.
  assert.equal(key, '0x8fcf540a4b6d9e5232f8bc0a40660a77581d91619335b722e48a32299fddba86')
  assert.notEqual(key, deriveEvmKeyV2(master, KEY_LABELS.inAppWallet))
  assert.notEqual(key, deriveEvmKeyV2(master, KEY_LABELS.agent(0)))
})

test('both sides derive the same room, and nobody else does', () => {
  const fromAlice = deriveRoom(ALICE, publicKeyOf(BOB))
  const fromBob = deriveRoom(BOB, publicKeyOf(ALICE))
  assert.deepEqual(fromAlice, fromBob)
  assert.notEqual(deriveRoom(CAROL, publicKeyOf(BOB)).topic, fromAlice.topic)
  assert.match(fromAlice.topic, /^0x[0-9a-f]{64}$/)
})

test('the content seed is not the topic and not a hash of it', () => {
  const room = deriveRoom(ALICE, publicKeyOf(BOB))
  assert.notEqual(room.contentSeed, room.topic)
  assert.notEqual(room.contentSeed, ethers.keccak256(room.topic))
  assert.notEqual(room.contentSeed, ethers.keccak256(ethers.concat([room.topic, ethers.toUtf8Bytes('content-encryption')])))
})

test('a wallet signs each conversation as a different sender, the same on every device', () => {
  const withBob = deriveRoom(ALICE, publicKeyOf(BOB)).topic
  const withCarol = deriveRoom(ALICE, publicKeyOf(CAROL)).topic
  const first = deriveTopicSenderKey(ALICE, withBob)
  assert.deepEqual(first, deriveTopicSenderKey(ALICE, withBob))
  assert.notEqual(first.address, deriveTopicSenderKey(ALICE, withCarol).address)
  assert.notEqual(first.address, deriveTopicSenderKey(BOB, withBob).address)
  assert.notEqual(first.address, ethers.computeAddress(ALICE).toLowerCase())
})

test('saved messages and the contacts keys hang off the private key alone', () => {
  assert.deepEqual(deriveSavedRoom(ALICE), deriveSavedRoom(ALICE))
  assert.notEqual(deriveSavedRoom(ALICE).topic, deriveSavedRoom(BOB).topic)
  assert.notEqual(deriveContactsKey(ALICE).address, deriveContactsKey(BOB).address)
  assert.notEqual(deriveContactsSeed(ALICE), deriveContactsKey(ALICE).privKeyHex)
})

test('a payload opens only with its room key and only in its own topic', async () => {
  const room = deriveRoom(ALICE, publicKeyOf(BOB))
  const envelope = await sealPayload(room.contentSeed, room.topic, { body: 'gm' })
  assert.deepEqual(await openPayload(deriveRoom(BOB, publicKeyOf(ALICE)).contentSeed, room.topic, envelope), { body: 'gm' })
  assert.equal(await openPayload(deriveRoom(CAROL, publicKeyOf(BOB)).contentSeed, room.topic, envelope), null)
  assert.equal(await openPayload(room.contentSeed, deriveSavedRoom(ALICE).topic, envelope), null)
  assert.equal(await openPayload(room.contentSeed, room.topic, { ...envelope, ciphertext: `${envelope.ciphertext.slice(0, -2)}00` }), null)
  assert.ok(!JSON.stringify(envelope).includes('gm'))
})

test('a line counts as its sender’s only when the payload names the key that relayed it', () => {
  const sender = deriveTopicSenderKey(ALICE, deriveRoom(ALICE, publicKeyOf(BOB)).topic).address
  assert.equal(isAuthentic({ senderKey: sender }, sender), true)
  assert.equal(isAuthentic({ senderKey: sender }, sender.toUpperCase().replace('0X', '0x')), true)
  assert.equal(isAuthentic({ senderKey: sender }, deriveContactsKey(CAROL).address), false)
  assert.equal(isAuthentic({}, sender), false)
})

test('a ciphertext posted a second time is dropped, the first kept', () => {
  const lines = [
    { id: 4, topic: 't', iv: '0xaa' },
    { id: 9, topic: 't', iv: '0xaa' },
    { id: 5, topic: 't', iv: '0xbb' },
    { id: 'pending-1', topic: 't', iv: '0xaa' },
  ]
  assert.deepEqual(dropReplays(lines).map((line) => line.id), [4, 5, 'pending-1'])
})

test('attachments and the contacts list seal and open', async () => {
  const seed = deriveRoom(ALICE, publicKeyOf(BOB)).contentSeed
  const bytes = new Uint8Array([1, 2, 3, 4, 5])
  const sealed = await sealBytes(seed, bytes)
  assert.equal(sealed.data.length, bytes.length + 16)
  assert.deepEqual(await openBytes(seed, sealed.iv, sealed.data), bytes)
  await assert.rejects(openBytes(deriveContactsSeed(CAROL), sealed.iv, sealed.data))

  const book = { contacts: [{ address: ALICE_WALLET, keys: [publicKeyOf(BOB)] }] }
  const blob = await sealJson(deriveContactsSeed(ALICE), book)
  assert.deepEqual(await openJson(deriveContactsSeed(ALICE), blob), book)
  assert.equal(await openJson(deriveContactsSeed(BOB), blob), null)
  assert.ok(!blob.includes(ALICE_WALLET))
})

test('a request opens for its recipient and reads as noise to anyone else', async () => {
  const payload = await sealRequest(publicKeyOf(BOB), ALICE_WALLET)
  assert.equal(ethers.dataLength(payload), 82)
  assert.equal(await openRequest(BOB, payload), ALICE_WALLET)
  assert.equal(await openRequest(CAROL, payload), null)
  assert.notEqual(payload, await sealRequest(publicKeyOf(BOB), ALICE_WALLET))
})

test('only the holder of a key can publish it', () => {
  const publicKey = publicKeyOf(ALICE)
  const signature = signPossession(ALICE, { address: ALICE_WALLET, publicKey })
  assert.equal(verifyPossession({ address: ALICE_WALLET, publicKey, signature }), true)
  // Bob cannot publish Alice's key under his wallet, nor reuse her proof under another wallet
  assert.equal(verifyPossession({ address: ALICE_WALLET, publicKey, signature: signPossession(BOB, { address: ALICE_WALLET, publicKey }) }), false)
  assert.equal(verifyPossession({ address: '0x0000000000000000000000000000000000000b0b', publicKey, signature }), false)
})

test('public keys are held to points on the curve', () => {
  assert.equal(cleanPublicKey(publicKeyOf(ALICE)), publicKeyOf(ALICE).toLowerCase())
  assert.equal(cleanPublicKey(`0x04${'00'.repeat(64)}`), null)
  assert.equal(cleanPublicKey('0x1234'), null)
  assert.equal(isSamePublicKey(publicKeyOf(ALICE), publicKeyOf(ALICE).toUpperCase().replace('0X', '0x')), true)
  assert.equal(isSamePublicKey(publicKeyOf(ALICE), publicKeyOf(BOB)), false)
})

test('signed strings name the wallet, the key and the action they are for', () => {
  const binding = keyBindingMessage({ address: ALICE_WALLET.toUpperCase().replace('0X', '0x'), publicKey: publicKeyOf(ALICE), issuedAt: 5 })
  assert.ok(binding.includes(`Wallet: ${ALICE_WALLET}`))
  assert.ok(binding.includes(`Key: ${publicKeyOf(ALICE).toLowerCase()}`))
  assert.equal(dmActionMessage('send', ['0xtopic', 'cid'], 9), 'hup-dm:v1\nsend\n0xtopic\ncid\n9')
  assert.notEqual(dmActionMessage('send', ['a', 'b'], 9), dmActionMessage('edit', ['a', 'b'], 9))
})

test('the limiter caps a key per window and frees it when the window ends', () => {
  const limiter = createLimiter()
  const caps = { perMinute: 2 }
  assert.equal(limiter.hit('k', caps, 0), 0)
  assert.equal(limiter.hit('k', caps, 1), 0)
  assert.ok(limiter.hit('k', caps, 2) > 0)
  assert.equal(limiter.hit('other', caps, 2), 0)
  assert.equal(limiter.hit('k', caps, 60_001), 0)
  // A missing key (no IP reported) is never capped
  assert.equal(limiter.hit(null, caps, 0), 0)
})
