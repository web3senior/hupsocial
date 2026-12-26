import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { FetchRequest, verifyTypedData, Wallet } from 'ethers'
import { config } from '@/config/wagmi'
import { ensureBurnerMaster, ensureVaultUnlocked, getBurnerSigner, isBurnerUnlocked, openBurnerKey, opensStoredBurner } from '@/lib/burnerSession'
import { readBurnersAside, readStoredBurner, readUnlockedBurner, replaceBurner, writeBurner, writeUnlockedBurner } from '@/lib/burnerStorage'
import { startNewBurner, upgradeBurnerToV2 } from '@/lib/burnerUpgrade'
import { encryptData } from '@/lib/cryptoHelper'
import { KEY_LABELS } from '@/lib/keyDerivationV2.mjs'
import { clearMasterV2, deriveKeyFromMasterV2, ensureMasterV2, getCachedMasterV2, unlockMasterV2 } from '@/lib/keyVaultV2'
import { relayHupAction } from '@/lib/relayGasless'
import { setVaultUnlockHandler } from '@/lib/vaultUnlockBus'

// What becomes of an in-app wallet when its password is forgotten and another one takes its place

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

const storage = (name) => Object.defineProperty(globalThis, name, { configurable: true, value: new Storage() })
// A later visit: the vault and the wallet are locked, and only what was stored is still there
const newTab = () => {
  clearMasterV2()
  storage('sessionStorage')
}
globalThis.window = globalThis

const owner = new Wallet(`0x${'11'.repeat(32)}`)
const connectAs = (address) =>
  config.setState((state) => ({
    ...state,
    connections: new Map([['test', { accounts: [address], chainId: 42, connector: { id: 'test', name: 'Test', type: 'test', uid: 'test' } }]]),
    current: 'test',
    status: 'connected',
  }))

const signTypedDataAsync = async ({ domain, types, message }) => {
  const named = Object.fromEntries(Object.entries(types).filter(([name]) => name !== 'EIP712Domain'))
  return owner.signTypedData(domain, named, message)
}
const unlock = (passphrase, extra = {}) => unlockMasterV2({ address: owner.address, passphrase, signTypedDataAsync, ...extra })

// The dialog, played by whoever knows these passphrases; it takes the first one that is accepted
let asked = []
let known = []
const answer = async (context) => {
  asked.push(context)
  for (const passphrase of known) {
    try {
      const { masterHex } = await unlock(passphrase, { opens: context.opens, isNew: context.isNew })
      return context.opens || context.isNew ? { masterHex } : true
    } catch (error) {
      if (error.code !== 'WRONG_PASSPHRASE') throw error
    }
  }
  throw Object.assign(new Error('Password forgotten'), { code: 'PASSWORD_FORGOTTEN' })
}

/** The in-app wallet Settings makes with this passphrase, in a browser that has none. */
const makeWallet = async (passphrase) => {
  known = [passphrase]
  const masterHex = await ensureMasterV2({ reason: 'making' })
  const wallet = new Wallet(deriveKeyFromMasterV2(masterHex, KEY_LABELS.inAppWallet))
  writeBurner({ key: await encryptData(wallet.privateKey, masterHex), address: wallet.address, version: 'v2' })
  writeUnlockedBurner(wallet.privateKey)
  return wallet
}

const chainCalls = []
FetchRequest.registerGetUrl(async (request) => {
  const calls = JSON.parse(new TextDecoder().decode(request.body))
  const results = [calls].flat().map(({ id, method }) => {
    chainCalls.push(method)
    return { jsonrpc: '2.0', id, result: '0x0' }
  })
  return { statusCode: 200, statusMessage: 'OK', headers: { 'content-type': 'application/json' }, body: new TextEncoder().encode(JSON.stringify(Array.isArray(calls) ? results : results[0])) }
})
console.error = () => {} // a key tried with another passphrase says so, every time

beforeEach(() => {
  storage('localStorage')
  newTab()
  connectAs(owner.address)
  asked = []
  known = []
  chainCalls.length = 0
  setVaultUnlockHandler(answer)
})

test('a new wallet takes the place of one whose password is gone, and the old key stays locked in the browser', async () => {
  const old = await makeWallet('old')
  const stored = readStoredBurner()
  newTab()

  known = ['new']
  const { newAddress, isSame } = await startNewBurner({ owner: owner.address })
  assert.equal(isSame, false)
  assert.notEqual(newAddress, old.address)
  assert.equal(readStoredBurner().address, newAddress)
  assert.equal(readUnlockedBurner() && new Wallet(readUnlockedBurner()).address, newAddress, 'and is ready to sign')

  const [aside, ...others] = readBurnersAside()
  assert.equal(others.length, 0)
  assert.deepEqual({ address: aside.address, key: aside.key, version: aside.version }, stored, 'exactly as it was')
  assert.ok(!JSON.stringify(localStorage).includes(old.privateKey.slice(2)), 'and never in the clear')
  assert.equal(await openBurnerKey(aside, getCachedMasterV2()), null, 'the new password does not open it')

  newTab()
  known = ['new', 'old']
  const masterHex = await ensureMasterV2({ opens: async (candidate) => Boolean(await openBurnerKey(aside, candidate)) })
  assert.equal(await openBurnerKey(aside, masterHex), old.privateKey, 'the old one still does')
})

