/**
 * @file api/v1/activity/route.js
 * @description Public "what is happening on Hup" stream — one chronological list of every
 * onchain action the app already has rows for, across every chain. Read-only: nothing here
 * scans chains or writes anything. Each verb is a source in SOURCES with its own SELECT that
 * maps into one shared column shape, so the branches UNION ALL into a single ordered page.
 *
 * Where each verb comes from, and why:
 *   post/comment/repost  posts            — carries is_deleted, moderation_flagged and
 *                                           community_id, which the notification rows do not,
 *                                           so the privacy filter can live in SQL.
 *   like                 post_likes       — is_active tells an unliked row from a live one.
 *   follow/tip/nft_sale/ notifications    — cidex already resolved token symbol and decimals
 *   offer_made/                             into `data` for these, and each row carries both
 *   offer_filled/                           parties. Re-deriving that from tips/nft_trades
 *   community_created/                      would mean re-reading token metadata per row.
 *   community_joined                        Community rows carry the community's name in
 *                                           `data`, so the feed never joins the communities
 *                                           table (keyed by deployment address, which the
 *                                           notification does not have).
 *   bet                  market_bets      — the notification for a bet carries no amount, and
 *                                           exists only when the bettor is not the market owner.
 *   bet (Up or Down)     the chain        — HupUpDown bets have no table: lib/updown/profits.js
 *                                           keeps its BetPlaced log, and those rows are merged
 *                                           into the page by time (entity_type 'updown_market').
 *   swap                 swap_activity    — swaps have no Hup contract, so there is no
 *                                           notification and no indexed event at all.
 *   mint                 drop_mints       — HupDrops writes no notification, and the mint row is
 *                                           the only place the quantity and what was paid live.
 *   drop_created         drops            — the same table names the collection both verbs print.
 *   poll_created/        polls,           — HupPolls writes no notification; cidex's poll tables
 *   poll_vote            poll_votes         carry the question, and the vote's choice stays out.
 *
 * Deferred verbs. Each becomes one more SOURCES entry when its turn comes; nothing else in this
 * file has to change.
 *   Waiting on mainnet — launch_trade (launch_trades), miner_run (miner_runs), store_sale
 *   (store_sales, since Bazaar only runs on LUKSO and Monad testnet).
 *   Waiting on rows — event_created (events), app_listed (apps), status (user_statuses): those
 *   features are on mainnet, but nothing records an actor-and-time row for them yet, so they
 *   need a cidex-side notification before a feed can show them.
 *
 * Timestamps: cidex stores block time as a UTC DATETIME, so those columns are converted with
 * TIMESTAMPDIFF against the epoch rather than UNIX_TIMESTAMP — the latter would read them in
 * the server's local zone and shift every row by its offset. market_bets.bet_at and
 * swap_activity.created_at are already unix seconds and pass through untouched.
 *
 * Integrity note: swap rows were client-reported by the swap page and
 * carry verified = 0 until a future job checks receipts, so the feed treats them as telemetry.
 * Every other verb comes from an indexed event.
 *
 * Indexes this route depends on — every branch is "newest first, stop at LIMIT", which is only
 * cheap while an index supplies that order. Applied on the dev database; run them wherever this
 * ships (a full page cost 280ms without them here and 18ms with them):
 *   ALTER TABLE posts ADD KEY idx_posts_recent (created_at);
 *   ALTER TABLE post_likes ADD KEY idx_post_likes_recent (liked_at);
 *   ALTER TABLE notifications ADD KEY idx_notifications_action_recent (action_type, created_at);
 *   ALTER TABLE market_bets ADD KEY idx_market_bets_recent (bet_at);
 *   ALTER TABLE drop_mints ADD KEY idx_drop_mints_recent (minted_at);
 *   ALTER TABLE drops ADD KEY idx_drops_recent (created_at);
 *   ALTER TABLE polls ADD KEY idx_polls_recent (opened_at);
 *   ALTER TABLE poll_votes ADD KEY idx_poll_votes_recent (voted_at);
 * The drops pair ships as cidex/scripts/add-activity-drop-indexes.sql — drops already has
 * idx_drop_feed, but it leads with network_id and cannot order the whole table by created_at.
 */
