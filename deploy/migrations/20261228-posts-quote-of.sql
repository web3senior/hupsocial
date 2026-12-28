-- Which post a quote post quotes, as an indexed column.
--
-- A quote is an ordinary post that names the one it quotes in its content JSON (`quoteOf`), and
-- the repost number under every post includes its quotes. With nothing to look them up by, each
-- count read the JSON of every post on the network, once per post on the page: the feed took
-- about 4 seconds at 15,800 posts, and longer with each new one.
--
-- Measured on a copy with 15,800 posts: a page of the feed 940 ms -> 140 ms, a profile 2560 ms ->
-- 125 ms.
--
-- The database fills the column in by itself, for the posts already there as well. Only a plain
-- number counts as a reference, because content comes from the chain, where anyone can write
-- anything into it.
--
-- ANALYZE is not optional. Adding the column rebuilds the table, and the database then believes
-- it holds 5 rows and stops using its indexes: without it the feed stayed as slow as before.
--
-- The app runs with or without the column: src/lib/quoteCount.js reads the JSON until it is there
-- (it looks again every five minutes). cidex adds the same column when it starts
-- (lib/indexerSchema.js), so whichever comes second finds nothing to do. Writes to `posts` wait
-- while it runs, a second or two at that size.
--
-- Idempotent: safe to re-run.

ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS quote_of bigint(20) unsigned
    GENERATED ALWAYS AS (
      CASE WHEN JSON_VALID(`content`) AND JSON_VALUE(`content`, '$.quoteOf') REGEXP '^[1-9][0-9]{0,18}$'
        THEN CAST(JSON_VALUE(`content`, '$.quoteOf') AS UNSIGNED)
        ELSE NULL
      END
    ) STORED;

ALTER TABLE posts
  ADD INDEX IF NOT EXISTS idx_posts_quote_of (network_id, quote_of, is_deleted);

ANALYZE TABLE posts;
