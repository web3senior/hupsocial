import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { Wallet } from 'ethers'
import pool from '../lib/db.js'
import { usernameClaimMessage } from '../lib/username.js'
import { POST } from '../app/api/v1/users/username/route.js'

test('a wallet can rename immediately and reclaim its old username while other owners are protected', async (t) => {
  const users = new Map()
  const releases = new Map()
  t.mock.method(pool, 'execute', async (sql, args) => {
    if (sql.includes('information_schema.')) return [[{ present: 1 }]]
    if (sql.includes('FROM reserved_usernames')) return [[]]
    if (sql.startsWith('DELETE FROM nonces') || sql.startsWith('INSERT INTO users ')) return [{ affectedRows: 1 }]
    if (sql.startsWith('SELECT username,')) return [[users.get(args[0]) ?? {}]]
    if (sql.includes('FROM users WHERE username_key')) {
      return [[...users.values()].filter((user) => user.username_key === args[0])]
    }
    if (sql.startsWith('UPDATE users SET username =')) {
      const [username, username_key, wallet_address] = args
      users.set(wallet_address, { username, username_key, wallet_address, username_changed_at: new Date() })
      return [{ affectedRows: 1 }]
    }
    if (sql.includes('FROM username_history')) return [[releases.get(args[0])]]
    if (sql.startsWith('INSERT INTO username_history')) {
      releases.set(args[0], { wallet_address: args[1] })
      return [{ affectedRows: 1 }]
    }
    throw new Error('Unexpected username query')
  })
  const claim = async (owner, username) => {
    const data = { address: owner.address, username, issuedAt: Date.now(), nonce: randomBytes(16).toString('hex') }
    data.signature = await owner.signMessage(usernameClaimMessage(data))
    return POST(new Request('http://localhost/api/v1/users/username', { method: 'POST', body: JSON.stringify(data) }))
  }
  const owner = Wallet.createRandom()
  const visitor = Wallet.createRandom()
  assert.equal((await claim(owner, 'oldname')).status, 200)
  assert.equal((await claim(owner, 'newname')).status, 200)
  assert.equal((await claim(visitor, 'newname')).status, 409)
  assert.equal((await claim(visitor, 'oldname')).status, 409)
  assert.equal((await claim(owner, 'oldname')).status, 200)
  assert.equal((await claim(owner, 'thirdname')).status, 200)
})
