-- Up or Down moved to HupUpDown 2.0.0 (0x56cb7Ac02444aa001666F4e5FE6bD8B6CD79A76B) on 2026-11-22.
-- Market ids restart at 1 on the new contract, and both tables are keyed by market id alone, so
-- 1.0.0's rows would show up on (and, for the keeper, block) the new markets with the same ids.
-- Archive them as *_v1 and start empty. Run BEFORE restarting updown-keeper with the new
-- UPDOWN_CONTRACT: the keeper treats boundaries already in updown_boundaries as done.
-- updown_prices is per coin, not per market, so it carries over as is.

RENAME TABLE updown_boundaries TO updown_boundaries_v1;
CREATE TABLE updown_boundaries LIKE updown_boundaries_v1;

RENAME TABLE updown_comments TO updown_comments_v1;
CREATE TABLE updown_comments LIKE updown_comments_v1;
