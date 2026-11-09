import pool from '@/lib/db'
import { chatActorFromRequest, isBanned } from '@/lib/chatSession'
import { launchpadDb } from '@/lib/launchpad/schema'
import { getLaunch } from '@/lib/launchpad/launches'
import { VerifyError } from '@/lib/launchpad/verify'
import { getAddress, isAddress } from 'viem'
import { isLaunchCreator, UPDATE_INTERVAL_SECONDS, updateText } from '@/lib/launchpad/retentionPolicy'

export async function retentionActor(request) {
  const actor = await chatActorFromRequest(pool, request)
  if (!actor) throw new VerifyError('Sign in to manage your launchpad follows and updates', 401)
  if (isBanned(actor)) throw new VerifyError('This account is currently restricted', 403)
  return actor
}

export async function retentionLaunch(params) {
  const { token } = await params
  if (!isAddress(token || '')) throw new VerifyError('Not a coin address')
  const launch = await getLaunch(getAddress(token))
  if (!launch) throw new VerifyError('No launch at this address', 404)
  return launch
}

export async function followState(token, userId) {
  const [[count]] = await launchpadDb.query('SELECT COUNT(*) AS n FROM launchpad_follows WHERE token = ? AND active = 1', [token])
  const [[row]] = userId ? await launchpadDb.query('SELECT active, updates_since, milestones_since FROM launchpad_follows WHERE token = ? AND user_id = ?', [token, userId]) : [[null]]
  return { count: Number(count.n), following: Boolean(row?.active), updates: Boolean(row?.active && row?.updates_since), milestones: Boolean(row?.active && row?.milestones_since) }
}

export async function setFollow(token, actor, input) {
  if (!input || ['following', 'updates', 'milestones'].some((key) => typeof input[key] !== 'boolean')) {
    throw new VerifyError('following, updates and milestones must be true or false')
  }
  const { following, updates, milestones } = input
  await launchpadDb.query(
    `INSERT INTO launchpad_follows (token, user_id, active, updates_since, milestones_since)
     VALUES (?, ?, ?, IF(?, NOW(3), NULL), IF(?, NOW(3), NULL))
     ON DUPLICATE KEY UPDATE
       updates_since = IF(?, COALESCE(updates_since, NOW(3)), NULL),
       milestones_since = IF(?, COALESCE(milestones_since, NOW(3)), NULL),
       created_at = IF(active = 0 AND VALUES(active) = 1, NOW(3), created_at),
       active = VALUES(active)`,
    [token, actor.id, following, following && updates, following && milestones, following && updates, following && milestones],
  )
  return followState(token, actor.id)
}

export async function listUpdates(token, before = 0) {
  const [rows] = await launchpadDb.query(
    `SELECT id, body, created_at FROM launchpad_updates WHERE token = ? AND deleted_at IS NULL ${before ? 'AND id < ?' : ''} ORDER BY id DESC LIMIT 21`,
    before ? [token, before] : [token],
  )
  return { updates: rows.slice(0, 20).map((row) => ({ id: String(row.id), body: row.body, createdAt: row.created_at })), hasMore: rows.length > 20 }
}

export async function publishUpdate(launch, actor, input) {
  if (!isLaunchCreator(launch, actor.wallet)) throw new VerifyError('Only this coin’s creator can publish updates', 403)
  const text = updateText(input?.body)
  if (!text) throw new VerifyError('Write an update between 1 and 2,000 characters')
  if (typeof input?.requestKey !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.requestKey)) {
    throw new VerifyError('A valid update request key is required')
  }
  const connection = await launchpadDb.getConnection()
  try {
    await connection.beginTransaction()
    // Serialize publishing for this coin, including concurrent requests and retries.
    await connection.query('SELECT token FROM launchpad_launches WHERE token = ? FOR UPDATE', [launch.token])
    const [[existing]] = await connection.query('SELECT id FROM launchpad_updates WHERE token = ? AND request_key = ?', [launch.token, input.requestKey])
    if (existing) {
      await connection.commit()
      return { id: String(existing.id) }
    }
    const [[recent]] = await connection.query('SELECT id FROM launchpad_updates WHERE token = ? AND created_at > NOW(3) - INTERVAL ? SECOND LIMIT 1', [launch.token, UPDATE_INTERVAL_SECONDS])
    if (recent) throw new VerifyError('Publish at most one creator update per hour', 429)
    const [result] = await connection.query('INSERT INTO launchpad_updates (token, author_id, body, request_key) VALUES (?, ?, ?, ?)', [launch.token, actor.id, text, input.requestKey])
    const id = String(result.insertId)
    await connection.query(
      `INSERT INTO launchpad_events (token, event_key, kind, update_id, title, message) VALUES (?, ?, 'update', ?, ?, ?)`,
      [launch.token, `update:${id}`, id, `$${launch.symbol}: creator update`, text.slice(0, 240)],
    )
    await connection.commit()
    return { id }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function removeUpdate(launch, actor, id) {
  if (!isLaunchCreator(launch, actor.wallet)) throw new VerifyError('Only this coin’s creator can remove updates', 403)
  if (!/^[1-9]\d{0,18}$/.test(String(id))) throw new VerifyError('A valid update id is required')
  const connection = await launchpadDb.getConnection()
  try {
    await connection.beginTransaction()
    // Lock out delivery before marking the announcement deleted.
    await connection.query('SELECT id FROM launchpad_events WHERE token = ? AND update_id = ? FOR UPDATE', [launch.token, id])
    const [result] = await connection.query('UPDATE launchpad_updates SET deleted_at = NOW(3) WHERE token = ? AND id = ? AND deleted_at IS NULL', [launch.token, id])
    if (!result.affectedRows) throw new VerifyError('That update is no longer available', 404)
    await connection.query('UPDATE launchpad_events SET completed = 1 WHERE token = ? AND update_id = ?', [launch.token, id])
    await connection.query(`DELETE n FROM notifications n JOIN launchpad_notification_deliveries d ON d.notification_id = n.id JOIN launchpad_events e ON e.id = d.event_id WHERE e.token = ? AND e.update_id = ?`, [launch.token, id])
    await connection.commit()
    return { id: String(id) }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
