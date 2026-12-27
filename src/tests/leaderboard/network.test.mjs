// The ranking query itself, against a real database: who a network's list holds. Opt-in, since it
// needs a local MySQL: `LEADERBOARD_TEST_DB=1 node --env-file=.env --import
// ./src/tests/personal-vault/loader.mjs --test src/tests/leaderboard/network.test.mjs`.
// The fixtures live in a fresh database that is dropped afterwards; the app's own is never opened.
import assert from 'node:assert/strict'
import test from 'node:test'
import mysql from 'mysql2/promise'

test('a network lists only the wallets active on it', { skip: process.env.LEADERBOARD_TEST_DB !== '1' }, async () => {
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(process.env.DB_HOST), 'Integration tests require a local database')
  const database = `hup_leaderboard_test_${process.pid}`
  const admin = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, port: Number(process.env.DB_PORT || 3306) })
  let db
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`)
    process.env.DB_NAME = database
    db = (await import('@/lib/db')).default
    await db.query('CREATE TABLE users (wallet_address VARCHAR(64) PRIMARY KEY, name TEXT, description TEXT, profileImage TEXT, created_at DATETIME)')
    await db.query('CREATE TABLE posts (id BIGINT PRIMARY KEY, network_id INT, wallet_address VARCHAR(64), content_type INT DEFAULT 0, is_comment BIGINT NULL, is_repost BIGINT NULL, created_at DATETIME)')
    await db.query('CREATE TABLE post_likes (id BIGINT AUTO_INCREMENT PRIMARY KEY, post_id BIGINT, network_id INT, liker_address VARCHAR(64), is_active TINYINT, inserted_at DATETIME)')
    await db.query('CREATE TABLE post_views (id BIGINT AUTO_INCREMENT PRIMARY KEY, post_id BIGINT, network_id INT, viewed_at DATETIME)')
    await db.query('CREATE TABLE follows (follower_address VARCHAR(42), followed_address VARCHAR(42), is_following TINYINT, updated_at DATETIME)')
    await db.query('CREATE TABLE tips (tipper VARCHAR(42), creator VARCHAR(42), network_id INT, tipped_at BIGINT)')

    const [poster, followed, tipped, elsewhere] = [1, 2, 3, 4].map((n) => `0x${String(n).padStart(40, '0')}`)
    const LUKSO = 42
    const BASE = 8453
    const at = '2026-12-01 12:00:00'
    await db.query('INSERT INTO users (wallet_address, created_at) VALUES ?', [[poster, followed, tipped, elsewhere].map((wallet) => [wallet, at])])
    await db.query('INSERT INTO posts (id, network_id, wallet_address, created_at) VALUES ?', [[[1, LUKSO, poster, at], [2, BASE, elsewhere, at]]])
    await db.query('INSERT INTO tips VALUES (?, ?, ?, 1796126400)', [elsewhere, tipped, LUKSO])
    await db.query('INSERT INTO follows VALUES ?', [[[poster, followed, 1, at], [elsewhere, followed, 1, at], [elsewhere, poster, 1, at]]])

    const { readRankedRows } = await import('@/lib/leaderboard')
    const listed = async (networkId) => new Map((await readRankedRows({ networkId })).map((row) => [row.wallet_address, row]))

    // Over every network, followers alone are worth a place
    assert.deepEqual([...(await listed(null)).keys()].sort(), [poster, followed, tipped, elsewhere])
    // On one of them it takes something done or received there: a post, a tip sent, a tip received
    const lukso = await listed(LUKSO)
    assert.deepEqual([...lukso.keys()].sort(), [poster, tipped, elsewhere])
    assert.deepEqual([...(await listed(BASE)).keys()], [elsewhere])
    assert.deepEqual([...(await listed(1)).keys()], [])
    // Whoever is listed keeps their follower points, and ranks run on without gaps
    assert.equal(Number(lukso.get(poster).follower_count), 1)
    assert.deepEqual([...lukso.values()].map((row) => Number(row.global_rank)), [1, 2, 3])
  } finally {
    if (db) await db.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await admin.end()
  }
})