import { NextResponse } from 'next/server'
import { upDownActivity } from '@/lib/updown/profits'
import pool from '@/lib/db'

export const runtime = 'nodejs'

const DEFAULT_LIMIT = 30
const MAX_LIMIT = 60

const EPOCH = "'1970-01-01 00:00:00'"
// Unix seconds out of a UTC-stored DATETIME, independent of the server's time zone.
const secondsOf = (column) => `TIMESTAMPDIFF(SECOND, ${EPOCH}, ${column})`
// The mirror of the above: a cursor in unix seconds back into a comparable UTC DATETIME.
const DATETIME_FROM_CURSOR = `DATE_ADD(${EPOCH}, INTERVAL ? SECOND)`

// The tables were created over a year apart and disagree on collation — post_likes stores
// addresses as ascii_bin, everything else as utf8mb4_general_ci, and JSON_OBJECT() answers in
// utf8mb4_bin. A UNION over that mix is an "illegal mix of collations" error, so every string
// column in every branch is normalized here, the same way the leaderboard query does it.
const text = (expression) => `CONVERT(${expression} USING utf8mb4) COLLATE utf8mb4_general_ci`

// One notification action_type per verb, picked as the row that carries both parties. Self-rows
// (post_liked, nft_purchased, …) describe the same events from the actor's side and would double
// every line, so they are deliberately not read here.
const NOTIFICATION_KIND_BY_ACTION = {
  user_received_follow: 'follow',
  post_received_tip: 'tip',
  nft_sold: 'nft_sale',
  nft_offer_made: 'offer_made',
  nft_offer_accepted: 'offer_filled',
  // Communities went to mainnet on 2026-08-24. community_created is the creator's own row (one
  // per community). For joins, community_member_joined is the row that carries both parties —
  // the joiner as actor and the creator as recipient — where community_joined is the joiner's
  // self-row, and followed_user_created_community fans one creation out to every follower.
  community_created: 'community_created',
  community_member_joined: 'community_joined',
  // HupSell. sell_received_purchase carries buyer (actor) and seller (recipient);
  // sell_access_released carries seller (actor) and buyer (recipient). The buyer's own
  // sell_sent_purchase row describes the same payment and would double the line.
  sell_received_purchase: 'sell_purchase',
  sell_access_released: 'sell_unlock',
}

// Posts, comments and reposts share one table; each kind is a predicate on the same row.
const POST_KIND_CLAUSES = {
  post: 'p.is_comment IS NULL AND p.is_repost IS NULL',
  comment: 'p.is_comment IS NOT NULL',
  repost: 'p.is_repost IS NOT NULL AND p.is_comment IS NULL',
}

// A post is public only when it is live, unflagged and outside a community — community posts can
// be members-only, and a feed line advertises a post's existence even without its content.
const publicPost = (alias) =>
  `${alias}.is_deleted = 0 AND ${alias}.moderation_flagged = 0 AND ${alias}.community_id IS NULL`

