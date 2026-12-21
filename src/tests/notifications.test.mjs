// node --import ./src/tests/achievements/loader.mjs --test src/tests/notifications.test.mjs
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { GET } from '../app/api/v1/notifications/route.js'
import { applyReadState, buildGroups } from '../app/notifications/_components/notificationModel.js'
import pool from '../lib/db.js'
import { NOTIFICATION_COLUMNS } from '../lib/notificationRows.js'

const wallet = '0x' + '1'.repeat(40)
const other = '0x' + '2'.repeat(40)

test('unread pagination tolerates reads, later arrivals and matching timestamps', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  t.after(() => pool.end())
  const columns = NOTIFICATION_COLUMNS.split(',').map((column) => column.trim() === 'id' ? 'id INTEGER PRIMARY KEY' : column)
  db.exec(`CREATE TABLE notifications (${columns.join(',')})`)
  t.mock.method(pool, 'execute', async (sql, params) => [db.prepare(sql).all(...params)])
  const insert = db.prepare(`INSERT INTO notifications
    (id, recipient_wallet_address, action_type, created_at, is_read) VALUES (?, ?, 'post_received_like', ?, 0)`)
  insert.run(1, wallet, '2026-01-03')
  insert.run(2, wallet, '2026-01-02')
  insert.run(3, wallet, '2026-01-02')
  insert.run(4, wallet, '2026-01-01')
  insert.run(5, other, '2026-01-01')

  const fetchPage = async (extra = '') => {
    const url = `http://localhost/api/v1/notifications?wallet_address=${wallet}&filter=inbox&limit=2&${extra}`
    const response = await GET(new Request(url))
    return response.json()
  }
  const first = await fetchPage('unread=1')
  assert.deepEqual(first.data.map((row) => row.id), ['1', '3'])
  assert.equal(first.nextBeforeId, '3')
  db.exec('UPDATE notifications SET is_read = 1 WHERE id IN (1, 3)')
  insert.run(6, wallet, '2026-01-04')
  const next = await fetchPage(`unread=1&before_id=${first.nextBeforeId}`)
  assert.deepEqual(next.data.map((row) => row.id), ['2', '4'])
  assert.equal(next.nextBeforeId, null)
  assert.equal(next.meta.unread_by_filter.inbox, 3)
  assert.deepEqual((await fetchPage('page=2')).data.map((row) => row.id), ['3', '2'])
  assert.equal((await fetchPage('before_id=invalid')).success, false)
  assert.deepEqual((await fetchPage('before_id=5')).data, [])
})

test('read confirmations only clear matching members of a grouped notification', () => {
  const rows = ['1', '2'].map((id) => ({ id, action_type: 'user_received_follow', is_read: false }))
  const partial = applyReadState(rows, new Set(['1']))
  assert.deepEqual(buildGroups(partial)[0].unreadIds, ['2'])
  assert.deepEqual(buildGroups(applyReadState(partial, null))[0].unreadIds, [])
  assert.deepEqual(buildGroups(rows)[0].unreadIds, ['1', '2'])
})
