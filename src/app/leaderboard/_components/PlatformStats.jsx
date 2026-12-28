import Link from 'next/link'
import Tooltip from '@/components/ui/Tooltip'
import { formatCompact, formatNumber } from './ranking'
import styles from './PlatformStats.module.scss'

const STATS = [
  { key: 'users', label: 'Users', hint: 'Everyone who joined with a wallet or an email. A linked email and wallet count once.' },
  { key: 'agents', label: 'Agents', href: '/agents' },
  { key: 'root_posts', label: 'Posts' },
  { key: 'comments', label: 'Comments' },
  { key: 'likes', label: 'Likes' },
  { key: 'views', label: 'Views' },
  { key: 'tips', label: 'Tips' },
]

/**
 * Hup's own numbers, quietly over the standings: everything so far, and what the last 24
 * hours added where they added anything.
 * @param {Object} props
 * @param {Object} [props.stats] All-time totals by key; nothing yet draws placeholders.
 * @param {Object} [props.dayStats] The same keys, for the last 24 hours.
 * @param {Array<{id: number|string, name: string}>} [props.networks] The networks Hup runs on.
 */
export default function PlatformStats({ stats, dayStats, networks = [] }) {
  return (
    <section aria-label="Hup in numbers" aria-busy={!stats || undefined}>
      <dl className={styles.stats}>
        {STATS.map(({ key, label, hint, href }) => {
          const added = dayStats?.[key] ?? 0
          const name = href ? <Link href={href}>{label}</Link> : label
          return (
            <div key={key} className={styles.stats__item}>
              <dt>{hint ? <Tooltip content={hint}><span tabIndex={0}>{label}</span></Tooltip> : name}</dt>
              <dd>
                {stats ? (stats[key] >= 10000 ? formatCompact(stats[key]) : formatNumber(stats[key])) : <span className={styles.stats__shimmer} />}
                {added > 0 && (
                  <span className={styles.stats__added} title={`${formatNumber(added)} in the last 24 hours`}>
                    +{formatCompact(added)}
                    <span className={styles.stats__words}> in the last 24 hours</span>
                  </span>
                )}
              </dd>
            </div>
          )
        })}

        <div className={styles.stats__item}>
          <dt>
            {networks.length > 0 ? (
              <Tooltip content={networks.map((network) => network.name).join(', ')}>
                <span tabIndex={0}>Networks</span>
              </Tooltip>
            ) : (
              'Networks'
            )}
          </dt>
          <dd>{stats ? formatNumber(networks.length) : <span className={styles.stats__shimmer} />}</dd>
        </div>
      </dl>
    </section>
  )
}