const SOURCES = [
  {
    id: 'posts',
    kinds: ['post', 'comment', 'repost'],
    build: ({ kinds, networkId, before, limit }) => {
      const where = [
        `(${kinds.map((kind) => `(${POST_KIND_CLAUSES[kind]})`).join(' OR ')})`,
        publicPost('p'),
        'p.wallet_address IS NOT NULL',
        'p.created_at IS NOT NULL',
      ]
      const params = []

      if (networkId !== null) {
        where.push('p.network_id = ?')
        params.push(networkId)
      }
      if (before !== null) {
        where.push(`p.created_at < ${DATETIME_FROM_CURSOR}`)
        params.push(before)
      }

      params.push(limit)

      return {
        sql: `
          SELECT
            ${text(`CASE
              WHEN p.is_comment IS NOT NULL THEN 'comment'
              WHEN p.is_repost IS NOT NULL THEN 'repost'
              ELSE 'post'
            END`)} AS kind,
            ${text('p.wallet_address')} AS actor,
            ${text('NULL')} AS subject,
            p.network_id AS network_id,
            ${text("'post'")} AS entity_type,
            ${text('CAST(p.id AS CHAR)')} AS entity_id,
            ${secondsOf('p.created_at')} AS ts,
            ${text("CONCAT('post:', p.network_id, ':', p.id)")} AS uid,
            p.block_number AS block_number,
            ${text('p.tx_hash')} AS tx_hash,
            p.log_index AS log_index,
            ${text('NULL')} AS meta
          FROM posts p
          WHERE ${where.join(' AND ')}
          ORDER BY p.created_at DESC
          LIMIT ?
        `,
        params,
      }
    },
  },

  {
    id: 'likes',
    kinds: ['like'],
    build: ({ networkId, before, limit }) => {
      const where = ['pl.is_active = 1', 'pl.liked_at IS NOT NULL', publicPost('p')]
      const params = []

      if (networkId !== null) {
        where.push('pl.network_id = ?')
        params.push(networkId)
      }
      if (before !== null) {
        where.push(`pl.liked_at < ${DATETIME_FROM_CURSOR}`)
        params.push(before)
      }

      params.push(limit)

      return {
        sql: `
          SELECT
            ${text("'like'")} AS kind,
            ${text('pl.liker_address')} AS actor,
            ${text('pl.creator_address')} AS subject,
            pl.network_id AS network_id,
            ${text("'post'")} AS entity_type,
            ${text('CAST(pl.post_id AS CHAR)')} AS entity_id,
            ${secondsOf('pl.liked_at')} AS ts,
            ${text("CONCAT('like:', pl.id)")} AS uid,
            pl.liked_block_number AS block_number,
            ${text('pl.liked_tx_hash')} AS tx_hash,
            pl.liked_log_index AS log_index,
            ${text('NULL')} AS meta
          FROM post_likes pl
          JOIN posts p ON p.network_id = pl.network_id AND p.id = pl.post_id
          WHERE ${where.join(' AND ')}
          ORDER BY pl.liked_at DESC
          LIMIT ?
        `,
        params,
      }
    },
  },

  {
    id: 'notifications',
    kinds: Object.values(NOTIFICATION_KIND_BY_ACTION),
    // One branch per action_type rather than a single IN() branch: with one type, the
    // (action_type, created_at) index returns rows already ordered and the LIMIT stops the scan
    // early. An IN() over five types cannot be ordered by that index, so MariaDB filesorts every
    // matching row — 80k of them, mostly follows, for a 30-row page.
    build: ({ kinds, networkId, before, limit }) =>
      Object.entries(NOTIFICATION_KIND_BY_ACTION)
        .filter(([, kind]) => kinds.includes(kind))
        .map(([action, kind]) => {
          const params = [action]
          const where = [
            'n.action_type = ?',
            'n.actor_wallet_address IS NOT NULL',
            // Only tips point at a post; every other verb here is a marketplace or profile action.
            `(n.entity_type <> 'post' OR (p.id IS NOT NULL AND ${publicPost('p')}))`,
          ]

          if (networkId !== null) {
            where.push('n.network_id = ?')
            params.push(networkId)
          }
          if (before !== null) {
            where.push(`n.created_at < ${DATETIME_FROM_CURSOR}`)
            params.push(before)
          }

          params.push(limit)

          return {
            sql: `
              SELECT
                ${text(`'${kind}'`)} AS kind,
                ${text('n.actor_wallet_address')} AS actor,
                ${text(`CASE
                  WHEN n.recipient_wallet_address = n.actor_wallet_address THEN NULL
                  ELSE n.recipient_wallet_address
                END`)} AS subject,
                n.network_id AS network_id,
                ${text('n.entity_type')} AS entity_type,
                ${text('n.entity_id')} AS entity_id,
                ${secondsOf('n.created_at')} AS ts,
                ${text("CONCAT('notification:', n.id)")} AS uid,
                n.block_number AS block_number,
                ${text('n.tx_hash')} AS tx_hash,
                n.log_index AS log_index,
                ${text('n.data')} AS meta
              FROM notifications n
              LEFT JOIN posts p
                ON n.entity_type = 'post'
                AND p.network_id = n.network_id
                AND p.id = CAST(n.entity_id AS UNSIGNED)
              WHERE ${where.join(' AND ')}
              ORDER BY n.created_at DESC
              LIMIT ?
            `,
            params,
          }
        }),
  },

  {
    id: 'bets',
    kinds: ['bet'],
    build: ({ networkId, before, limit }) => {
      const where = ['b.bettor IS NOT NULL', 'COALESCE(m.hidden, 0) = 0']
      const params = []

      if (networkId !== null) {
        where.push('b.network_id = ?')
        params.push(networkId)
      }
      if (before !== null) {
        where.push('b.bet_at < ?')
        params.push(before)
      }

      params.push(limit)

      return {
        sql: `
          SELECT
            ${text("'bet'")} AS kind,
            ${text('b.bettor')} AS actor,
            ${text('NULL')} AS subject,
            b.network_id AS network_id,
            ${text("'market'")} AS entity_type,
            ${text('CAST(b.market_id AS CHAR)')} AS entity_id,
            b.bet_at AS ts,
            ${text("CONCAT('bet:', b.id)")} AS uid,
            b.block_number AS block_number,
            ${text('b.tx_hash')} AS tx_hash,
            b.log_index AS log_index,
            ${text(`JSON_OBJECT(
              'outcome', b.outcome,
              'title', COALESCE(m.title, ''),
              'amount', CASE
                WHEN m.token IS NULL OR m.token = '0x0000000000000000000000000000000000000000'
                THEN CAST(b.amount AS CHAR)
                ELSE NULL
              END,
              'symbol', COALESCE(nw.currency_symbol, ''),
              'decimals', 18
            )`)} AS meta
          FROM market_bets b
          LEFT JOIN markets m ON m.network_id = b.network_id AND m.market_id = b.market_id
          LEFT JOIN networks nw ON nw.id = b.network_id
          WHERE ${where.join(' AND ')}
          ORDER BY b.bet_at DESC
          LIMIT ?
        `,
        params,
      }
    },
  },

  // HupPolls emits no notification, so both verbs read cidex's own poll tables. Both timestamps
  // are already unix seconds. A vote line never names the option picked: standings are withheld
  // while a poll runs (see api/v1/polls/[id]), and a voter list with choices is the tally spelled
  // out. The tx hash and log index ride the same gate — the calldata carries the choice.
  {
    id: 'polls',
    kinds: ['poll_created', 'poll_vote'],
    build: ({ kinds, networkId, before, limit }) => {
      const branches = []

      if (kinds.includes('poll_created')) {
        const where = ['p.hidden = 0', 'p.metadata_fetched = 1']
        const params = []

        if (networkId !== null) {
          where.push('p.network_id = ?')
          params.push(networkId)
        }
        if (before !== null) {
          where.push('p.opened_at < ?')
          params.push(before)
        }

        params.push(limit)

        branches.push({
          sql: `
            SELECT
              ${text("'poll_created'")} AS kind,
              ${text('p.creator')} AS actor,
              ${text('NULL')} AS subject,
              p.network_id AS network_id,
              ${text("'poll'")} AS entity_type,
              ${text('CAST(p.poll_id AS CHAR)')} AS entity_id,
              p.opened_at AS ts,
              ${text("CONCAT('poll:', p.id)")} AS uid,
              p.block_number AS block_number,
              ${text('p.tx_hash')} AS tx_hash,
              p.log_index AS log_index,
              ${text(`JSON_OBJECT(
                'question', COALESCE(p.question, ''),
                'option_count', p.option_count
              )`)} AS meta
            FROM polls p
            WHERE ${where.join(' AND ')}
            ORDER BY p.opened_at DESC
            LIMIT ?
          `,
          params,
        })
      }

      if (kinds.includes('poll_vote')) {
        const where = ['p.hidden = 0', 'p.metadata_fetched = 1']
        const params = []

        if (networkId !== null) {
          where.push('v.network_id = ?')
          params.push(networkId)
        }
        if (before !== null) {
          where.push('v.voted_at < ?')
          params.push(before)
        }

        params.push(limit)

        const votingClosed = '(p.closed_at > 0 OR p.closes_at <= UNIX_TIMESTAMP())'

        branches.push({
          sql: `
            SELECT
              ${text("'poll_vote'")} AS kind,
              ${text('v.voter')} AS actor,
              ${text('p.creator')} AS subject,
              v.network_id AS network_id,
              ${text("'poll'")} AS entity_type,
              ${text('CAST(v.poll_id AS CHAR)')} AS entity_id,
              v.voted_at AS ts,
              ${text("CONCAT('pollvote:', v.id)")} AS uid,
              v.block_number AS block_number,
              ${text(`CASE WHEN ${votingClosed} THEN v.tx_hash ELSE NULL END`)} AS tx_hash,
              CASE WHEN ${votingClosed} THEN v.log_index ELSE NULL END AS log_index,
              ${text(`JSON_OBJECT('question', COALESCE(p.question, ''))`)} AS meta
            FROM poll_votes v
            JOIN polls p ON p.network_id = v.network_id AND p.poll_id = v.poll_id
            WHERE ${where.join(' AND ')}
            ORDER BY v.voted_at DESC
            LIMIT ?
          `,
          params,
        })
      }

      return branches
    },
  },

  // HupDrops emits no notification, so both verbs read their own table. Two branches rather than
  // a UNION inside one: each is a different table with its own newest-first index.
  {
    id: 'drops',
    kinds: ['mint', 'drop_created'],
    build: ({ kinds, networkId, before, limit }) => {
      const branches = []

      if (kinds.includes('mint')) {
        const where = ['m.minter IS NOT NULL']
        const params = []

        if (networkId !== null) {
          where.push('m.network_id = ?')
          params.push(networkId)
        }
        if (before !== null) {
          where.push(`m.minted_at < ${DATETIME_FROM_CURSOR}`)
          params.push(before)
        }

        params.push(limit)

        branches.push({
          sql: `
            SELECT
              ${text("'mint'")} AS kind,
              ${text('m.minter')} AS actor,
              ${text('d.creator')} AS subject,
              m.network_id AS network_id,
              ${text("'drop'")} AS entity_type,
              ${text('CAST(m.drop_id AS CHAR)')} AS entity_id,
              ${secondsOf('m.minted_at')} AS ts,
              ${text("CONCAT('mint:', m.id)")} AS uid,
              m.block_number AS block_number,
              ${text('m.tx_hash')} AS tx_hash,
              m.log_index AS log_index,
              ${text(`JSON_OBJECT(
                'name', COALESCE(d.name, ''),
                'quantity', CAST(m.quantity AS CHAR),
                -- Free phases are the norm on Hup, and a '0 LYX' pill reads as a broken amount
                -- rather than as free, so an unpaid mint carries no amount at all.
                'amount', CASE WHEN m.total_paid > 0 THEN CAST(m.total_paid AS CHAR) ELSE NULL END,
                'symbol', COALESCE(nw.currency_symbol, ''),
                'decimals', 18
              )`)} AS meta
            FROM drop_mints m
            LEFT JOIN drops d ON d.network_id = m.network_id AND d.drop_id = m.drop_id
            LEFT JOIN networks nw ON nw.id = m.network_id
            WHERE ${where.join(' AND ')}
            ORDER BY m.minted_at DESC
            LIMIT ?
          `,
          params,
        })
      }

      if (kinds.includes('drop_created')) {
        const where = ['d.creator IS NOT NULL']
        const params = []

        if (networkId !== null) {
          where.push('d.network_id = ?')
          params.push(networkId)
        }
        if (before !== null) {
          where.push(`d.created_at < ${DATETIME_FROM_CURSOR}`)
          params.push(before)
        }

        params.push(limit)

        branches.push({
          sql: `
            SELECT
              ${text("'drop_created'")} AS kind,
              ${text('d.creator')} AS actor,
              ${text('NULL')} AS subject,
              d.network_id AS network_id,
              ${text("'drop'")} AS entity_type,
              ${text('CAST(d.drop_id AS CHAR)')} AS entity_id,
              ${secondsOf('d.created_at')} AS ts,
              ${text("CONCAT('drop:', d.id)")} AS uid,
              d.block_number AS block_number,
              ${text('d.tx_hash')} AS tx_hash,
              -- The drops table keys on (network_id, drop_id) and stores no log index; the
              -- receipt shows the height and the hash without one.
              NULL AS log_index,
              ${text(`JSON_OBJECT(
                'name', COALESCE(d.name, ''),
                'symbol', COALESCE(d.symbol, ''),
                'max_supply', CAST(d.max_supply AS CHAR)
              )`)} AS meta
            FROM drops d
            WHERE ${where.join(' AND ')}
            ORDER BY d.created_at DESC
            LIMIT ?
          `,
          params,
        })
      }

      return branches
    },
  },

  {
    id: 'swaps',
    kinds: ['swap'],
    build: ({ networkId, before, limit }) => {
      const where = ['s.wallet_address IS NOT NULL']
      const params = []

      if (networkId !== null) {
        where.push('s.network_id = ?')
        params.push(networkId)
      }
      if (before !== null) {
        where.push('s.created_at < ?')
        params.push(before)
      }

      params.push(limit)

      return {
        sql: `
          SELECT
            ${text("'swap'")} AS kind,
            ${text('s.wallet_address')} AS actor,
            ${text('NULL')} AS subject,
            s.network_id AS network_id,
            ${text("'swap'")} AS entity_type,
            ${text('CAST(s.id AS CHAR)')} AS entity_id,
            s.created_at AS ts,
            ${text("CONCAT('swap:', s.id)")} AS uid,
            -- Swaps are logged by the browser at confirmation, not scanned from a block, so this
            -- one source has no height to report; the feed renders those rows as loose links.
            NULL AS block_number,
            ${text('s.tx_hash')} AS tx_hash,
            NULL AS log_index,
            ${text(`JSON_OBJECT(
              'token_in_symbol', s.token_in_symbol,
              'token_out_symbol', s.token_out_symbol,
              'venue', s.venue,
              'verified', s.verified
            )`)} AS meta
          FROM swap_activity s
          WHERE ${where.join(' AND ')}
          ORDER BY s.created_at DESC
          LIMIT ?
        `,
        params,
      }
    },
  },

  // Hup Tasks. Both timestamps are already unix seconds, so they pass through like the bet and
  // swap columns. A payout names both parties, which the worker's `task_paid` notification does
  // too — but the notification carries no rating and no agent id, and this table does.
  {
    id: 'tasks',
    kinds: ['task_posted', 'task_paid'],
    build: ({ kinds, networkId, before, limit }) => {
      const branches = []

      if (kinds.includes('task_posted')) {
        const where = ['t.hidden = 0']
        const params = []

        if (networkId !== null) {
          where.push('t.network_id = ?')
          params.push(networkId)
        }
        if (before !== null) {
          where.push('t.posted_at < ?')
          params.push(before)
        }

        params.push(limit)

        branches.push({
          sql: `
            SELECT
              ${text("'task_posted'")} AS kind,
              ${text('t.poster')} AS actor,
              ${text('NULL')} AS subject,
              t.network_id AS network_id,
              ${text("'post'")} AS entity_type,
              ${text('CAST(t.post_id AS CHAR)')} AS entity_id,
              t.posted_at AS ts,
              ${text("CONCAT('task:', t.network_id, ':', t.post_id)")} AS uid,
              t.block_number AS block_number,
              ${text('t.tx_hash')} AS tx_hash,
              t.log_index AS log_index,
              ${text(`JSON_OBJECT(
                'category', t.category,
                'reward', CAST(t.reward_per_slot AS CHAR),
                'symbol', COALESCE(t.token_symbol, ''),
                'decimals', t.token_decimals,
                'slots', t.slots,
                'sealed', t.is_sealed
              )`)} AS meta
            FROM task_bounties t
            WHERE ${where.join(' AND ')}
            ORDER BY t.posted_at DESC
            LIMIT ?
          `,
          params,
        })
      }

      if (kinds.includes('task_paid')) {
        const where = ['t.hidden = 0']
        const params = []

        if (networkId !== null) {
          where.push('w.network_id = ?')
          params.push(networkId)
        }
        if (before !== null) {
          where.push('w.paid_at < ?')
          params.push(before)
        }

        params.push(limit)

        branches.push({
          sql: `
            SELECT
              ${text("'task_paid'")} AS kind,
              ${text('t.poster')} AS actor,
              ${text('w.worker')} AS subject,
              w.network_id AS network_id,
              ${text("'post'")} AS entity_type,
              ${text('CAST(w.post_id AS CHAR)')} AS entity_id,
              w.paid_at AS ts,
              ${text("CONCAT('taskpaid:', w.id)")} AS uid,
              w.block_number AS block_number,
              ${text('w.tx_hash')} AS tx_hash,
              w.log_index AS log_index,
              ${text(`JSON_OBJECT(
                'category', t.category,
                'amount', CAST(w.amount AS CHAR),
                'symbol', COALESCE(t.token_symbol, ''),
                'decimals', t.token_decimals,
                'rating', w.rating,
                'agent_id', w.agent_id
              )`)} AS meta
            FROM task_payouts w
            JOIN task_bounties t ON t.network_id = w.network_id AND t.post_id = w.post_id
            WHERE ${where.join(' AND ')}
            ORDER BY w.paid_at DESC
            LIMIT ?
          `,
          params,
        })
      }

      return branches
    },
  },
]

