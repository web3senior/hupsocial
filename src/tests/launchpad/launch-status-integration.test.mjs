import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import mysql from 'mysql2/promise'

test('a stale launch save cannot erase a confirmed chain or its metadata', { skip: process.env.LAUNCHPAD_STATUS_INTEGRATION !== '1' }, async (t) => {
  const require = createRequire(import.meta.url)
  createRequire(require.resolve('next/package.json'))('@next/env').loadEnvConfig(process.cwd())
  const config = {
    host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    port: Number(process.env.DB_PORT || 3306),
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  }
  const database = `hup_status_test_${randomUUID().replaceAll('-', '').slice(0, 20)}`
  assert.match(database, /^hup_status_test_[a-f0-9]{20}$/)
  const admin = await mysql.createConnection(config)
  await admin.query(`CREATE DATABASE \`${database}\``)
  const connection = await mysql.createConnection({ ...config, database })
  t.after(async () => {
    await connection.end()
    await admin.query(`DROP DATABASE \`${database}\``)
    await admin.end()
  })
  await connection.query(`CREATE TABLE launchpad_launches (
    token VARCHAR(42) PRIMARY KEY, name TEXT, symbol TEXT, symbol_key VARCHAR(64), creator TEXT,
    factory TEXT, cell TEXT, ccip_pool TEXT, params_json JSON, opening_value_wei TEXT, description TEXT, image_url TEXT
  )`)
  await connection.query(`CREATE TABLE launchpad_launch_chains (
    token VARCHAR(42), chain_id INT, chain_key TEXT, share_bps INT, local_supply TEXT, status VARCHAR(16),
    position_token_id TEXT, launched_at DATETIME, PRIMARY KEY(token, chain_id)
  )`)
  const { launchpadDb } = await import('@/lib/launchpad/schema')
  const { saveLaunch, markChainLaunched } = await import('@/lib/launchpad/launches')
  const borrowed = {
    query: connection.query.bind(connection),
    beginTransaction: connection.beginTransaction.bind(connection),
    commit: connection.commit.bind(connection),
    rollback: connection.rollback.bind(connection),
    release: () => {},
  }
  t.mock.method(launchpadDb, 'getConnection', async () => borrowed)
  t.mock.method(launchpadDb, 'query', connection.query.bind(connection))
  const launch = {
    token: '0x0000000000000000000000000000000000000001', name: 'Test', symbol: 'TEST',
    creator: 'creator', factory: 'factory', cell: 'cell', ccipPool: 'pool', params: {}, openingValueWei: '1',
  }
  const waiting = { chainId: 4663, chainKey: 'robinhood', shareBps: 5000, localSupply: '500', status: 'waiting', positionTokenId: null, launchedAt: null }
  await saveLaunch({ launch, chains: [waiting] })
  await markChainLaunched(launch.token, 4663, { positionTokenId: 42n, createdAt: 1794074333n })
  await saveLaunch({ launch, chains: [waiting] })
  const [[row]] = await connection.query('SELECT * FROM launchpad_launch_chains')
  assert.equal(row.status, 'launched')
  assert.equal(row.position_token_id, '42')
  assert.ok(row.launched_at)
})
