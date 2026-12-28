/**
 * @file lib/quoteCount.js
 * @description Which post a quote post quotes, and how many quotes a post has: the part of the
 * repost number that plain reposts don't cover.
 *
 * A quote is an ordinary post that names the one it quotes in its content JSON (`quoteOf`).
 * posts.quote_of is that name as an indexed column (deploy/migrations/20261228-posts-quote-of.sql),
 * so a count is one lookup. Production is migrated by hand, so until the column is there both
 * read the JSON instead. The answer is the same, but every count then goes through every post on
 * the network, which took the feed four seconds at 15,800 posts.
 */

import { hasColumn } from '@/lib/schema'

const COUNT_BY_COLUMN = `(SELECT COUNT(*) FROM posts q WHERE q.network_id = p.network_id AND q.quote_of = p.id AND q.is_deleted = 0)`

const COUNT_BY_CONTENT = `(SELECT COUNT(*) FROM posts q WHERE q.network_id = p.network_id AND q.is_deleted = 0
  AND CASE WHEN JSON_VALID(q.content) THEN JSON_UNQUOTE(JSON_EXTRACT(q.content, '$.quoteOf')) = CAST(p.id AS CHAR) ELSE 0 END)`

const QUOTED_ID_BY_COLUMN = 'p.quote_of'

const QUOTED_ID_BY_CONTENT = `CASE WHEN JSON_VALID(p.content) THEN CAST(JSON_VALUE(p.content, '$.quoteOf') AS UNSIGNED) ELSE NULL END`

const hasQuoteColumn = () => hasColumn('posts', 'quote_of')

/**
 * How many posts quote the outer query's `posts p`.
 * @returns {Promise<string>} A subselect.
 */
export const quoteCountSql = async () => ((await hasQuoteColumn()) ? COUNT_BY_COLUMN : COUNT_BY_CONTENT)

/**
 * The id of the post that the outer query's `posts p` quotes, NULL when it quotes none.
 * @returns {Promise<string>} An expression.
 */
export const quotedIdSql = async () => ((await hasQuoteColumn()) ? QUOTED_ID_BY_COLUMN : QUOTED_ID_BY_CONTENT)
