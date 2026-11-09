import { WarningIcon } from '@phosphor-icons/react/dist/ssr'
import styles from './OfficialTokenNotice.module.scss'

export const DESCRIPTION ='Hup has not launched an official $HUP token. A matching name or symbol does not imply affiliation. Launchpad listings are user-created and do not imply endorsement. Verify announcements through Hup’s official channels before trading.'

/** A small caution tape, also shown beside coins with potentially confusing names. */
export default function OfficialTokenNotice({ launch }) {
  if (launch) {
    const name = String(launch.name || '').normalize('NFKC')
    const symbol = String(launch.symbol || '').normalize('NFKC').trim().replace(/^\$/, '')
    const matchesName = /(^|[^\p{L}\p{N}])hup($|[^\p{L}\p{N}])/iu.test(name)
    if (!matchesName && symbol.toUpperCase() !== 'HUP') return null
  }

  return (
    <aside className={styles.notice} aria-label={DESCRIPTION} title={DESCRIPTION}>
      <WarningIcon className={styles.notice__icon} size={16} weight="fill" aria-hidden="true" />
      <span className={styles.notice__text}>No official $HUP token yet. Beware of impersonators. Launchpad listings are not endorsements.</span>
    </aside>
  )
}
