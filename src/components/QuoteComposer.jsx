'use client'

import { useSWRConfig } from 'swr'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { getPostStatsKey } from '@/hooks/usePostStats'
import NewPost from './NewPost'

/**
 * The composer that quotes a post, counting the quote on that post once it is confirmed.
 * @param {Object} props
 * @param {Object} props.post The post being quoted.
 * @param {Function} props.onClose
 */
export default function QuoteComposer({ post, onClose }) {
  const { address } = useActiveWallet()
  const { mutate } = useSWRConfig()

  const countQuote = () => {
    // Quotes count into the merged repost metric (X-style). Bump the quoted post's
    // shared stats entry without revalidating — the indexer lags the receipt, so an
    // immediate refetch would return the pre-quote count and wipe the bump.
    mutate(
      getPostStatsKey(post, address),
      (prev) => {
        const base = prev || post
        return { ...base, total_reposts: (Number(base.total_reposts) || 0) + 1 }
      },
      { revalidate: false }
    )
  }

  return <NewPost actionType="quote" quoteTarget={post} onClose={onClose} onConfirmed={countQuote} />
}
