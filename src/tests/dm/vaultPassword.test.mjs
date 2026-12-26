import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Wallet } from 'ethers'
import { KEY_LABELS } from '@/lib/keyDerivationV2.mjs'
import { adoptMasterV2, clearMasterV2, deriveKeyFromMasterV2, ensureMasterV2, getCachedMasterV2, hasDeviceCheck, unlockMasterV2 } from '@/lib/keyVaultV2'
import { setVaultUnlockHandler } from '@/lib/vaultUnlockBus'

// What makes a password right: this device's own check, or the one thing it is asked to open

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

const newTab = () => {
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: new Storage() })
  clearMasterV2()
}
const newBrowser = () => {
  newTab()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new Storage() })
}
globalThis.window ??= {}
beforeEach(newBrowser)

const wallet = new Wallet(`0x${'11'.repeat(32)}`)
let signatures = 0
const signTypedDataAsync = async ({ domain, types, message }) => {
  signatures += 1
  const named = Object.fromEntries(Object.entries(types).filter(([name]) => name !== 'EIP712Domain'))
  return wallet.signTypedData(domain, named, message)
}
const unlock = (passphrase, extra = {}) => unlockMasterV2({ address: wallet.address, passphrase, signTypedDataAsync, ...extra })
const keyOf = (masterHex) => deriveKeyFromMasterV2(masterHex, KEY_LABELS.dm)
const opensWhat = (masterHex) => (candidate) => keyOf(candidate) === keyOf(masterHex)
const wrong = { code: 'WRONG_PASSPHRASE' }

/** The master a password makes, worked out in a browser that is then forgotten. */
const masterOf = async (passphrase) => {
  newBrowser()
  const { masterHex } = await unlock(passphrase)
  newBrowser()
  return masterHex
}

test('a password is held against what it should open, in a browser that knows none', async () => {
  const opens = opensWhat(await masterOf('right'))
  await assert.rejects(unlock('wrong', { opens }), wrong)
  assert.equal(hasDeviceCheck(wallet.address), false, 'a wrong password leaves nothing behind')
  assert.equal(getCachedMasterV2(), null)

  signatures = 0
  const { masterHex } = await unlock('right', { opens })
  assert.equal(signatures, 1, 'the key it opens is proof enough')
  assert.equal(getCachedMasterV2(), masterHex)
  assert.equal(hasDeviceCheck(wallet.address), true)
})

test('without anything to hold it against, a first password is signed for twice', async () => {
  signatures = 0
  await unlock('any')
  assert.equal(signatures, 2)
})

test('a password for one thing leaves a vault that has another one alone', async () => {
  const opens = opensWhat(await masterOf('messages'))
  await unlock('agents')
  const vault = getCachedMasterV2()

  await assert.rejects(unlock('agents', { opens }), wrong, 'the open vault does not open it either')
  const { masterHex } = await unlock('messages', { opens })
  assert.equal(opens(masterHex), true)
  assert.equal(getCachedMasterV2(), vault)
  newTab()
  await assert.rejects(unlock('messages'), wrong, 'the vault still goes by its own')
  await unlock('agents')
})

test('a new password changes nothing until it is adopted', async () => {
  await unlock('old')
  const old = getCachedMasterV2()
  const { masterHex } = await unlock('new', { isNew: true })
  assert.notEqual(masterHex, old, 'the open vault is not mistaken for the new password')
  assert.equal(getCachedMasterV2(), old)

  await adoptMasterV2(wallet.address, masterHex)
  assert.equal(getCachedMasterV2(), masterHex)
  newTab()
  await assert.rejects(unlock('old'), wrong)
  await unlock('new')
})

test('a password for something else is asked for once in a tab, until it is locked or left alone', async (t) => {
  const opens = opensWhat(await masterOf('messages'))
  // What decides may have to be decrypted first, so the answer can take its time
  const opensLater = async (masterHex) => opens(masterHex)
  let asked = 0
  const stop = setVaultUnlockHandler(async (context) => {
    asked += 1
    const { masterHex } = await unlock('messages', { opens: context.opens })
    return { masterHex }
  })
  t.after(stop)

  await unlock('agents')
  await assert.rejects(unlock('agents', { opens: opensLater }), wrong)
  const vault = getCachedMasterV2()
  const first = await ensureMasterV2({ opens: opensLater })
  assert.equal(await ensureMasterV2({ opens: opensLater }), first)
  assert.equal(asked, 1)
  assert.equal(await ensureMasterV2(), vault, 'it never stands in for the vault')

  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  t.mock.timers.tick(20 * 60_000)
  await ensureMasterV2({ opens: opensLater })
  t.mock.timers.tick(20 * 60_000)
  await ensureMasterV2({ opens: opensLater })
  assert.equal(asked, 1, 'every use starts the half hour again')
  t.mock.timers.tick(31 * 60_000)
  await ensureMasterV2({ opens: opensLater })
  assert.equal(asked, 2)

  clearMasterV2()
  await ensureMasterV2({ opens: opensLater })
  assert.equal(asked, 3, 'locking the vault locks it too')
})

test('the open vault answers for itself only when it opens what is asked for', async () => {
  const opens = opensWhat(await masterOf('messages'))
  const asked = []
  const stop = setVaultUnlockHandler(async (context) => {
    asked.push(context.reason)
    const { masterHex } = await unlock('messages', { opens: context.opens, isNew: context.isNew })
    return context.opens || context.isNew ? { masterHex } : true
  })

  await unlock('agents')
  assert.equal(opens(await ensureMasterV2({ reason: 'messages', opens })), true)
  assert.deepEqual(asked, ['messages'], 'a vault with another password asks')
  await ensureMasterV2({ reason: 'agents' })
  assert.deepEqual(asked, ['messages'], 'and stays open for the rest')

  newBrowser()
  await unlock('messages')
  await ensureMasterV2({ reason: 'again', opens })
  assert.deepEqual(asked, ['messages'], 'the right one is not asked for twice')
  stop()
})
