import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import mysql from 'mysql2/promise'

// Opt-in: all writes happen in a newly created, isolated database, removed afterwards.
test('retention authorization, persistence and notification transactions', { skip: process.env.LAUNCHPAD_RETENTION_INTEGRATION !== '1' }, async (t) => {
  const require = createRequire(import.meta.url)
  createRequire(require.resolve('next/package.json'))('@next/env').loadEnvConfig(process.cwd())
  const config = {
    host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    port: Number(process.env.DB_PORT || 3306),
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  }
  const database = `hup_retention_test_${randomUUID().replaceAll('-', '').slice(0, 20)}`
  assert.match(database, /^hup_retention_test_[a-f0-9]{20}$/)
  const admin = await mysql.createConnection(config)
  await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  const pool = mysql.createPool({ ...config, database, connectionLimit: 5 })
  globalThis.__hupDbPool = pool
  process.env.CHAT_SESSION_SECRET ||= 'isolated-retention-test-session-secret'
  t.after(async () => {
    await pool.end()
    await admin.query(`DROP DATABASE \`${database}\``)
    await admin.end()
  })
  await pool.query(`CREATE TABLE chat_users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, wallet VARCHAR(64) NOT NULL UNIQUE,
    role VARCHAR(32) DEFAULT 'user', banned_until DATETIME NULL, ban_reason TEXT NULL
  ) ENGINE=InnoDB`)
  await pool.query(`CREATE TABLE notifications (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, recipient_wallet_address VARCHAR(64) NOT NULL,
    actor_wallet_address VARCHAR(64), action_type VARCHAR(80) NOT NULL, entity_type VARCHAR(80),
    entity_id VARCHAR(191), title VARCHAR(191) NOT NULL, message TEXT, action_url VARCHAR(500), data JSON,
    is_read TINYINT DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    email_status ENUM('pending','sent','skipped') DEFAULT 'pending',
    push_status ENUM('pending','sent','skipped') DEFAULT 'skipped'
  ) ENGINE=InnoDB`)
  const { ensureLaunchpadTables } = await import('../../lib/launchpad/schema.js')
  await ensureLaunchpadTables()
  const { followState, setFollow, listUpdates, publishUpdate, removeUpdate } = await import('../../lib/launchpad/retention.js')
  const { deliverRetentionEvents, evaluateMilestones } = await import('../../lib/launchpad/retentionDelivery.js')
  const { mintChatToken } = await import('../../lib/chatSession.js')
  const { getLaunch, saveTrades } = await import('../../lib/launchpad/launches.js')
  const followRoute = await import('../../app/api/v1/launchpad/[token]/follow/route.js')
  const followingRoute = await import('../../app/api/v1/launchpad/following/route.js')
  const updatesRoute = await import('../../app/api/v1/launchpad/[token]/updates/route.js')
  const alertsRoute = await import('../../app/api/v1/launchpad/alerts/run/route.js')
  const address = (n) => `0x${n.toString(16).padStart(40, '0')}`
  const actors = []
  for (let i = 1; i <= 7; i++) {
    const [result] = await pool.query('INSERT INTO chat_users (wallet) VALUES (?)', [address(i)])
    actors.push({ id: result.insertId, wallet: address(i) })
  }
  const [creator, alice, bob, carol, muted, late] = actors
  const token = address(100)
  const addCoin = async (coin) => {
    await pool.query(`INSERT INTO launchpad_launches (token,name,symbol,creator,factory,cell,ccip_pool,params_json,opening_value_wei)
      VALUES (?, 'Test coin', 'TEST', ?, ?, ?, ?, '{}', '1000000000000000000')`, [coin, creator.wallet, address(90), address(91), address(92)])
    return getLaunch(coin)
  }
  const launch = await addCoin(token)
  const params = { params: Promise.resolve({ token }) }
  const request = (method, actor, body, path = `/api/v1/launchpad/${token}/follow`) => new Request(`http://localhost${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${mintChatToken(actor.wallet)}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const follow = (actor, updates = false, milestones = false) => setFollow(token, actor, { following: true, updates, milestones })
  let updateId

  await t.test('unsigned and banned writes are rejected; non-creators cannot publish', async () => {
    assert.equal((await followRoute.PUT(request('PUT', null, { following: true }), params)).status, 401)
    assert.equal((await updatesRoute.POST(request('POST', alice, { body: 'Spoof', requestKey: randomUUID() }), params)).status, 403)
    await pool.query('UPDATE chat_users SET banned_until = NOW() + INTERVAL 1 DAY WHERE id = ?', [bob.id])
    assert.equal((await followRoute.PUT(request('PUT', bob, { following: true, updates: false, milestones: false }), params)).status, 403)
    await pool.query('UPDATE chat_users SET banned_until = NULL WHERE id = ?', [bob.id])
  })

  await t.test('follows are account-scoped and alerts are independently opt-in', async () => {
    await follow(alice, true)
    await follow(bob)
    await follow(carol, false, true)
    await follow(muted, true)
    await follow(creator, true, true)
    assert.deepEqual(await followState(token, bob.id), { count: 5, following: true, updates: false, milestones: false })
    await setFollow(token, muted, { following: false, updates: true, milestones: true })
    assert.deepEqual(await followState(token, muted.id), { count: 4, following: false, updates: false, milestones: false })
    const second = address(101)
    await addCoin(second)
    await setFollow(second, bob, { following: true, updates: false, milestones: false })
    const response = await followingRoute.GET(request('GET', alice, null, `/api/v1/launchpad/following?wallet_address=${bob.wallet}`))
    assert.equal(response.status, 200)
    assert.deepEqual((await response.json()).data.launches.map((coin) => coin.token.toLowerCase()), [token])
  })

  await t.test('concurrent publish retries create one update and one event; hourly rate limit holds', async () => {
    const input = { body: 'Release is ready. سلام‌دنیا', requestKey: randomUUID() }
    const results = await Promise.all([publishUpdate(launch, creator, input), publishUpdate(launch, creator, input)])
    updateId = results[0].id
    assert.equal(results[1].id, updateId)
    assert.equal((await listUpdates(token)).updates.length, 1)
    await assert.rejects(publishUpdate(launch, creator, { body: 'Another announcement', requestKey: randomUUID() }), (error) => error.status === 429)
    await assert.rejects(publishUpdate(launch, alice, { body: 'Spoof', requestKey: randomUUID() }), (error) => error.status === 403)
  })

  await t.test('concurrent delivery respects opt-outs, unfollows, late subscriptions and self exclusion', async () => {
    await follow(late, true)
    await pool.query('UPDATE launchpad_follows SET updates_since = NOW(3) + INTERVAL 1 SECOND WHERE user_id = ?', [late.id])
    await Promise.all([deliverRetentionEvents(), deliverRetentionEvents()])
    await deliverRetentionEvents()
    const [rows] = await pool.query('SELECT recipient_wallet_address, email_status, push_status FROM notifications')
    assert.equal(rows.length, 1)
    assert.equal(rows[0].recipient_wallet_address, alice.wallet)
    assert.equal(rows[0].email_status, 'skipped')
    assert.equal(rows[0].push_status, 'skipped')
  })

  await t.test('sustained milestone creates one event and reaches milestone subscribers only', async () => {
    const now = Date.now()
    await saveTrades([9000, 7200, 5400, 3600, 1800, 60].map((seconds, i) => ({
      token, chainId: 1, txHash: `0x${(200 + i).toString(16).padStart(64, '0')}`, logIndex: 0,
      trader: address(i + 1), side: 'buy', ethWei: '1000000000000000000', tokenWei: '1000000000000000000',
      priceWei: '50000000000', blockNumber: i + 1, tradedAt: new Date(now - seconds * 1000),
    })))
    assert.equal(await evaluateMilestones(launch, 2000), 'cap-100k')
    assert.equal(await evaluateMilestones(launch, 2000), null)
    await deliverRetentionEvents()
    const [rows] = await pool.query("SELECT recipient_wallet_address FROM notifications WHERE action_type = 'launchpad_milestone'")
    assert.deepEqual(rows.map((row) => row.recipient_wallet_address), [carol.wallet])
  })

  await t.test('creator deletion removes inbox alerts and blocks pending delivery', async () => {
    await assert.rejects(removeUpdate(launch, alice, updateId), (error) => error.status === 403)
    await removeUpdate(launch, creator, updateId)
    assert.equal((await listUpdates(token)).updates.length, 0)
    const [[count]] = await pool.query("SELECT COUNT(*) AS n FROM notifications WHERE action_type = 'launchpad_creator_update'")
    assert.equal(count.n, 0)
    await assert.rejects(publishUpdate(launch, creator, { body: 'Deletion cannot bypass the limit', requestKey: randomUUID() }), (error) => error.status === 429)
  })

  await t.test('failed delivery rolls back cursor and receipts; retry delivers once and throttles recent recipients', async () => {
    await setFollow(token, late, { following: true, updates: false, milestones: false })
    await follow(bob, true)
    await pool.query('UPDATE launchpad_updates SET created_at = NOW(3) - INTERVAL 2 HOUR WHERE token = ?', [token])
    const update = await publishUpdate(launch, creator, { body: 'Second release', requestKey: randomUUID() })
    await pool.query("CREATE TRIGGER retention_test_failure BEFORE INSERT ON notifications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'isolated delivery failure'")
    await assert.rejects(deliverRetentionEvents(), /isolated delivery failure/)
    const [[event]] = await pool.query('SELECT completed, last_user_id FROM launchpad_events WHERE update_id = ?', [update.id])
    assert.equal(event.completed, 0)
    assert.equal(event.last_user_id, 0)
    await pool.query('DROP TRIGGER retention_test_failure')
    await deliverRetentionEvents()
    await deliverRetentionEvents()
    const [rows] = await pool.query("SELECT recipient_wallet_address FROM notifications WHERE action_type = 'launchpad_creator_update'")
    assert.deepEqual(rows.map((row) => row.recipient_wallet_address), [bob.wallet])
  })

  await t.test('scheduled endpoint fails closed without its server secret', async () => {
    delete process.env.LAUNCHPAD_ALERT_SECRET
    assert.equal((await alertsRoute.POST(request('POST', null))).status, 503)
    process.env.LAUNCHPAD_ALERT_SECRET = 'isolated-worker-secret'
    assert.equal((await alertsRoute.POST(request('POST', alice))).status, 401)
  })

  await t.test('large followings drain across batches without duplicates and stale events expire', async () => {
    const batchToken = address(102)
    const batchLaunch = await addCoin(batchToken)
    await pool.query('INSERT INTO chat_users (wallet) VALUES ?', [Array.from({ length: 105 }, (_, i) => [address(2000 + i)])])
    await pool.query(`INSERT INTO launchpad_follows (token, user_id, updates_since)
      SELECT ?, id, NOW(3) - INTERVAL 1 HOUR FROM chat_users WHERE id > ?`, [batchToken, actors.at(-1).id])
    await publishUpdate(batchLaunch, creator, { body: 'Batched announcement', requestKey: randomUUID() })
    assert.equal((await deliverRetentionEvents({ token: batchToken })).delivered, 100)
    const [[pending]] = await pool.query('SELECT completed FROM launchpad_events WHERE token = ?', [batchToken])
    assert.equal(pending.completed, 0)
    assert.equal((await deliverRetentionEvents({ token: batchToken })).delivered, 5)
    assert.equal((await deliverRetentionEvents({ token: batchToken })).delivered, 0)
    const [[count]] = await pool.query('SELECT COUNT(*) AS n FROM notifications WHERE entity_id = ?', [batchToken])
    assert.equal(count.n, 105)
    await pool.query(`INSERT INTO launchpad_events (token,event_key,kind,title,message,created_at)
      VALUES (?, 'expired-test', 'milestone', 'Expired test', 'Do not deliver', NOW(3) - INTERVAL 8 DAY)`, [batchToken])
    assert.equal((await deliverRetentionEvents({ token: batchToken })).delivered, 0)
    const [[expired]] = await pool.query("SELECT completed FROM launchpad_events WHERE token = ? AND event_key = 'expired-test'", [batchToken])
    assert.equal(expired.completed, 1)
  })

  await t.test('removing an update before delivery cancels its outbox event', async () => {
    const pendingToken = address(103)
    const pendingLaunch = await addCoin(pendingToken)
    await setFollow(pendingToken, alice, { following: true, updates: true, milestones: false })
    const update = await publishUpdate(pendingLaunch, creator, { body: 'Withdrawn announcement', requestKey: randomUUID() })
    await removeUpdate(pendingLaunch, creator, update.id)
    assert.equal((await deliverRetentionEvents({ token: pendingToken })).delivered, 0)
    assert.equal((await listUpdates(pendingToken)).updates.length, 0)
  })
})
