import test from 'node:test'
import assert from 'node:assert/strict'
import { vaultFeeStatus } from '@/lib/vaultFeeStatus'

const vault = '0x00000000000000000000000000000000000000aa'
const other = '0x00000000000000000000000000000000000000bb'
const read = (destination, supported = true) => vaultFeeStatus({ destination, supported, vault })

test('a matching locked recipient is a verified permanent creator fee connection', () => {
  const status = read({ recipient: vault.toUpperCase().replace('0X', '0x'), locked: true })
  assert.equal(status.connection, 'Fees connected')
  assert.equal(status.lock, 'Recipient locked')
  assert.equal(status.tone, 'locked')
})

test('a matching unlocked recipient remains changeable', () => {
  const status = read({ recipient: vault, locked: false })
  assert.equal(status.connection, 'Fees connected')
  assert.equal(status.lock, 'Recipient changeable')
  assert.equal(status.tone, 'changeable')
})

test('a locked recipient elsewhere never earns a vault commitment badge', () => {
  const status = read({ recipient: other, locked: true, kind: 'staking' })
  assert.equal(status.connection, 'Fees routed elsewhere')
  assert.equal(status.lock, 'Other recipient locked')
  assert.equal(status.tone, 'neutral')
})

test('split routing and underlying allocations are not inferred', () => {
  const status = read({ recipient: other, locked: true, kind: 'split' })
  assert.equal(status.connection, 'Split recipient · route unverified')
  assert.equal(status.tone, 'neutral')
})

test('unsupported sources and failed reads cannot claim verified or locked status', () => {
  assert.equal(read(null).connection, 'Verification unavailable')
  assert.equal(read(null).lock, 'Lock unknown')
  assert.equal(read({ recipient: vault, locked: true }, false).connection, 'Not verified')
  assert.equal(read({ recipient: vault, locked: true }, false).lock, 'Lock unknown')
})
