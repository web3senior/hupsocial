import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import mysql from 'mysql2/promise'

// Explicit opt-in. Fixtures use a fresh local database and never alter application data.
test('achievement storage, concurrent awards, rules, nonce consumption and migration guards', { skip: process.env.ACHIEVEMENTS_TEST_DB !== '1' }, async (t) => {
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(process.env.DB_HOST), 'Integration tests require a local database')
  const database = `hup_achievements_test_${process.pid}`
  assert.match(database, /^hup_achievements_test_\d+$/)
  const admin = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, port: Number(process.env.DB_PORT || 3306) })
  let db
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`)
    process.env.DB_NAME = database
    db = (await import('../../lib/db.js')).default
    const service = await import('../../lib/achievementsServer.js')
    const rules = (await import('../../lib/achievementRules.js')).RULES
    const wallet = (n) => `0x${n.toString(16).padStart(40, '0')}`
    const a = wallet(1)
    const b = wallet(2)
    await db.query('CREATE TABLE users (wallet_address VARCHAR(64) PRIMARY KEY, name TEXT, username TEXT, profileImage TEXT, tags TEXT, created_at DATETIME, lastUpdate BIGINT NULL)')
    await db.query('CREATE TABLE posts (wallet_address VARCHAR(64), is_comment BIGINT NULL, is_repost BIGINT NULL, created_at DATETIME NOT NULL, id BIGINT AUTO_INCREMENT PRIMARY KEY, network_id INT NOT NULL DEFAULT 1, is_deleted TINYINT NOT NULL DEFAULT 0)')
    await db.query('CREATE TABLE post_likes (liker_address VARCHAR(64))')
    await db.query('CREATE TABLE follows (follower_address VARCHAR(42), followed_address VARCHAR(42), is_following TINYINT)')
    await db.query('CREATE TABLE tips (tipper VARCHAR(42), creator VARCHAR(42) NULL)')
    await db.query('CREATE TABLE hosted_agents (agent_address VARCHAR(42), owner_address VARCHAR(42) NULL)')
    await db.query('CREATE TABLE premium_subscriptions (account VARCHAR(42), complimentary TINYINT NOT NULL DEFAULT 0, purchase_count INT NOT NULL DEFAULT 0)')
    await db.query('CREATE TABLE agent_identities (wallet_address VARCHAR(42))')
    await db.query('CREATE TABLE user_blocks (blocker_address VARCHAR(42), blocked_address VARCHAR(42))')
    await db.query('CREATE TABLE nonces (nonce VARCHAR(64), wallet_address VARCHAR(42), expires_at DATETIME)')
    await db.query('CREATE TABLE notifications (recipient_wallet_address VARCHAR(64), action_type VARCHAR(80), entity_type VARCHAR(80), entity_id VARCHAR(191), title VARCHAR(191), message TEXT, action_url VARCHAR(500), email_status VARCHAR(20))')
    const migration = (await readFile(new URL('../../../deploy/migrations/20261105-user-achievements.sql', import.meta.url), 'utf8')).replace(/^--.*$/gm, '')
    for (const sql of migration.split(';').filter((sql) => sql.trim())) await db.query(sql)

    // Fixtures. A post defaults to a top-level one made before the OG cutoff.
    const early = '2026-11-03 12:00:00'
    const post = async (author, { comment = null, repost = null, at = early, deleted = 0 } = {}) => (await db.query(
      'INSERT INTO posts (wallet_address, is_comment, is_repost, created_at, is_deleted) VALUES (?, ?, ?, ?, ?)', [author, comment, repost, at, deleted]))[0].insertId
    // OG's bar: posts, comments on a post, and replies to a comment.
    const activity = async (author, { posts = 5, comments = 2, replies = 3, deleted = 0, repliesAt = early } = {}) => {
      const roots = []
      for (let i = 0; i < posts; i++) roots.push(await post(author, { deleted: i < deleted ? 1 : 0 }))
      const firstComment = await post(author, { comment: roots.at(-1) })
      for (let i = 1; i < comments; i++) await post(author, { comment: roots.at(-1) })
      for (let i = 0; i < replies; i++) await post(author, { comment: firstComment, at: repliesAt })
    }
    // OG holders are who community standing listens to.
    const ogHolders = Array.from({ length: 5 }, (_, i) => wallet(400 + i))
    const makeOgHolders = () => db.query("INSERT IGNORE INTO user_achievements (wallet_address, achievement_id, scope, source, awarded_at) VALUES ?",
      [ogHolders.map((holder) => [holder, 'og', '', 'rule', 1])])
    const block = (blockers, target) => db.query('INSERT INTO user_blocks VALUES ?', [blockers.map((blocker) => [blocker, target])])

    await t.test('profile-cache migration installs the Self-Sovereign prerequisite and is repeatable', async () => {
      const sql = await readFile(new URL('../../../deploy/migrations/20261105-profile-index-cache.sql', import.meta.url), 'utf8')
      const migrationDb = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, port: Number(process.env.DB_PORT || 3306), database, multipleStatements: true })
      try {
        await migrationDb.query(sql)
        await db.execute('INSERT INTO users (wallet_address, is_universal_profile) VALUES (?, 1)', [wallet(9000)])
        await migrationDb.query(sql)
        const [[row]] = await db.execute('SELECT is_universal_profile FROM users WHERE wallet_address = ?', [wallet(9000)])
        assert.equal(row.is_universal_profile, 1, 'reapplying preserves verified identities')
        await db.execute('DELETE FROM users WHERE wallet_address = ?', [wallet(9000)])
      } finally {
        await migrationDb.end()
      }
      const [[column]] = await db.query("SHOW COLUMNS FROM users LIKE 'is_universal_profile'")
      assert.equal(column.Null, 'YES')
      assert.equal(column.Default, null, 'unknown wallets must not be presumed EOAs or UPs')
    })

    await t.test('concurrent grants preserve the first award and notify once', async () => {
      const awards = await Promise.all(Array.from({ length: 3 }, () => service.awardAchievement({ wallets: [a, a], id: 'bug-hunter', source: 'admin', grantedBy: b })))
      assert.equal(awards.flat().length, 1)
      const [[count]] = await db.query('SELECT COUNT(*) AS n FROM notifications')
      assert.equal(count.n, 1)
      assert.equal((await service.readAchievements(a))[0].source, 'admin')
      assert.equal((await service.readHolderCounts())['bug-hunter'], 1)
    })

    await t.test('feature requires ownership; a failed claim rolls its nonce back; successful claims consume it', async () => {
      const nonce = 'a'.repeat(32)
      await db.execute('INSERT INTO nonces VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE))', [nonce, a])
      await assert.rejects(service.setFeaturedAchievement({ wallet: a, id: 'og', nonce }), { status: 403 })
      await service.setFeaturedAchievement({ wallet: a, id: 'bug-hunter', nonce })
      assert.deepEqual(await service.readFeaturedAchievement(a), { id: 'bug-hunter', scope: '' })
      await assert.rejects(service.setFeaturedAchievement({ wallet: a, id: null, nonce }), { status: 401 })
      await service.revokeAchievement({ wallet: a, id: 'bug-hunter' })
      assert.equal(await service.readFeaturedAchievement(a), null)
      assert.equal((await service.readHolderCounts())['bug-hunter'], undefined)
    })

    await t.test('automatic rules use qualifying activity for humans, tagged agents and hosted agents', async () => {
      await db.query('INSERT INTO users (wallet_address, name, username, profileImage, tags, created_at) VALUES ?', [[
        [a, 'Human', null, null, '[]', '2026-11-03 12:00:00'],
        [b, 'Later', null, null, '[]', '2026-11-05 00:00:00'],
        [wallet(3), 'Bot', null, null, '["ai-agent"]', '2026-11-01 00:00:00'],
        [wallet(4), 'Hosted', null, null, null, '2026-11-01 00:00:00'],
      ]])
      await db.execute('INSERT INTO hosted_agents (agent_address) VALUES (?)', [wallet(4)])
      // OG: `a` took full part before the cutoff, one post under a mixed-case address; `b` only
      // commented after it; wallet(5) only reposted; the tagged bot meets the same OG bar.
      await post(a.toUpperCase().replace('0X', '0x'))
      await activity(a, { posts: 4 })
      await post(b, { comment: 1, at: '2026-11-06 00:00:00' })
      await post(wallet(5), { repost: 1 })
      await activity(wallet(3))
      await post(wallet(4))
      await db.query('INSERT INTO tips (tipper) VALUES ?', [Array.from({ length: 50 }, () => [a])])
      await db.query('INSERT INTO post_likes VALUES ?', [Array.from({ length: 100 }, (_, i) => [wallet(i + 100)])])
      await db.query('INSERT INTO follows VALUES ?', [Array.from({ length: 100 }, (_, i) => [wallet(i + 100), a, 1]).concat([[wallet(999), b, 1]])])
      assert.deepEqual(await rules.og(), [{ wallet: a, scope: '' }, { wallet: wallet(3), scope: '' }])
      assert.deepEqual(await rules['first-post'](), [a, wallet(3), wallet(4)].map((wallet) => ({ wallet, scope: '' })))
      assert.deepEqual(await rules.generous(), [{ wallet: a, scope: '' }])
      assert.deepEqual(await rules['rising-voice'](), [{ wallet: a, scope: '' }])
      const counts = await service.runAchievementRules({ notify: false })
      assert.equal(counts.og, 2)
      assert.equal(counts['first-post'], 3)
      assert.equal(counts.generous, 1)
      assert.ok(Object.values(await service.runAchievementRules()).every((n) => n === 0))
      await assert.rejects(service.revokeAchievement({ wallet: a, id: 'og' }), { status: 403 })
      const [[count]] = await db.query('SELECT COUNT(*) AS n FROM notifications')
      assert.equal(count.n, 1, 'silent backfill and repeat runs do not notify')

      // Left unset (the scheduler), a rule that already has holders announces newcomers…
      await db.query('INSERT INTO tips (tipper) VALUES ?', [Array.from({ length: 50 }, () => [b])])
      assert.equal((await service.runAchievementRules({ only: 'generous' })).generous, 1)
      const [[announced]] = await db.query("SELECT COUNT(*) AS n FROM notifications WHERE recipient_wallet_address = ? AND entity_id = 'generous'", [b])
      assert.equal(announced.n, 1, 'a newcomer to a held rule is notified')

      // …while a rule's first run, with no holders yet, is a silent backfill.
      await db.query("DELETE FROM user_achievements WHERE achievement_id = 'og'")
      assert.equal((await service.runAchievementRules({ only: 'og' })).og, 2)
      const [[afterBackfill]] = await db.query('SELECT COUNT(*) AS n FROM notifications')
      assert.equal(afterBackfill.n, 2, 'the first run of a rule notifies nobody')
    })

    await t.test('identity, trust and agent rules apply their requirements to every account', async () => {
      // Self-Sovereign: both the human and hosted agent qualify with a verified UP.
      await db.query('UPDATE users SET is_universal_profile = 1 WHERE wallet_address IN (?, ?)', [a, wallet(4)])
      assert.deepEqual(await rules['self-sovereign'](), [{ wallet: a, scope: '' }, { wallet: wallet(4), scope: '' }])

      // Supporter: paid Premium only; b's complimentary one supports nothing.
      await db.query('INSERT INTO premium_subscriptions (account, complimentary, purchase_count) VALUES ?', [[[a, 0, 1], [b, 1, 1]]])
      assert.deepEqual(await rules.supporter(), [{ wallet: a, scope: '' }])

      // Community Backed: b by five different people (repeats and self-tips add nothing); a by four.
      await db.query('INSERT INTO tips (tipper, creator) VALUES ?', [[
        ...Array.from({ length: 5 }, (_, i) => [wallet(300 + i), b]),
        [wallet(300), b], [b, b], [b, b],
        ...Array.from({ length: 4 }, (_, i) => [wallet(310 + i), a]),
      ]])
      assert.deepEqual(await rules['community-backed'](), [{ wallet: b, scope: '' }])

      // Trusted: wallet(6) and wallet(7) both posted 100 days ago with 25 qualified followers, but five
      // OG holders blocked wallet(7). wallet(6)'s four OG blockers and three others fall short.
      await db.query('INSERT INTO posts (wallet_address, created_at) VALUES (?, NOW() - INTERVAL 100 DAY), (?, NOW() - INTERVAL 100 DAY)', [wallet(6), wallet(7)])
      await db.query('INSERT INTO follows VALUES ?', [[6, 7].flatMap((n) => Array.from({ length: 25 }, (_, i) => [wallet(100 + i), wallet(n), 1]))])
      await makeOgHolders()
      await block(ogHolders, wallet(7))
      await block([...ogHolders.slice(0, 4), wallet(500), wallet(501), wallet(502)], wallet(6))
      assert.deepEqual(await rules.trusted(), [{ wallet: wallet(6), scope: '' }])

      // Agent Builder goes to the creating wallet; Registered Agent requires a verified identity.
      await db.query('UPDATE hosted_agents SET owner_address = ? WHERE agent_address = ?', [a, wallet(4)])
      await db.query('INSERT INTO agent_identities VALUES (?)', [wallet(4)])
      assert.deepEqual(await rules['agent-builder'](), [{ wallet: a, scope: '' }])
      assert.deepEqual(await rules['registered-agent'](), [{ wallet: wallet(4), scope: '' }])

      const counts = await service.runAchievementRules({ notify: false })
      assert.equal(counts['self-sovereign'], 2)
      for (const id of ['supporter', 'community-backed', 'trusted', 'agent-builder', 'registered-agent']) assert.equal(counts[id], 1, id)
    })

    await t.test('progress counts what the rules count, for the achievements a wallet does not hold', async () => {
      const { readAchievementProgress } = await import('../../lib/achievementProgress.js')
      const steps = (progress, id) => progress[id].map(({ unit, value, target }) => [unit, value, target])

      // `a`: 50 tips sent and 100 qualified followers, so both read full; tipped by four people of five.
      const mine = await readAchievementProgress(a)
      assert.deepEqual(steps(mine, 'generous'), [['tips', 50, 50]])
      assert.deepEqual(steps(mine, 'rising-voice'), [['followers', 100, 100]])
      assert.deepEqual(steps(mine, 'community-backed'), [['people', 4, 5]])
      // b's repeats and self-tips add nothing past the five who did; its one follower never posted or liked.
      const theirs = await readAchievementProgress(b)
      assert.deepEqual(steps(theirs, 'community-backed'), [['people', 5, 5]])
      assert.deepEqual(steps(theirs, 'rising-voice'), [['followers', 0, 100]])
      // Trusted asks for two things, each capped at what it asks for.
      assert.deepEqual(steps(await readAchievementProgress(wallet(6)), 'trusted'), [['days', 90, 90], ['followers', 25, 25]])

      // Held ones are not counted again, however the caller writes the address.
      const held = await readAchievementProgress(a.toUpperCase().replace('0X', '0x'), ['generous', 'rising-voice'])
      assert.deepEqual(Object.keys(held).sort(), ['community-backed', 'trusted'])
      assert.deepEqual(await readAchievementProgress('not-a-wallet'), {})

      // The route adds it only when asked, and says nothing about a wallet whose achievements are hidden.
      const { GET } = await import('../../app/api/v1/users/[address]/achievements/route.js')
      const read = async (address, query = '') => (await (await GET(new Request(`http://localhost/api/v1/users/${address}/achievements${query}`), { params: Promise.resolve({ address }) })).json()).data
      assert.equal('progress' in (await read(b)), false)
      assert.deepEqual(steps((await read(wallet(8), '?progress=1')).progress, 'generous'), [['tips', 0, 50]])
      assert.deepEqual((await read(wallet(7), '?progress=1')).progress, {})
    })

    await t.test('agents display earned badges, retain standing checks and never receive duplicate awards', async () => {
      const earned = (await service.readAchievementSummary(wallet(4))).earned
      assert.ok(earned.some((row) => row.id === 'first-post'))
      assert.ok(earned.some((row) => row.id === 'self-sovereign'))
      assert.deepEqual(await rules['first-post'](), [])
      assert.deepEqual(await rules['self-sovereign'](), [])
      await block(ogHolders, wallet(4))
      try {
        assert.deepEqual(await service.readAchievementSummary(wallet(4)), { earned: [], featured: null, hidden: true })
        await db.query('INSERT INTO tips (tipper) VALUES (?)', [wallet(4)])
        assert.deepEqual(await rules['first-tip'](), [])
      } finally {
        await db.execute('DELETE FROM user_blocks WHERE blocked_address = ?', [wallet(4)])
      }
      assert.deepEqual(await rules['first-tip'](), [{ wallet: wallet(4), scope: '' }])
      await service.runAchievementRules({ only: 'first-tip', notify: false })
      assert.deepEqual(await rules['first-tip'](), [])
    })

    await t.test("OG needs posts, comments and replies before the cutoff; standing is the community's call", async () => {
      // Near misses: two replies short, a deleted post leaving four, replies only after the cutoff.
      await activity(wallet(8), { replies: 2 })
      await activity(wallet(9), { deleted: 1 })
      await activity(wallet(10), { repliesAt: '2026-11-06 00:00:00' })
      // wallet(11) clears the bar; wallet(12) does too, but five OG holders have blocked it.
      await activity(wallet(11))
      await activity(wallet(12))
      await makeOgHolders()
      await block(ogHolders, wallet(12))
      assert.deepEqual(await rules.og(), [{ wallet: wallet(11), scope: '' }])

      // Blocks from accounts that are not OG, and blocking yourself, count for nothing.
      await block([wallet(500), wallet(501), wallet(502), wallet(503), wallet(504)], b)
      await block([b], b)
      assert.equal((await service.readAchievementSummary(b)).hidden, false)

      // Five OG blockers hide what a wallet holds — nothing is deleted — and lifting one block restores it.
      const before = await service.readAchievementSummary(a)
      assert.ok(before.earned.length > 0)
      await block(ogHolders, a)
      assert.deepEqual(await service.readAchievementSummary(a), { earned: [], featured: null, hidden: true })
      await db.query('DELETE FROM user_blocks WHERE blocker_address = ? AND blocked_address = ?', [ogHolders[0], a])
      assert.deepEqual((await service.readAchievementSummary(a)).earned, before.earned)
    })

    await t.test('a stored award whose achievement was retired is kept, and shows nowhere', async () => {
      const holder = wallet(600)
      await db.query('INSERT INTO user_achievements (wallet_address, achievement_id, scope, source, awarded_at) VALUES ?',
        [[[holder, 'season-top-10', '1', 'admin', 2], [holder, 'first-post', '', 'rule', 1]]])
      await db.query("INSERT INTO user_featured_achievement (wallet_address, achievement_id, scope, updated_at) VALUES (?, 'season-top-10', '1', 2)", [holder])
      const summary = await service.readAchievementSummary(holder)
      assert.deepEqual(summary.earned.map((row) => row.id), ['first-post'])
      assert.equal(summary.featured, null)
      assert.deepEqual((await service.readHeldAchievementIds([holder])).get(holder), ['first-post'])
      await assert.rejects(service.awardAchievement({ wallets: [holder], id: 'season-top-10', scope: '1', source: 'admin' }), { status: 400 })
      const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM user_achievements WHERE achievement_id = 'season-top-10'")
      assert.equal(n, 1)
    })

    await t.test('admin API grants, revokes and runs rules with signed nonces', async () => {
      const { Wallet } = await import('ethers')
      const signer = Wallet.createRandom()
      process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS = signer.address.toLowerCase()
      const { achievementAdminMessage } = await import('../../lib/achievements.js')
      const { POST } = await import('../../app/api/v1/admin/achievements/route.js')
      const perform = async (action, index, id = 'early-tester') => {
        const nonce = index.toString(16).padStart(32, '0')
        await db.execute('INSERT INTO nonces VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE))', [nonce, signer.address.toLowerCase()])
        const claim = { action, wallet: b, id, scope: '', note: 'Test grant', notify: false, nonce, chainId: 42 }
        const signature = await signer.signMessage(achievementAdminMessage(claim))
        return POST(new Request('http://localhost/api/v1/admin/achievements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...claim, signature }) }))
      }
      assert.equal((await perform('grant', 1)).status, 200)
      assert.equal((await service.readAchievements(b))[0].source, 'admin')
      await service.setFeaturedAchievement({ wallet: b, id: 'early-tester' })
      assert.equal((await perform('revoke', 2)).status, 200)
      assert.equal(await service.readFeaturedAchievement(b), null)
      assert.equal((await perform('run', 3, 'first-tip')).status, 200)
      const { achievementSettingMessage } = await import('../../lib/achievementSettings.js')
      await db.query(await readFile(new URL('../../../deploy/migrations/20261105-achievement-settings.sql', import.meta.url), 'utf8'))
      const nonce = 'c'.repeat(32)
      await db.execute('INSERT INTO nonces VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE))', [nonce, signer.address.toLowerCase()])
      const setting = { action: 'settings', id: 'early-tester', name: 'Pioneer', description: 'Helped test Hup.', rarity: 'rare', listed: false, thresholds: {}, nonce, chainId: 42 }
      const signature = await signer.signMessage(achievementSettingMessage(setting, nonce))
      const request = (body) => new Request('http://localhost/api/v1/admin/achievements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      assert.equal((await POST(request({ ...setting, name: 'Tampered', signature }))).status, 403)
      const saved = await POST(request({ ...setting, signature }))
      assert.equal(saved.status, 200)
      assert.equal((await saved.json()).data.catalog.find((item) => item.id === 'early-tester').name, 'Pioneer')
      assert.equal((await POST(request({ ...setting, signature }))).status, 401)
      const { saveAchievementSetting } = await import('../../lib/achievementCatalog.js')
      await saveAchievementSetting({ action: 'reset-settings', id: 'early-tester' }, signer.address.toLowerCase())
    })

    await t.test('featured API verifies an EOA signature, rejects tampering and replay', async () => {
      const { Wallet } = await import('ethers')
      const { featuredAchievementMessage } = await import('../../lib/achievements.js')
      const { POST } = await import('../../app/api/v1/users/achievements/featured/route.js')
      const signer = Wallet.createRandom()
      const owner = signer.address.toLowerCase()
      await service.awardAchievement({ wallets: [owner], id: 'early-tester', source: 'admin', grantedBy: b, notify: false })
      const nonce = 'b'.repeat(32)
      await db.execute('INSERT INTO nonces VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE))', [nonce, owner])
      const claim = { address: owner, achievementId: 'early-tester', scope: '', nonce, issuedAt: Date.now(), chainId: 42 }
      const signature = await signer.signMessage(featuredAchievementMessage(claim))
      const request = (body) => new Request('http://localhost/api/v1/users/achievements/featured', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const response = await POST(request({ ...claim, signature }))
      assert.equal(response.status, 200)
      assert.deepEqual((await response.json()).data.featured, { id: 'early-tester', scope: '' })
      assert.equal((await POST(request({ ...claim, signature }))).status, 401)
      assert.equal((await POST(request({ ...claim, achievementId: 'unknown', signature }))).status, 400)
    })

    await t.test('settings persist, change rule thresholds and reset without losing awards', async () => {
      const { readAchievementCatalog, saveAchievementSetting } = await import('../../lib/achievementCatalog.js')
      assert.equal((await readAchievementCatalog()).find((item) => item.id === 'generous').threshold, 50)
      const sql = await readFile(new URL('../../../deploy/migrations/20261105-achievement-settings.sql', import.meta.url), 'utf8')
      await db.query(sql)
      const candidate = wallet(9998)
      await db.execute('INSERT INTO tips (tipper) VALUES (?)', [candidate])
      assert.equal((await rules.generous()).some((row) => row.wallet === candidate), false)
      await saveAchievementSetting({ action: 'settings', id: 'generous', name: 'Giving', description: 'Sent a tip.', rarity: 'epic', listed: false, thresholds: { threshold: 1 } }, b)
      assert.equal((await readAchievementCatalog()).find((item) => item.id === 'generous').listed, false)
      assert.equal((await rules.generous()).some((row) => row.wallet === candidate), true)
      await saveAchievementSetting({ action: 'reset-settings', id: 'generous' }, b)
      assert.equal((await rules.generous()).some((row) => row.wallet === candidate), false)
      assert.equal((await readAchievementCatalog()).find((item) => item.id === 'generous').name, 'Generous')
      await db.execute('DELETE FROM tips WHERE tipper = ?', [candidate])
    })

    await t.test('missing tables return empty reads and reject writes with migration instructions', async () => {
      // A fresh module instance has no cached schema probes from the migrated fixture.
      const { spawnSync } = await import('node:child_process')
      await db.query('DROP TABLE user_featured_achievement, user_achievements')
      const result = spawnSync(process.execPath, ['--import', './src/tests/achievements/loader.mjs', '--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        import pool from './src/lib/db.js';
        import { readAchievementSummary, readHolderCounts, runAchievementRules } from './src/lib/achievementsServer.js';
        assert.deepEqual(await readAchievementSummary('${a}'), {earned: [], featured: null, hidden: false});
        assert.deepEqual(await readHolderCounts(), {});
        await assert.rejects(runAchievementRules(), {status:503});
        const catalog = await import('./src/app/api/v1/achievements/route.js');
        assert.equal((await catalog.GET()).status, 200);
        const users = await import('./src/app/api/v1/users/[address]/achievements/route.js');
        assert.deepEqual((await (await users.GET(null, {params: Promise.resolve({address:'${a}'})})).json()).data, {earned: [], featured: null, hidden: false});
        const admin = await import('./src/app/api/v1/admin/achievements/route.js');
        assert.equal((await admin.GET(new Request('http://localhost/api/v1/admin/achievements?id=og'))).status, 503);
        await pool.end();
      `], { env: process.env, encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr)
    })
  } finally {
    if (db) await db.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await admin.end()
  }
})
