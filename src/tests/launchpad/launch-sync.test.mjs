import assert from 'node:assert/strict'
import test from 'node:test'
import { createLaunchSync } from '@/lib/launchpad/launchSync'

const launch = {
  token: '0x0000000000000000000000000000000000000001',
  creator: '0x0000000000000000000000000000000000000002',
  factory: '0x0000000000000000000000000000000000000003',
  chains: [
    { chainKey: 'base', chainId: 8453, status: 'launched' },
    { chainKey: 'robinhood', chainId: 4663, status: 'waiting' },
  ],
}
const record = { creator: launch.creator, positionTokenId: 42n, createdAt: 1794074333n }

test('repairs a waiting chain from its stored factory and leaves confirmed chains alone', async () => {
  const reads = []
  const writes = []
  const sync = createLaunchSync({
    readRecord: async (...args) => { reads.push(args); return record },
    saveChain: async (...args) => { writes.push(args) },
  })
  assert.equal(await sync(launch), true)
  assert.deepEqual(reads, [['robinhood', launch.token, launch.factory]])
  assert.deepEqual(writes, [[launch.token, 4663, record]])
})

test('shares concurrent checks and retries an unreadable chain after the cooldown', async () => {
  let clock = 0
  let reads = 0
  let writes = 0
  const sync = createLaunchSync({
    now: () => clock,
    readRecord: async () => { reads++; return reads === 1 ? null : record },
    saveChain: async () => { writes++ },
  })
  assert.deepEqual(await Promise.all([sync(launch), sync(launch)]), [false, false])
  assert.equal(reads, 1)
  await sync(launch)
  assert.equal(reads, 1)
  clock = 30_000
  assert.equal(await sync(launch), true)
  assert.equal(writes, 1)
})

test('rejects absent records, different creators and empty launch timestamps', async () => {
  for (const candidate of [null, { ...record, creator: launch.token }, { ...record, createdAt: 0n }]) {
    const sync = createLaunchSync({
      readRecord: async () => candidate,
      saveChain: async () => assert.fail('unverified chain must not be saved'),
    })
    assert.equal(await sync(launch), false)
  }
})

test('does no RPC work when all chains are already launched', async () => {
  const sync = createLaunchSync({ readRecord: async () => assert.fail('no pending chain') })
  assert.equal(await sync({ ...launch, chains: [launch.chains[0]] }), false)
})

test('a failed chain does not prevent another waiting chain from being repaired', async (t) => {
  t.mock.method(console, 'error', () => {})
  const saved = []
  const sync = createLaunchSync({
    readRecord: async (key) => {
      if (key === 'base') throw new Error('RPC unavailable')
      return record
    },
    saveChain: async (_, chainId) => { saved.push(chainId) },
  })
  assert.equal(await sync({ ...launch, chains: launch.chains.map((chain) => ({ ...chain, status: 'waiting' })) }), true)
  assert.deepEqual(saved, [4663])
})
