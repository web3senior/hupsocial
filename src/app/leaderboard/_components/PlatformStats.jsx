import Link from 'next/link'
import { config } from '@/config/wagmi'
import { SOLANA_CHAINS } from '@/config/solana'
import Tooltip from '@/components/ui/Tooltip'
import { formatCompact, formatNumber } from './ranking'
import styles from './PlatformStats.module.scss'

// The chain's own picture, the way the header's switcher shows it. Solana's clusters ride in
// the same config the switcher reads, so a chain added there arrives here with its art.
const CHAIN_ART = new Map([...config.chains, ...SOLANA_CHAINS].map((chain) => [String(chain.id), chain.iconUrl]))
// This many chain icons, then a "+N" for the rest
const NETWORK_ICON_LIMIT = 5

const STATS = [
  { key: 'users', label: 'Users', hint: 'Everyone who joined with a wallet or an email. A linked email and wallet count once.' },
  { key: 'agents', label: 'Agents', href: '/agents' },
  { key: 'root_posts', label: 'Posts' },
  { key: 'comments', label: 'Comments' },
  { key: 'likes', label: 'Likes' },
  { key: 'views', label: 'Views' },
  { key: 'tips', label: 'Tips' },
  { key: 'premium', label: 'Premium' },
]

/**
 * Hup's own numbers in one quiet line over the standings: everything so far, and what the last 24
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
          <dt>Networks</dt>
          <dd>
            {stats ? formatNumber(networks.length) : <span className={styles.stats__shimmer} />}
            {networks.length > 0 && <Chains networks={networks} />}
          </dd>
        </div>
      </dl>
    </section>
  )
}

function Chains({ networks }) {
  const shown = networks.slice(0, NETWORK_ICON_LIMIT)
  const rest = networks.length - shown.length
  return (
    <Tooltip content={networks.map((network) => network.name).join(', ')}>
      <span className={styles.stats__chains} tabIndex={0} role="img" aria-label={networks.map((network) => network.name).join(', ')}>
        {shown.map((network) => {
          const art = CHAIN_ART.get(String(network.id))
          return (
            <span key={network.id} className={styles.stats__chain}>
              {/* eslint-disable-next-line @next/next/no-img-element -- chain art is inline data/remote SVG of mixed sizes */}
              {art ? <img src={art} alt="" /> : network.name.charAt(0)}
            </span>
          )
        })}
        {rest > 0 && <span className={styles.stats__more}>+{rest}</span>}
      </span>
    </Tooltip>
  )
}
