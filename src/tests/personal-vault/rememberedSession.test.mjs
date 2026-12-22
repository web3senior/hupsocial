import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Wallet } from 'ethers'
import { forgetSocialSession, openSocialSigner, reconcileSocialSession, rememberedUntil, rememberSocialSession, SESSION_SECONDS } from '@/lib/rememberedSession'
import { sealToDevice, unsealFromDevice } from '@/lib/deviceSeal'

// Exercise real Web Crypto with in-memory browser storage for this test process.
const request = (result) => {
  const operation = { result }
  queueMicrotask(() => operation.onsuccess())
  return operation
}

let deviceKey
const store = {
  get: () => request(deviceKey),
  put(key) {
    deviceKey = structuredClone(key)
    return request('device')
  },
}
globalThis.indexedDB = {
  open: () => request({ transaction: () => ({ objectStore: () => store }) }),
}

class Storage {
  getItem(key) {
    return this[key] ?? null
  }

  setItem(key, value) {
    this[key] = value
  }

  removeItem(key) {
    delete this[key]
  }
}

const wallet = Wallet.createRandom()
const session = {
  owner: Wallet.createRandom().address,
  burnerAddress: wallet.address,
  chainId: 42,
  expiresAt: BigInt(Math.floor(Date.now() / 1000) + SESSION_SECONDS * 2),
}
const remember = (scope = session) => rememberSocialSession(scope, wallet.privateKey, () => true)
const open = (scope = session) => openSocialSigner(scope, 'hup', 'batchLike')

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new Storage() })
})

test('opt-in seals only the session key and never extends its one-year deadline', async (t) => {
  const now = Date.now()
  t.mock.timers.enable({ apis: ['Date'], now })
  assert.equal(await open(), null)
  const until = await remember()
  assert.equal(until, now + 365 * 86400000)
  assert.equal(deviceKey.extractable, false)
  assert.ok(!JSON.stringify(localStorage).includes(wallet.privateKey.slice(2)))
  t.mock.timers.tick(1000)
  assert.equal((await open()).address, wallet.address)
  assert.equal(rememberedUntil(session), until)
  t.mock.timers.tick(until - Date.now())
  assert.equal(await open(), null)
  assert.deepEqual(Object.keys(localStorage), [])
})

test('earlier contract expiry wins and invalid or changed sessions cannot opt in', async () => {
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 60)
  assert.equal(await remember({ ...session, expiresAt }), Number(expiresAt) * 1000)
  forgetSocialSession(session.owner)
  await assert.rejects(remember({ ...session, expiresAt: 0n }))
  await assert.rejects(remember({ ...session, burnerAddress: session.owner }))
  await assert.rejects(rememberSocialSession(session, wallet.privateKey, () => false))
  assert.equal(await open(), null)
})

test('only the intended social actions can use a remembered key', async () => {
  await remember()
  for (const action of ['create', 'update', 'deleteContent', 'batchLike', 'unlike']) {
    assert.equal((await openSocialSigner(session, 'hup', action)).address, wallet.address)
  }
  for (const action of ['createPoll', 'vote']) {
    assert.equal((await openSocialSigner(session, 'polls', action)).address, wallet.address)
  }
  for (const action of ['authorizeSession', 'revokeSession', 'transfer', 'vote']) {
    assert.equal(await openSocialSigner(session, 'hup', action), null)
  }
  assert.equal(await openSocialSigner(session, 'other', 'create'), null)
})

test('binds records to owner, chain, address and authenticated expiration', async () => {
  await remember()
  assert.equal(await open({ ...session, owner: wallet.address }), null)
  assert.equal(await open({ ...session, chainId: 1 }), null)
  assert.equal(await open({ ...session, burnerAddress: session.owner }), null)
  const [slot] = Object.keys(localStorage)
  const record = JSON.parse(localStorage.getItem(slot))
  localStorage.setItem(slot, JSON.stringify({ ...record, until: record.until + 1 }))
  assert.equal(await open(), null)
  assert.equal(rememberedUntil(session), null)
})

test('forgetting one network or an entire wallet leaves other accounts untouched', async () => {
  const second = { ...session, chainId: 1 }
  const other = { ...session, owner: Wallet.createRandom().address }
  await remember()
  await remember(second)
  await remember(other)
  forgetSocialSession(session.owner, session.chainId)
  assert.equal(await open(), null)
  assert.ok(await open(second))
  forgetSocialSession(session.owner)
  assert.equal(await open(second), null)
  assert.ok(await open(other))
})

test('device seals for existing consumers still round-trip without context', async () => {
  const sealed = await sealToDevice(wallet.privateKey)
  assert.equal(await unsealFromDevice(sealed), wallet.privateKey)
})

test('a remote revocation or replacement ends consent, even for the same signing address', async () => {
  await remember()
  reconcileSocialSession({ ...session, active: true })
  assert.ok(await open())
  reconcileSocialSession({ ...session, active: false })
  assert.equal(await open(), null)
  await remember()
  reconcileSocialSession({ ...session, active: true, expiresAt: session.expiresAt + 1n })
  assert.equal(await open(), null)
})

test('forgetting while the browser is opening a saved key cancels the restore', async () => {
  await remember()
  const pending = open()
  forgetSocialSession(session.owner)
  assert.equal(await pending, null)
})