export const ACTIVITY_KINDS = SOURCES.flatMap((source) => source.kinds)

const UPDOWN_NETWORK_ID = 42
let upDownNetwork = null

/** Up or Down bets for this page, wearing the network columns the SQL rows get from their join. */
async function upDownRows(before, limit) {
  try {
    if (!upDownNetwork) {
      const [[network]] = await pool.execute('SELECT name, currency_symbol, explorer_url FROM networks WHERE id = ?', [UPDOWN_NETWORK_ID])
      upDownNetwork = { network_name: network?.name ?? null, currency_symbol: network?.currency_symbol ?? null, explorer_url: network?.explorer_url ?? null }
    }
    const bets = await upDownActivity({ before, limit })
    return bets.map((bet) => ({ ...bet, ...upDownNetwork, meta: JSON.stringify(bet.meta) }))
  } catch (error) {
    // The chain read is best effort: the rest of the stream still answers without it
    console.error('[ACTIVITY_UPDOWN_ERROR]:', error.message)
    return []
  }
}

/** Two newest-first lists as one, newest first. */
function mergeByTime(a, b) {
  return [...a, ...b].sort((x, y) => Number(y.ts) - Number(x.ts))
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)

    const limit = clampNumber(parseInt(searchParams.get('limit'), 10), 1, MAX_LIMIT, DEFAULT_LIMIT)
    const before = parseCursor(searchParams.get('before'))
    const networkId = parseNetworkId(searchParams.get('network_id'))

    const requested = parseKinds(searchParams.get('kinds'))
    if (requested === null) {
      return NextResponse.json({ success: false, error: 'Unknown kind requested' }, { status: 400 })
    }

    // One extra row decides hasMore without a second query.
    const branchLimit = limit + 1

    // A source answers with one branch, or with several when splitting them lets each use an index
    // (see the notifications source).
    const branches = SOURCES.flatMap((source) => {
      const kinds = source.kinds.filter((kind) => requested.includes(kind))
      if (kinds.length === 0) return []
      return [source.build({ kinds, networkId, before, limit: branchLimit })].flat()
    })

    // Up or Down bets live only onchain (HupUpDown, LUKSO): read from the chain log the Up or Down
    // leaderboard already keeps, then merged into the page by time below
    const wantsUpDown = requested.includes('bet') && (networkId === null || networkId === UPDOWN_NETWORK_ID)

    if (branches.length === 0 && !wantsUpDown) {
      return NextResponse.json({ success: true, data: [], nextCursor: null, meta: { count: 0, hasMore: false } })
    }

    // Each branch trims itself to a page before the merge, so the union never materializes more
    // than branches × page rows — and the network name is joined once, after the cut.
    const unioned =
      branches.length === 1
        ? branches[0].sql
        : `${branches.map(({ sql }) => `(${sql})`).join('\n          UNION ALL\n          ')}
           ORDER BY ts DESC
           LIMIT ?`

    const params = branches.flatMap(({ params: branchParams }) => branchParams)
    if (branches.length > 1) params.push(branchLimit)

    const [dbRows] = branches.length
      ? await pool.execute(
          `
        SELECT a.*, nw.name AS network_name, nw.currency_symbol, nw.explorer_url
        FROM (
          ${unioned}
        ) AS a
        LEFT JOIN networks nw ON nw.id = a.network_id
        ORDER BY a.ts DESC
      `,
          params,
        )
      : [[]]

    const rows = wantsUpDown ? mergeByTime(dbRows, await upDownRows(before, branchLimit)).slice(0, branchLimit) : dbRows

    const hasMore = rows.length > limit
    const page = hasMore ? rows.slice(0, limit) : rows

    return NextResponse.json({
      success: true,
      data: page.map(serializeActivity),
      // Cursor is the oldest timestamp on the page; ties are dropped client-side by uid.
      nextCursor: hasMore ? Number(page[page.length - 1].ts) : null,
      meta: { count: page.length, hasMore, kinds: requested },
    })
  } catch (error) {
    console.error('[ACTIVITY_FETCH_ERROR]:', error.message)
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch activity',
        details: process.env.NODE_ENV === 'production' ? undefined : error.message,
      },
      { status: 500 },
    )
  }
}

