'use client'

import IntentLink from '@/components/ui/IntentLink'
import { shortAddress } from '@/lib/address'
import styles from './ReplyContext.module.scss'

/**
 * Whom a reply answers, above its card in a list of posts: a profile's Replies tab and search.
 * @param {Object} props
 * @param {{wallet_address: string, display_name: string|null}} [props.parent] The row's
 *   `reply_parent` (lib/feedPostQuery.js). A post that is not a reply has none, and shows nothing.
 */
export default function ReplyContext({ parent }) {
  if (!parent) return null

  return (
    <p className={styles.reply}>
      Replying to{' '}
      <IntentLink href={`/${parent.wallet_address}`} className={styles.reply__author} onClick={(event) => event.stopPropagation()}>
        {parent.display_name || shortAddress(parent.wallet_address)}
      </IntentLink>
    </p>
  )
}
