# Launchpad follows, updates and alerts

Following is saved against `chat_users.id` after wallet sign-in. It does not require a token balance. The launchpad's Following tab lists the signed-in account's saved coins, with pagination and the existing chain filter. Unfollowing also turns both notification preferences off.

The coin page separates Comments from Creator updates. Only the stored launch creator's authenticated wallet can publish or remove updates. Updates are plain text, limited to 2,000 characters and one per coin per hour (deleted updates still count). A UUID request key makes a publish retry idempotent. Updates and their notification outbox event commit in one transaction.

## Notification preferences

Both checkboxes default off. Followers may enable creator updates, sustained milestones, or both. Notifications go to Hup's existing inbox and live stream; email and browser push are skipped. Notifications only cover events created after the user followed and opted in, and unfollowed, banned or creator accounts receive none.

Delivery uses locked outbox events, a follower cursor, and unique `(event_id, user_id)` receipts. Notifications and receipts commit together. Each batch handles at most 100 followers; failed batches retry without duplicates. Each follower receives at most one notification per coin per hour. Events suppressed by this frequency limit are skipped rather than sent later. Undelivered events expire after seven days. Removing an update cancels pending delivery and removes its inbox notifications; a notification already seen cannot be recalled.

## Milestone rules

Supported milestones are $100k and $1m worldwide market cap and the protocol's ETH graduation threshold. Each milestone occurs once per coin, with at most one milestone event per day. A previously delivered $1m milestone suppresses a later $100k alert.

Only chain-verified trades recorded in Hup's database are considered. Every recorded sample in the trailing three hours must meet the threshold. Samples must span at least two hours, include at least three hourly buckets and five unique traders, and include a trade within the last 15 minutes. USD milestones use the current ETH/USD conversion; ETH graduation works without a USD price. These samples do not prove a continuous price or prevent wash trading. Very busy windows above 10,000 records are skipped rather than evaluated from a truncated sample. Graduation is an app milestone, not a migration.

## Running delivery

Verified trade submissions evaluate milestones after their response using Next.js `after`. Publishing an update also attempts delivery after the response. The durable retry worker is needed to drain large followings and recover from failures while no page is open:

- Run `pnpm launchpad:alerts` once per minute from a scheduler, or keep `pnpm launchpad:alerts --watch` running under the same process supervisor as the app.
- Alternatively, set `LAUNCHPAD_ALERT_SECRET` and have a trusted scheduler POST `/api/v1/launchpad/alerts/run` with `Authorization: Bearer <secret>` once per minute. The secret stays on the server.
- Each sweep checks up to 50 recently traded coins with opted-in milestone followers, ordered by their last check to avoid starvation, and handles ten pending outbox batches. Increase sweep frequency if the queue grows.

Tables and the milestone check timestamp are created by the normal launchpad schema bootstrap. No smart contract changes or redeployment is required.

## Verification

Run `pnpm launchpad:test:retention` for policy tests. To include database integration tests, set `LAUNCHPAD_RETENTION_INTEGRATION=1`. The integration suite creates a uniquely named `hup_retention_test_*` database, exercises the real schema, services and authentication routes there, then drops that temporary database. It requires create/drop privileges and never writes test notifications into the configured application database.
