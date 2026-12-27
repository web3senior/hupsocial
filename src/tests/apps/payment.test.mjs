// What counts as money sent to Hup, for featured spots and every other Hup shop.
//   pnpm apps:test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ethers } from 'ethers'
import { claimTreasuryReceipt, isProfilePayment, paidIn } from '@/lib/onchainPayment'

const PROFILE = '0x1111111111111111111111111111111111111111'
const RELAYER = '0x2222222222222222222222222222222222222222'
const HUP = '0x3333333333333333333333333333333333333333'
const PRICE = 23n * 10n ** 18n

const EXECUTED = ethers.id('Executed(uint256,address,uint256,bytes4)')
const number = (value) => ethers.toBeHex(value, 32)
const selector = (bytes = '0x00000000') => ethers.zeroPadBytes(bytes, 32)

// The two versions of the log that Universal Profiles have shipped with
const newLog = ({ from = PROFILE, to = HUP, value = 0n, call, operation = 0 }) => ({ address: from, topics: [EXECUTED, number(operation), ethers.zeroPadValue(to, 32), selector(call)], data: number(value) })
const oldLog = ({ from = PROFILE, to = HUP, value = 0n, call, operation = 0 }) => ({ address: from, topics: [EXECUTED, number(operation), ethers.zeroPadValue(to, 32), number(value)], data: selector(call) })

const wallet = (over) => ({ from: PROFILE, to: HUP, value: PRICE, ...over })
const relayed = { from: RELAYER, to: PROFILE, value: 0n }
const read = (tx, logs = [], payer = PROFILE, profiles = [PROFILE, RELAYER]) => paidIn(tx, { logs }, payer, HUP, profiles)

test('a wallet pays with a plain transfer', () => {
  assert.equal(read(wallet()), PRICE)
  assert.equal(read(wallet({ from: RELAYER })), 0n, 'someone else’s transfer is not this wallet’s')
  assert.equal(read(wallet({ to: RELAYER })), 0n, 'a transfer to someone else is not to Hup')
  assert.equal(read(wallet({ from: RELAYER }), [], null), PRICE, 'with no payer named, anyone’s counts')
})

for (const [version, log] of Object.entries({ new: newLog, old: oldLog })) {
  test(`a Universal Profile pays through execute (${version} log)`, () => {
    assert.equal(read(relayed, [log({ value: PRICE })]), PRICE)
    assert.equal(read(relayed, [log({ value: PRICE, call: '0xdeadbeef' })]), PRICE, 'money sent along with a call is still money')
    assert.equal(read(relayed, [log({ value: PRICE }), log({ value: 1n })]), PRICE + 1n)
    assert.equal(read(relayed, [log({ value: PRICE, from: RELAYER })]), 0n, 'another profile paid')
    assert.equal(read(relayed, [log({ value: PRICE, to: RELAYER })]), 0n, 'the money went elsewhere')
    assert.equal(read(relayed, [log({ value: PRICE, operation: 4 })]), 0n, 'a delegate call moves no money')
  })

  test(`calling Hup’s address without money pays nothing (${version} log)`, () => {
    // The called function’s selector shares the log with the amount, and was once read as the amount
    for (const call of ['0xdeadbeef', '0xffffffff', '0x00000001', '0x00000000']) assert.equal(read(relayed, [log({ call })]), 0n, call)
  })
}

// --- Whose logs count ---

const KEY_MANAGER = '0x4444444444444444444444444444444444444444'
const SOMEBODY = '0x5555555555555555555555555555555555555555'
const proxyTo = (address) => `0x363d3d373d3d3d363d73${address.slice(2)}5af43d82803e903d91602b57fd5bf3`
const PROFILE_CODES = ['0x52c90985af970d4e0dc26cb5d052505278af32a9', '0x3024d38ea2434ba6635003dc1bdc0dab5882ed4f'].map(proxyTo)
const KEY_MANAGER_CODES = ['0xa75684d7d048704a2db851d05ba0c3cbe226264c', '0x2fe3aed98684e7351ad2d408a43ce09a738bf8a4'].map(proxyTo)

/** A chain with these contracts on it. `target` is the profile every Key Manager says it is for. */
const chainWith = (codes, target = PROFILE) => ({ getCode: async (address) => codes[address] ?? '0x', call: async () => ethers.zeroPadValue(target, 32) })
const believes = (tx, codes, { logs = [newLog({ value: PRICE })], target } = {}) => isProfilePayment(chainWith(codes, target), tx, { logs }, PROFILE)

