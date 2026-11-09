import { zeroAddress } from 'viem'
import { launchpadDb as pool } from '@/lib/launchpad/schema'
import { getLaunch } from '@/lib/launchpad/launches'
import { pairUsdPrices } from '@/lib/launchpad/pairPrices'
import { ALERT_INTERVAL_SECONDS, MILESTONE_INTERVAL_SECONDS, sustainedMilestones } from '@/lib/launchpad/retentionPolicy'

/** Events and their fan-out survive server restarts. Never send email or browser push implicitly. */
export async function evaluateMilestones(launch, ethUsd) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    await connection.query('SELECT token FROM launchpad_launches WHERE token = ? FOR UPDATE', [launch.token])
    await connection.query('UPDATE launchpad_launches SET milestone_checked_at = NOW(3) WHERE token = ?', [launch.token])
    const [existing] = await connection.query("SELECT event_key, created_at > NOW(3) - INTERVAL ? SECOND AS recent FROM launchpad_events WHERE token = ? AND kind = 'milestone'", [MILESTONE_INTERVAL_SECONDS, launch.token])
    if (existing.some((event) => event.recent)) {
      await connection.commit()
      return null
    }
    const [rows] = await connection.query(
      `SELECT trader, price_wei AS priceWei, UNIX_TIMESTAMP(traded_at) AS at FROM launchpad_trades
       WHERE token = ? AND traded_at >= NOW() - INTERVAL 3 HOUR ORDER BY traded_at ASC, id ASC LIMIT 10001`,
      [launch.token],
    )
    // An incomplete sample must not qualify: a worker with a full index can handle very busy coins.
    const seen = new Set(existing.map((event) => event.event_key))
    const milestone = rows.length > 10000 ? null : sustainedMilestones(launch, rows.map((row) => ({ ...row, at: Number(row.at) })), ethUsd)
      .find((item) => !seen.has(`milestone:${item.key}`) && !(item.key === 'cap-100k' && seen.has('milestone:cap-1m')))
    if (milestone) {
      await connection.query(
        `INSERT INTO launchpad_events (token, event_key, kind, title, message) VALUES (?, ?, 'milestone', ?, ?)`,
        [launch.token, `milestone:${milestone.key}`, `$${launch.symbol}: sustained ${milestone.label}`,
          `Recorded trades across at least two hours and five traders support ${milestone.label}. Market cap uses total supply; USD values use current ETH/USD. This is a trading milestone, not a migration or a live price guarantee.`],
      )
    }
    await connection.commit()
    return milestone?.key ?? null
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

