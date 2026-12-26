import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Wallet, ethers } from 'ethers'
import { cleanRecoveryCode, deriveRecoveryCode, deriveRecoveryKeys, publicKeyOf } from '@/lib/dm/dmKeys'
import { openWithRecoveryCode, recoveryCodeFor } from '@/lib/dm/dmRecovery'
import { readDmKey } from '@/lib/dm/dmKeyStore'
import { withContact, withPinned, withRecoverySeen, withoutContact } from '@/lib/dm/dmBook'

// The server's two tables, as the vault and keys routes answer for them
let vaults
let keys
let writes
globalThis.fetch = async (path, init = {}) => {
  const url = new URL(path, 'https://test')
  const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
  if (url.pathname === '/api/v1/dm/keys') {
    const wanted = url.searchParams.get('addresses').split(',')
    return reply({ keys: keys.filter((record) => wanted.includes(record.address)) })
  }
  if (init.method === 'PUT') {
    const { owner, ciphertext, version } = JSON.parse(init.body)
    writes += 1
    if (version <= (vaults.get(owner)?.version ?? 0)) return reply({ error: 'stale' }, 409)
    vaults.set(owner, { ciphertext, version })
    return reply({ version })
  }
  return reply(vaults.get(url.searchParams.get('owner')) ?? { ciphertext: null, version: 0 })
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

const newBrowser = () => {
  for (const name of ['sessionStorage', 'localStorage']) Object.defineProperty(globalThis, name, { configurable: true, value: new Storage() })
}

const alice = Wallet.createRandom().address.toLowerCase()
const bob = Wallet.createRandom().address.toLowerCase()
const KEY = `0x${'5a'.repeat(32)}`
const publish = (address, key) => {
  keys = [...keys.filter((record) => record.address !== address), { address, publicKey: publicKeyOf(key).toLowerCase() }]
}

beforeEach(() => {
  newBrowser()
  vaults = new Map()
  keys = []
  writes = 0
})

test('a code is the same every time, and pinned', () => {
  // If this changes, every code people have written down stops working
  assert.equal(deriveRecoveryCode(KEY, '0x00000000000000000000000000000000000a11ce'), '40EM-A291-4E30-J458-KEBV-HVGG')
  assert.match(deriveRecoveryCode(KEY, alice), /^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/)
  assert.notEqual(deriveRecoveryCode(KEY, alice), deriveRecoveryCode(KEY, bob))
})

test('a code reads the same however it was typed', () => {
  const code = 'A0B1-C2D3-E4F5-G6H7-J8K9-MNPQ'
  assert.equal(cleanRecoveryCode(code), code)
  assert.equal(cleanRecoveryCode('  aob1 c2d3 e4f5—g6h7 j8k9mnpq\n'), code)
  assert.equal(cleanRecoveryCode('AoBi-C2D3-E4F5-G6H7-J8K9-MNPQ'), code)
  assert.equal(cleanRecoveryCode('AOBL-C2D3-E4F5-G6H7-J8K9-MNPQ'), code)
  for (const bad of ['', null, undefined, code.slice(0, -1), `${code}Z`, code.replace('Q', 'U')]) assert.equal(cleanRecoveryCode(bad), null)
})

test('a code opens messages in a browser that has never seen them', async () => {
  publish(alice, KEY)
  const code = await recoveryCodeFor(alice, KEY)
  assert.equal(readDmKey(alice), null)
  assert.equal(await openWithRecoveryCode(alice, code.toLowerCase().replaceAll('-', ' ')), KEY)
  assert.equal(readDmKey(alice), KEY)
})

test('asking for the code again writes nothing', async () => {
  const code = await recoveryCodeFor(alice, KEY)
  assert.equal(await recoveryCodeFor(alice, KEY), code)
  assert.equal(writes, 1)
})

test('a sealed copy that no longer opens is written again', async () => {
  const code = await recoveryCodeFor(alice, KEY)
  const { slot } = deriveRecoveryKeys(code, alice)
  vaults.set(slot.address, { ciphertext: 'damaged', version: 3 })
  await recoveryCodeFor(alice, KEY)
  assert.equal(vaults.get(slot.address).version, 4)
  publish(alice, KEY)
  assert.equal(await openWithRecoveryCode(alice, code), KEY)
})

test('the server is given nothing that opens messages or names the wallet', async () => {
  const code = await recoveryCodeFor(alice, KEY)
  const kept = JSON.stringify([...vaults])
  for (const secret of [KEY.slice(2), alice.slice(2), code, code.replaceAll('-', '')]) assert.equal(kept.toLowerCase().includes(secret.toLowerCase()), false)
})

test('a wrong code, another wallet and half a code are refused, and nothing is kept', async () => {
  publish(alice, KEY)
  publish(bob, `0x${'6b'.repeat(32)}`)
  const code = await recoveryCodeFor(alice, KEY)
  const typo = `${code.slice(0, -1)}${code.endsWith('7') ? '8' : '7'}`
  await assert.rejects(openWithRecoveryCode(alice, typo), { code: 'RECOVERY_CODE_WRONG' })
  await assert.rejects(openWithRecoveryCode(bob, code), { code: 'RECOVERY_CODE_WRONG' })
  await assert.rejects(openWithRecoveryCode(alice, code.slice(0, 9)), { code: 'RECOVERY_CODE_INCOMPLETE' })
  assert.equal(readDmKey(alice), null)
  assert.equal(readDmKey(bob), null)
})

test('a code from before starting over does not bring the old key back', async () => {
  const code = await recoveryCodeFor(alice, KEY)
  publish(alice, ethers.hexlify(ethers.randomBytes(32)))
  await assert.rejects(openWithRecoveryCode(alice, code), { code: 'RECOVERY_CODE_WRONG', message: /started over/ })
  assert.equal(readDmKey(alice), null)
})

test('a code already offered stays noted through every other change to the book', () => {
  const start = { contacts: [], ignored: [], pinned: [] }
  const changes = [withRecoverySeen(), withContact(bob, publicKeyOf(KEY)), withPinned(bob, true), withoutContact(bob)]
  assert.equal(changes.reduce((book, change) => change(book), start).recoverySeen, true)
})
