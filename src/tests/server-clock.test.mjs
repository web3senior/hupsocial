// A device whose clock is wrong must still be able to sign: the message is dated by the server.
//   node --import ./src/tests/achievements/loader.mjs --test --test-force-exit src/tests/server-clock.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Wallet } from 'ethers'
import pool from '../lib/db.js'
import { claimUsername, requestAuthNonce, updateProfile } from '../lib/api.js'
import { serverNow } from '../lib/serverClock.js'
import { usernameClaimMessage } from '../lib/username.js'
import { POST as issueNonce } from '../app/api/v1/auth/nonce/route.js'
import { POST as claim } from '../app/api/v1/users/username/route.js'

const HOUR = 60 * 60 * 1000
const realNow = Date.now

/** Runs the page on a clock that is `skew` off, and the routes it calls on the right one. */
const onWrongClock = (t, skew) => {
  const nonces = new Set()
  const saves = []
  let offset = skew
  t.mock.method(Date, 'now', () => realNow() + offset)
  t.mock.method(pool, 'execute', async (sql, args) => {
    if (sql.includes('information_schema.')) return [[{ present: 1 }]]
    if (sql.startsWith('INSERT INTO nonces')) return [{ affectedRows: nonces.add(args[0]).size }]
    if (sql.startsWith('DELETE FROM nonces')) return [{ affectedRows: Number(nonces.delete(args[0])) }]
    if (sql.startsWith('SELECT username,')) return [[{}]]
    if (sql.startsWith('INSERT INTO users ') || sql.startsWith('UPDATE users SET username =')) return [{ affectedRows: 1 }]
    if (sql.startsWith('SELECT')) return [[]]
    throw new Error(`Unexpected query: ${sql}`)
  })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    offset = 0
    try {
      if (url === '/api/v1/auth/nonce') return await issueNonce(new Request(`http://localhost${url}`, init))
      if (url === '/api/v1/users/username') return await claim(new Request(`http://localhost${url}`, init))
      saves.push(Math.abs(realNow() - Number(init.body.get('issuedAt'))))
      return Response.json({ message: 'saved' })
    } finally {
      offset = skew
    }
  })
  return saves
}

for (const [name, skew] of [['two hours slow', -2 * HOUR], ['two hours fast', 2 * HOUR], ['right', 0]]) {
  test(`a username claim and a profile save go through on a clock that is ${name}`, async (t) => {
    const saves = onWrongClock(t, skew)
    const wallet = Wallet.createRandom()

    const nonce = await requestAuthNonce(wallet.address)
    const issuedAt = serverNow()
    const signature = await wallet.signMessage(usernameClaimMessage({ username: 'iceandwater', address: wallet.address, nonce, issuedAt }))
    const claimed = await claimUsername({ address: wallet.address, username: 'iceandwater', nonce, issuedAt, signature })
    assert.deepEqual([claimed.success, claimed.username], [true, 'iceandwater'])

    const saved = await updateProfile(new FormData(), wallet.address, (message) => wallet.signMessage(message))
    assert.equal(saved.success, true)
    assert.ok(saves[0] < 5000, `the save was dated ${saves[0]}ms from the server's clock`)
  })
}

test('a message that really is old is still refused', async (t) => {
  onWrongClock(t, -2 * HOUR)
  const wallet = Wallet.createRandom()
  const nonce = await requestAuthNonce(wallet.address)
  const issuedAt = Date.now()
  const signature = await wallet.signMessage(usernameClaimMessage({ username: 'iceandwater', address: wallet.address, nonce, issuedAt }))
  const claimed = await claimUsername({ address: wallet.address, username: 'iceandwater', nonce, issuedAt, signature })
  assert.equal(claimed.success, false)
  assert.match(claimed.error, /signature has expired/)
})