/** One locked event and at most 100 follower rows per transaction; rollback retries are safe. */
export async function deliverRetentionEvents({ token, limit = 10 } = {}) {
  const [events] = await pool.query(
    `SELECT id FROM launchpad_events WHERE completed = 0 ${token ? 'AND token = ?' : ''} ORDER BY id ASC LIMIT ?`,
    [...(token ? [token] : []), Math.min(Math.max(limit, 1), 50)],
  )
  let delivered = 0
  for (const { id } of events) {
    const connection = await pool.getConnection()
    try {
      await connection.beginTransaction()
      let event
      try {
        ;[[event]] = await connection.query('SELECT *, created_at < NOW(3) - INTERVAL 7 DAY AS expired FROM launchpad_events WHERE id = ? AND completed = 0 FOR UPDATE NOWAIT', [id])
      } catch (error) {
        if (!['ER_LOCK_NOWAIT', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) throw error
        await connection.rollback()
        continue
      }
      if (!event) {
        await connection.commit()
        continue
      }
      const [[launch]] = await connection.query('SELECT creator FROM launchpad_launches WHERE token = ?', [event.token])
      const [[update]] = event.update_id ? await connection.query('SELECT deleted_at FROM launchpad_updates WHERE id = ?', [event.update_id]) : [[null]]
      if (event.expired || (event.update_id && (!update || update.deleted_at))) {
        await connection.query('UPDATE launchpad_events SET completed = 1 WHERE id = ?', [id])
        await connection.commit()
        continue
      }
      const preference = event.kind === 'update' ? 'updates_since' : 'milestones_since'
      const [followers] = await connection.query(
        `SELECT f.user_id, u.wallet, f.last_notified_at > NOW(3) - INTERVAL ? SECOND AS throttled
         FROM launchpad_follows f JOIN chat_users u ON u.id = f.user_id
         WHERE f.token = ? AND f.active = 1 AND f.user_id > ? AND f.created_at <= ?
           AND f.${preference} IS NOT NULL AND f.${preference} <= ?
           AND u.wallet <> ? AND (u.banned_until IS NULL OR u.banned_until <= NOW())
         ORDER BY f.user_id ASC LIMIT 100 FOR UPDATE`,
        [ALERT_INTERVAL_SECONDS, event.token, event.last_user_id, event.created_at, event.created_at, launch.creator],
      )
      let batchDelivered = 0
      for (const follower of followers) {
        if (follower.throttled) continue
        const [[receipt]] = await connection.query('SELECT event_id FROM launchpad_notification_deliveries WHERE event_id = ? AND user_id = ?', [id, follower.user_id])
        if (receipt) continue
        const url = `/launchpad/${event.token}${event.kind === 'update' ? '?tab=updates#coin-community' : ''}`
        const [notification] = await connection.query(
          `INSERT INTO notifications (recipient_wallet_address, actor_wallet_address, action_type, entity_type, entity_id, title, message, action_url, data, email_status, push_status)
           VALUES (?, ?, ?, 'launchpad_coin', ?, ?, ?, ?, ?, 'skipped', 'skipped')`,
          [follower.wallet, launch.creator.toLowerCase(), event.kind === 'update' ? 'launchpad_creator_update' : 'launchpad_milestone', event.token,
            event.title, event.message, url, JSON.stringify({ token: event.token, eventId: String(id), updateId: event.update_id ? String(event.update_id) : null })],
        )
        await connection.query('INSERT INTO launchpad_notification_deliveries (event_id, user_id, notification_id) VALUES (?, ?, ?)', [id, follower.user_id, notification.insertId])
        await connection.query('UPDATE launchpad_follows SET last_notified_at = NOW(3) WHERE token = ? AND user_id = ?', [event.token, follower.user_id])
        batchDelivered += 1
      }
      await connection.query('UPDATE launchpad_events SET last_user_id = ?, completed = ? WHERE id = ?', [followers.at(-1)?.user_id ?? event.last_user_id, followers.length < 100, id])
      await connection.commit()
      delivered += batchDelivered
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  }
  return { delivered, processed: events.length }
}

/** Called after verified trades, and by the scheduled retry worker when no page is open. */
export async function runRetentionWorker({ token } = {}) {
  const prices = await pairUsdPrices().catch(() => ({}))
  const [candidates] = await pool.query(
    `SELECT l.token FROM launchpad_launches l WHERE ${token ? 'l.token = ? AND' : ''}
       EXISTS (SELECT 1 FROM launchpad_follows f WHERE f.token = l.token AND f.active = 1 AND f.milestones_since IS NOT NULL)
       AND EXISTS (SELECT 1 FROM launchpad_trades t WHERE t.token = l.token AND t.traded_at >= NOW() - INTERVAL 15 MINUTE)
     ORDER BY l.milestone_checked_at ASC, l.token ASC LIMIT 50`,
    token ? [token] : [],
  )
  let evaluated = 0
  for (const candidate of candidates) {
    const launch = await getLaunch(candidate.token)
    if (launch) {
      await evaluateMilestones(launch, prices[zeroAddress])
      evaluated += 1
    }
  }
  return { evaluated, ...await deliverRetentionEvents({ token }) }
}