function serializeActivity(row) {
  return {
    uid: row.uid,
    kind: row.kind,
    actor: row.actor,
    subject: row.subject,
    network_id: row.network_id === null ? null : Number(row.network_id),
    network_name: row.network_name,
    currency_symbol: row.currency_symbol,
    explorer_url: row.explorer_url,
    entity_type: row.entity_type,
    entity_id: row.entity_id === null ? null : String(row.entity_id),
    ts: Number(row.ts),
    // The receipt trio: a row with no block_number was never read from a block (swaps).
    block_number: row.block_number === null ? null : Number(row.block_number),
    tx_hash: row.tx_hash,
    log_index: row.log_index === null ? null : Number(row.log_index),
    meta: parseJson(row.meta),
  }
}

function parseKinds(value) {
  if (!value) return ACTIVITY_KINDS

  const kinds = value
    .split(',')
    .map((kind) => kind.trim())
    .filter(Boolean)

  if (kinds.length === 0) return ACTIVITY_KINDS
  if (kinds.some((kind) => !ACTIVITY_KINDS.includes(kind))) return null

  return kinds
}

function parseCursor(value) {
  const cursor = parseInt(value, 10)
  return Number.isFinite(cursor) && cursor > 0 ? cursor : null
}

function parseNetworkId(value) {
  const networkId = parseInt(value, 10)
  return Number.isFinite(networkId) && networkId > 0 ? networkId : null
}

function clampNumber(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(Math.max(value, min), max)
}

function parseJson(value) {
  if (!value) return null
  if (typeof value === 'object') return value

  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}