test('a contract that only says it paid is not believed', async () => {
  assert.equal(read(relayed, [newLog({ value: PRICE })], PROFILE, []), 0n)
  assert.equal(read(relayed, [newLog({ value: PRICE })], null, []), 0n, 'nor when anyone may have paid')
  assert.equal(read(wallet(), [newLog({ value: PRICE })], PROFILE, []), PRICE, 'what was really sent still counts, once')

  // Code of its own, no code, an ordinary wallet acting through somebody's code, and a proxy to a contract that only looks like LUKSO's
  for (const code of ['0x6080604052', '0x', `0xef0100${SOMEBODY.slice(2)}`, proxyTo(SOMEBODY), `${PROFILE_CODES[0]}00`]) {
    assert.equal(await believes(relayed, { [PROFILE]: code }), false, code)
  }
})

test('a genuine Universal Profile is believed, however its transaction reached it', async () => {
  for (const code of PROFILE_CODES) {
    assert.equal(await believes(relayed, { [PROFILE]: code }), true, 'straight to the profile')
    for (const manager of KEY_MANAGER_CODES) assert.equal(await believes({ ...relayed, to: KEY_MANAGER }, { [PROFILE]: code, [KEY_MANAGER]: manager }), true, 'through its Key Manager')
  }
})

test('a profile that may have come after the payment is not believed', async () => {
  // Something else could have stood at its address, written the log and gone again in that one transaction
  const codes = { [PROFILE]: PROFILE_CODES[1], [KEY_MANAGER]: KEY_MANAGER_CODES[1], [SOMEBODY]: '0x6080604052' }
  assert.equal(await believes({ ...relayed, to: SOMEBODY }, codes), false, 'through a contract of somebody’s')
  assert.equal(await believes({ ...relayed, to: null }, codes), false, 'in a transaction that deploys something')
  assert.equal(await believes({ ...relayed, to: KEY_MANAGER }, codes, { target: SOMEBODY }), false, 'through the Key Manager of another profile')
})

test('a profile that ran somebody’s code as its own is not believed', async () => {
  const codes = { [PROFILE]: PROFILE_CODES[1] }
  const foreign = newLog({ operation: 4, to: SOMEBODY })
  assert.equal(await believes(relayed, codes, { logs: [foreign, newLog({ value: PRICE })] }), false)
  assert.equal(await believes(relayed, codes, { logs: [{ ...foreign, address: SOMEBODY }, newLog({ value: PRICE })] }), true, 'what another contract ran is no matter')
})

// --- One transfer, one thing ---

const TRANSFER = `0x${'Ab'.repeat(32)}`

/** The receipts as the database keeps them. `missing` is a database from before that table. */
const receiptBook = ({ missing = false } = {}) => {
  const rows = new Map()
  return {
    rows,
    execute: async (sql, [network, hash, purpose]) => {
      if (missing) throw Object.assign(new Error('no such table'), { code: 'ER_NO_SUCH_TABLE' })
      const key = `${network}:${hash}`
      if (sql.startsWith('INSERT') && !rows.has(key)) rows.set(key, purpose)
      return [[{ purpose: rows.get(key) }]]
    },
  }
}

test('a transfer pays in one shop only, whichever treasury it went to', async () => {
  const book = receiptBook()
  await claimTreasuryReceipt(book, 42, TRANSFER, HUP, 'apps')
  assert.deepEqual([...book.rows], [[`42:${TRANSFER.toLowerCase()}`, 'apps']])
  await claimTreasuryReceipt(book, 42, TRANSFER.toLowerCase(), HUP, 'apps')
  await assert.rejects(claimTreasuryReceipt(book, 42, TRANSFER, HUP, 'premium'), { status: 409 })
  await claimTreasuryReceipt(book, 8453, TRANSFER, HUP, 'premium')
})

test('without the table every shop but Patrons still sells', async () => {
  const before = process.env.PATRONS_TREASURY_ADDRESS
  process.env.PATRONS_TREASURY_ADDRESS = SOMEBODY
  try {
    await claimTreasuryReceipt(receiptBook({ missing: true }), 42, TRANSFER, HUP, 'apps')
    await assert.rejects(claimTreasuryReceipt(receiptBook({ missing: true }), 42, TRANSFER, SOMEBODY, 'patrons'), { code: 'ER_NO_SUCH_TABLE' })
  } finally {
    if (before === undefined) delete process.env.PATRONS_TREASURY_ADDRESS
    else process.env.PATRONS_TREASURY_ADDRESS = before
  }
  const broken = { execute: async () => Promise.reject(Object.assign(new Error('gone'), { code: 'ECONNRESET' })) }
  await assert.rejects(claimTreasuryReceipt(broken, 42, TRANSFER, HUP, 'apps'), { code: 'ECONNRESET' }, 'any other failure stops the sale')
})
