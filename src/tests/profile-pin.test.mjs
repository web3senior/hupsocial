import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Wallet, verifyMessage } from 'ethers'
import mysql from 'mysql2/promise'
import { profilePinMessage, saveProfilePin } from '../lib/profilePin.js'

const owner = Wallet.createRandom()
const claim = () => ({
  address: owner.address, networkId: 42, postId: 7, pinned: true,
  issuedAt: Date.now(), nonce: randomBytes(16).toString('hex'),
})
const verify = (address, message, signature) => verifyMessage(message, signature).toLowerCase() === address

test('a signed pin is bound to one network, post and action', async () => {
  const request = claim()
  request.signature = await owner.signMessage(profilePinMessage(request))
  for (const delta of [{ postId: 8 }, { networkId: 1 }, { pinned: false }]) {
    await assert.rejects(saveProfilePin(null, { ...request, ...delta }, verify), { status: 401 })
  }
})

test('malformed IDs, stale requests and non-boolean actions fail before a write', async () => {
  for (const delta of [{ postId: null }, { postId: '18446744073709551616' }, { networkId: -1 }, { issuedAt: 1 }, { pinned: 'true' }]) {
    await assert.rejects(saveProfilePin(null, { ...claim(), signature: 'test', ...delta }, verify), { status: 400 })
  }
})

test('only the exact Solana owner can pin a post', async () => {
  const address = 'A'.repeat(32)
  const connection = {
    beginTransaction() {}, rollback() {}, release() {},
    execute(sql) {
      if (sql.startsWith('DELETE FROM nonces')) return [{ affectedRows: 1 }]
      return [[{ wallet_address: address.toLowerCase() }]]
    },
  }
  await assert.rejects(saveProfilePin({ getConnection: () => connection }, {
    ...claim(), address, networkId: 501, signature: 'test',
  }, () => true), { status: 403 })
})

test('pin, replace, stale unpin and replay on isolated MySQL tables', { skip: process.env.PROFILE_PIN_DB_TEST !== '1' }, async (t) => {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  })
  t.after(() => connection.end())
  const migration = await readFile(new URL('../../deploy/migrations/20261221-profile-pins.sql', import.meta.url), 'utf8')
  await connection.query(migration.replace('CREATE TABLE IF NOT EXISTS', 'CREATE TEMPORARY TABLE'))
  await connection.query('CREATE TEMPORARY TABLE nonces (nonce VARCHAR(32) PRIMARY KEY, wallet_address VARCHAR(64), expires_at DATETIME) ENGINE=InnoDB')
  await connection.query(`CREATE TEMPORARY TABLE posts (
    network_id INT, id INT, wallet_address VARCHAR(64), is_deleted INT, is_comment INT,
    is_repost INT, parent_id INT, content_type INT
  ) ENGINE=InnoDB`)
  const db = {
    getConnection: () => ({
      execute: connection.execute.bind(connection),
      beginTransaction: () => connection.beginTransaction(),
      commit: () => connection.commit(),
      rollback: () => connection.rollback(),
      release() {},
    }),
  }
  const address = owner.address.toLowerCase()
  await connection.execute(`INSERT INTO posts VALUES
    (42, 7, ?, 0, NULL, NULL, 0, 0), (1, 7, ?, 0, NULL, 0, 0, 0),
    (42, 8, ?, 1, NULL, NULL, 0, 0), (42, 9, ?, 0, 1, NULL, 0, 0),
    (42, 10, ?, 0, NULL, 1, 0, 0), (42, 11, ?, 0, NULL, 0, 7, 1),
    (42, 12, 'another', 0, NULL, NULL, 0, 0)`, Array(6).fill(owner.address))
  const save = async (delta) => {
    const request = { ...claim(), ...delta }
    await connection.execute('INSERT INTO nonces VALUES (?, ?, NOW() + INTERVAL 1 MINUTE)', [request.nonce, address])
    request.signature = await owner.signMessage(profilePinMessage(request))
    await saveProfilePin(db, request, verify)
    return request
  }
  const read = async () => (await connection.query('SELECT network_id FROM profile_pins'))[0].map((row) => row.network_id)
  const first = await save({})
  assert.deepEqual(await read(), [42])
  await assert.rejects(saveProfilePin(db, first, verify), /Nonce/)
  for (const postId of [8, 9, 10, 11, 12, 13]) await assert.rejects(save({ postId }), { status: 403 })
  await save({ networkId: 1 })
  await save({ pinned: false })
  assert.deepEqual(await read(), [1])
  await save({ networkId: 1, pinned: false })
  assert.deepEqual(await read(), [])
})
