import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Wallet } from 'ethers'
import {
  isDmKeyRemembered,
  keepDmKey,
  lastDmPublicKey,
  lockAllDmKeys,
  lockDmKey,
  readDmKey,
  restoreDmKey,
  subscribeDmKey,
  syncDmKey,
} from '@/lib/dm/dmKeyStore'
import { publicKeyOf } from '@/lib/dm/dmKeys'
import { sealToDevice } from '@/lib/deviceSeal'

// Real Web Crypto over in-memory browser storage, as the remembered in-app wallet session is tested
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

const storageListeners = new Set()
globalThis.window = {
  addEventListener: (name, listener) => name === 'storage' && storageListeners.add(listener),
  removeEventListener: (name, listener) => storageListeners.delete(listener),
}

const DAY = 24 * 60 * 60 * 1000
const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
const deviceSlot = (address) => `${prefix}dm_key_device_${address.toLowerCase()}`
const newTab = () => Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: new Storage() })
const newBrowser = () => {
  newTab()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new Storage() })
}

const alice = Wallet.createRandom()
const bob = Wallet.createRandom()
const KEY = Wallet.createRandom().privateKey
const OTHER_KEY = Wallet.createRandom().privateKey

beforeEach(newBrowser)

test('a key opened once reopens in every later tab, however much later', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  assert.equal(await restoreDmKey(alice.address), null)
  assert.equal(await keepDmKey(alice.address, KEY), true)
  assert.equal(readDmKey(alice.address), KEY)

  t.mock.timers.tick(400 * DAY)
  newTab()
  assert.equal(readDmKey(alice.address), null)
  assert.equal(isDmKeyRemembered(alice.address), true)
  assert.equal(await restoreDmKey(alice.address), KEY)
  assert.equal(readDmKey(alice.address), KEY)
})

test('the device copy is sealed: neither the key nor a password is in it', async () => {
  await keepDmKey(alice.address, KEY)
  assert.equal(deviceKey.extractable, false)
  assert.ok(!JSON.stringify(localStorage).toLowerCase().includes(KEY.slice(2).toLowerCase()))
  assert.deepEqual(Object.keys(JSON.parse(localStorage.getItem(deviceSlot(alice.address)))).sort(), ['bound', 'sealed'])
})

test('another browser asks for the password', async () => {
  await keepDmKey(alice.address, KEY)
  newBrowser()
  assert.equal(isDmKeyRemembered(alice.address), false)
  assert.equal(await restoreDmKey(alice.address), null)
})

test('a copied record opens neither in another browser nor for another wallet', async () => {
  await keepDmKey(alice.address, KEY)
  const record = localStorage.getItem(deviceSlot(alice.address))

  newTab()
  localStorage.setItem(deviceSlot(bob.address), record)
  assert.equal(await restoreDmKey(bob.address), null)

  // Site data copied without the browser's own key
  const kept = deviceKey
  newBrowser()
  localStorage.setItem(deviceSlot(alice.address), JSON.stringify({ sealed: JSON.stringify({ v: 1, iv: btoa('x'.repeat(12)), data: btoa('y'.repeat(48)) }), bound: true }))
  assert.equal(await restoreDmKey(alice.address), null)
  assert.equal(deviceKey, kept)
})

test('locking one wallet leaves the others open', async () => {
  await keepDmKey(alice.address, KEY)
  await keepDmKey(bob.address, OTHER_KEY)
  lockDmKey(alice.address)
  assert.equal(readDmKey(alice.address), null)
  assert.equal(await restoreDmKey(alice.address), null)
  assert.equal(readDmKey(bob.address), OTHER_KEY)
  lockAllDmKeys()
  newTab()
  assert.equal(await restoreDmKey(bob.address), null)
})

