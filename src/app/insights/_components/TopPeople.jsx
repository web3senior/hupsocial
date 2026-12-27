'use client'

import Profile from '@/components/Profile'
import { profileFallbackFromRow } from '@/hooks/useProfile'
import { formatNumber, formatShort } from './format'
import { POST_METRIC_DETAILS } from './metrics'
import Panel from './Panel'
import styles from './TopPeople.module.scss'

/* Likes, comments and reposts are public. Views are not, so who only looked is never listed. */
const PUBLIC_METRICS = POST_METRIC_DETAILS.filter((metric) => metric.key !== 'views')

/**
 * The people who reacted to the account's posts most often in the period.
 * @param {Object} props
 * @param {Array} props.people Each with an address, a name when it has one, and its counts.
 */
export default function TopPeople({ people }) {
  if (!people.length) return null

  return (
    <Panel title="Your biggest fans" intro="They reacted to your posts the most in this period.">
      <ol className={styles.people__list}>
        {people.map((person) => (
          <li key={person.wallet_address} className={styles.people__person}>
            <Profile variant="fullWithoutTime" creator={person.wallet_address} fallback={profileFallbackFromRow(person)} fingerprint={false} className={styles.people__profile} />
            <span className={styles.people__counts}>
              {PUBLIC_METRICS.filter((metric) => person[metric.key] > 0).map((metric) => (
                <span key={metric.key} className={styles.people__count} role="img" aria-label={`${formatNumber(person[metric.key])} ${person[metric.key] === 1 ? metric.one : metric.many}`}>
                  <metric.Icon size={16} />
                  {formatShort(person[metric.key])}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  )
}