test('nothing changes until there is a new password', async () => {
  await makeWallet('old')
  const before = JSON.stringify(localStorage)
  newTab()
  known = []
  await assert.rejects(startNewBurner({ owner: owner.address }), { code: 'PASSWORD_FORGOTTEN' })
  assert.equal(JSON.stringify(localStorage), before)

  known = ['new']
  const stop = setVaultUnlockHandler(async (context) => {
    const result = await answer(context)
    connectAs(Wallet.createRandom().address)
    return result
  })
  await assert.rejects(startNewBurner({ owner: owner.address }), /Wallet changed/)
  stop()
  assert.equal(JSON.stringify(localStorage), before)
})

test('the old password, entered as the new one, just opens the wallet again', async () => {
  const old = await makeWallet('old')
  newTab()
  known = ['old']
  assert.deepEqual(await startNewBurner({ owner: owner.address }), { newAddress: old.address, isSame: true })
  assert.deepEqual(readBurnersAside(), [])
  assert.equal(readUnlockedBurner(), old.privateKey)
})

test('a wallet still open in this tab leaves nothing behind', async () => {
  const old = await makeWallet('old')
  clearMasterV2()
  known = ['new']
  const moved = []
  const { newAddress } = await startNewBurner({ owner: owner.address, onProgress: (result) => moved.push(result) })
  assert.notEqual(newAddress, old.address)
  assert.ok(moved.length > 5 && moved.every(({ status }) => status === 'empty'), 'every network was looked at')
  assert.ok(chainCalls.includes('eth_getBalance'))

  const [aside] = readBurnersAside()
  assert.equal(aside.address, old.address)
  assert.equal(await openBurnerKey(aside, getCachedMasterV2()), old.privateKey, 'the old key is under the new password')
})

test('a vault that is open with another password is not asked for a third one', async () => {
  const old = await makeWallet('old')
  newTab()
  known = ['agents']
  await unlock('agents', { isNew: true })
  localStorage.removeItem(Object.keys(localStorage).find((key) => key.includes('key_vault_v2_check'))) // started over in Settings
  await ensureMasterV2()
  asked = []
  const { newAddress } = await startNewBurner({ owner: owner.address })
  assert.equal(asked.length, 0)
  assert.notEqual(newAddress, old.address)
  assert.equal(newAddress, new Wallet(deriveKeyFromMasterV2(getCachedMasterV2(), KEY_LABELS.inAppWallet)).address)
})

test('a wallet still on its PIN goes on under the vault, whose password was never lost', async () => {
  known = ['vault']
  await ensureMasterV2()
  const old = Wallet.createRandom()
  writeBurner({ key: await encryptData(old.privateKey, 'ab'.repeat(32)), address: old.address })
  newTab()
  asked = []
  await startNewBurner({ owner: owner.address })
  assert.deepEqual(asked.map(({ isNew }) => Boolean(isNew)), [false])
  assert.equal(readBurnersAside()[0].version, 'v1')
  assert.equal(readStoredBurner().version, 'v2')
})

test('each thing opens with the password it was made with, and the vault keeps to its own', async () => {
  const old = await makeWallet('old')
  newTab()
  localStorage.removeItem(Object.keys(localStorage).find((key) => key.includes('key_vault_v2_check')))
  known = ['new']
  await ensureMasterV2()
  const vault = getCachedMasterV2()
  assert.equal(await opensStoredBurner(vault), false)

  known = ['new', 'old']
  asked = []
  await ensureVaultUnlocked({ reason: 'liking' })
  assert.equal(readUnlockedBurner(), old.privateKey)
  assert.equal(getCachedMasterV2(), vault, 'opening it did not touch the vault')
  await ensureBurnerMaster({ reason: 'again' })
  assert.equal(asked.length, 1, 'and the second time it is still open')

  newTab()
  known = ['new']
  await assert.rejects(ensureVaultUnlocked(), { code: 'PASSWORD_FORGOTTEN' })
  await ensureMasterV2()
  assert.equal(getCachedMasterV2(), vault)
})

