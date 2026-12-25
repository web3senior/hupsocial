// What counts as money sent to Hup, for featured spots and every other Hup shop.
//   pnpm apps:test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ethers } from 'ethers'
import { paidIn } from '@/lib/onchainPayment'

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
const read = (tx, logs = [], payer = PROFILE) => paidIn(tx, { logs }, payer, HUP)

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