test('a lock leaves nothing but the public half, which the directory shows to everybody', async () => {
  await keepDmKey(alice.address, KEY)
  lockDmKey(alice.address)
  assert.equal(lastDmPublicKey(alice.address), publicKeyOf(KEY).toLowerCase())
  assert.deepEqual(Object.values(localStorage), [publicKeyOf(KEY).toLowerCase()])
  assert.deepEqual(Object.values(sessionStorage), [])
  assert.equal(lastDmPublicKey(bob.address), null)
})

test('a lock while the copy is being opened wins', async () => {
  await keepDmKey(alice.address, KEY)
  newTab()
  const opening = restoreDmKey(alice.address)
  lockDmKey(alice.address)
  assert.equal(await opening, null)
  assert.equal(readDmKey(alice.address), null)
})

test('a lock in one tab closes the others, and an unlock tells them', async () => {
  const heard = []
  const unsubscribe = subscribeDmKey((wallet, { lockedElsewhere }) => heard.push({ wallet, lockedElsewhere }))
  await keepDmKey(alice.address, KEY)
  assert.deepEqual(heard, [{ wallet: alice.address.toLowerCase(), lockedElsewhere: false }])

  // The other tab removed the device copy; the browser tells this one
  localStorage.removeItem(deviceSlot(alice.address))
  for (const listener of storageListeners) listener({ key: deviceSlot(alice.address), newValue: null })
  assert.equal(readDmKey(alice.address), null)
  assert.equal(heard.length, 2)
  assert.equal(heard[1].lockedElsewhere, true)

  for (const listener of storageListeners) listener({ key: deviceSlot(alice.address), newValue: '{}' })
  assert.equal(heard.length, 3)
  assert.equal(heard[2].lockedElsewhere, false)
  unsubscribe()
  assert.equal(storageListeners.size, 0)
})

test('a new tab says when it has opened messages from the device copy, and only then', async () => {
  await keepDmKey(alice.address, KEY)
  newTab()
  const heard = []
  const unsubscribe = subscribeDmKey((wallet) => heard.push(wallet))
  await restoreDmKey(alice.address)
  assert.deepEqual(heard, [alice.address.toLowerCase()])
  // Already open, or nothing to open: a listener that asks again on every word would never stop
  await restoreDmKey(alice.address)
  await restoreDmKey(bob.address)
  assert.equal(heard.length, 1)
  unsubscribe()
})

test('a tab that slept through a lock lets go of its key when it wakes', async () => {
  await keepDmKey(alice.address, KEY)
  syncDmKey(alice.address)
  assert.equal(readDmKey(alice.address), KEY)
  localStorage.removeItem(deviceSlot(alice.address))
  syncDmKey(alice.address)
  assert.equal(readDmKey(alice.address), null)
})

test('a browser that cannot seal keeps messages open for the tab, and waking does not lock it', async () => {
  const { indexedDB } = globalThis
  const subtle = Object.getPrototypeOf(crypto.subtle)
  const { encrypt } = subtle
  subtle.encrypt = () => Promise.reject(new Error('unavailable'))
  try {
    assert.equal(await keepDmKey(alice.address, KEY), true)
  } finally {
    subtle.encrypt = encrypt
    globalThis.indexedDB = indexedDB
  }
  assert.equal(isDmKeyRemembered(alice.address), false)
  syncDmKey(alice.address)
  assert.equal(readDmKey(alice.address), KEY)
})

test('a copy from when it lapsed after 7 days is carried over, or asks once more if it had lapsed', async () => {
  const old = async (expiresAt) => localStorage.setItem(deviceSlot(alice.address), JSON.stringify({ sealed: await sealToDevice(KEY), expiresAt }))

  await old(Date.now() + DAY)
  assert.equal(await restoreDmKey(alice.address), KEY)
  const record = JSON.parse(localStorage.getItem(deviceSlot(alice.address)))
  assert.equal(record.expiresAt, undefined)
  assert.equal(record.bound, true)
  newTab()
  assert.equal(await restoreDmKey(alice.address), KEY)

  newTab()
  await old(Date.now() - 1)
  assert.equal(await restoreDmKey(alice.address), null)
  assert.equal(isDmKeyRemembered(alice.address), false)
})