test('an ownerless key says nothing about the password, and is only copied when it is replaced', async () => {
  const other = Wallet.createRandom()
  const locked = await encryptData(other.privateKey, 'cd'.repeat(32))
  const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
  const slot = { [`${prefix}burner_key`]: locked, [`${prefix}burner_address`]: other.address, [`${prefix}burner_key_version`]: 'v2' }
  for (const [key, value] of Object.entries(slot)) localStorage.setItem(key, value)

  known = ['mine']
  await startNewBurner({ owner: owner.address })
  for (const [key, value] of Object.entries(slot)) assert.equal(localStorage.getItem(key), value)
  assert.equal(readBurnersAside()[0].address, other.address)

  storage('localStorage')
  newTab()
  for (const [key, value] of Object.entries(slot)) localStorage.setItem(key, value)
  await assert.rejects(ensureVaultUnlocked(), { code: 'NO_SESSION_KEY' }, 'another wallet’s, not a wrong password')
  assert.equal(readStoredBurner(), null)
})

test('importing or upgrading keeps the key that was there', async () => {
  const first = await makeWallet('one')
  const imported = Wallet.createRandom()
  const lock = async (wallet) => ({ key: await encryptData(wallet.privateKey, getCachedMasterV2()), address: wallet.address })
  replaceBurner(await lock(imported))
  assert.deepEqual(readBurnersAside().map(({ address }) => address), [first.address])
  replaceBurner(await lock(imported))
  assert.equal(readBurnersAside().length, 1, 'the same wallet locked anew replaces nothing')

  await upgradeBurnerToV2({ masterV2Hex: getCachedMasterV2(), oldPrivateKey: imported.privateKey })
  assert.deepEqual(readBurnersAside().map(({ address }) => address), [imported.address, first.address], 'the latest first')
})

test('a tab that still has the replaced key open does not sign with it', async () => {
  await makeWallet('one')
  assert.equal(isBurnerUnlocked(), true)
  const next = Wallet.createRandom()
  replaceBurner({ key: await encryptData(next.privateKey, 'ef'.repeat(32)), address: next.address }) // as another tab would
  assert.equal(readUnlockedBurner(), null)
  assert.equal(isBurnerUnlocked(), false)
})

test('another wallet in the same tab sees none of it', async () => {
  await makeWallet('one')
  replaceBurner({ key: await encryptData(Wallet.createRandom().privateKey, 'ef'.repeat(32)), address: Wallet.createRandom().address })
  connectAs(Wallet.createRandom().address)
  assert.equal(readStoredBurner(), null)
  assert.deepEqual(readBurnersAside(), [])
})

// --- Replaced from another tab while its password is asked for here ---

const chain = config.chains.find(({ id }) => id === 42)
const nowSeconds = () => BigInt(Math.floor(Date.now() / 1000))
const FORWARD_REQUEST = {
  ForwardRequest: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'gas', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint48' },
    { name: 'data', type: 'bytes' },
  ],
}

/** Somebody at the prompt of a locked wallet makes a new one in another tab, then answers with its password. */
const replaceWhileAsked = (passphrase) => {
  const elsewhere = {}
  setVaultUnlockHandler(async (context) => {
    setVaultUnlockHandler(answer)
    known = [passphrase]
    elsewhere.address = (await startNewBurner({ owner: owner.address })).newAddress
    newTab() // that tab's unlocked keys were never this one's
    return answer(context)
  })
  return elsewhere
}

const relay = (session, sent) => {
  const publicClient = {
    chain,
    getBlock: async () => ({ timestamp: nowSeconds() }),
    waitForTransactionReceipt: async () => ({ status: 'success' }),
    readContract: async ({ functionName }) => ({ isTrustedForwarder: true, nonces: 7n, userSessions: [session(), nowSeconds() + 1000n] })[functionName],
  }
  globalThis.fetch = async (url, { body }) => {
    sent.push(JSON.parse(body))
    return new Response(JSON.stringify({ success: true, txHash: `0x${'ab'.repeat(32)}` }))
  }
  return relayHupAction({ chain, publicClient, owner: owner.address, functionName: 'batchLike', args: [owner.address, [1n]], useSessionKey: true })
}

test('a wallet replaced from another tab while its password is asked for is the one that signs', async () => {
  const old = await makeWallet('old')
  newTab()
  const elsewhere = replaceWhileAsked('new')
  const signer = await getBurnerSigner(chain)
  assert.notEqual(elsewhere.address, old.address)
  assert.equal(signer.address, elsewhere.address)
})

test('and the one a sponsored action goes out from, once it may act on that network', async () => {
  const old = await makeWallet('old')
  newTab()
  const elsewhere = replaceWhileAsked('new')
  const sent = []
  await relay(() => elsewhere.address ?? old.address, sent)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].request.from, elsewhere.address)
  assert.equal(verifyTypedData({ name: sent[0].forwarderName, version: '1', chainId: 42, verifyingContract: sent[0].forwarderAddress }, FORWARD_REQUEST, sent[0].request, sent[0].signature), elsewhere.address)
})

test('without that it goes nowhere, and says the wallet is another one', async () => {
  const old = await makeWallet('old')
  newTab()
  replaceWhileAsked('new')
  const sent = []
  await assert.rejects(relay(() => old.address, sent), { code: 'RELAY_SIGNER_CHANGED' })
  assert.equal(sent.length, 0)
})
