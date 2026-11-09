'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import clsx from 'clsx'
import styles from './LaunchpadNav.module.scss'

// The coin launchpad's own pages. Coins is matched exactly: every other tab lives under it.
const TABS = [
  { path: '/launchpad', label: 'Launchpad', exact: true },
  { path: '/launchpad/launch', label: 'Launch' },
  { path: '/launchpad/bridge', label: 'Bridge' },
  { path: '/launchpad/vaults', label: 'Vaults' },
]

/** The strip between the launchpad's pages, under each page's title. */
export default function LaunchpadNav() {
  const pathname = usePathname() ?? ''
  return (
    <nav className={styles.coinsNav} aria-label="Launchpad">
      <ul className={styles.coinsNav__list}>
        {TABS.map((tab) => {
          const active = tab.exact ? pathname === tab.path : pathname === tab.path || pathname.startsWith(`${tab.path}/`)
          return (
            <li key={tab.path}>
              <Link href={tab.path} className={clsx(styles.coinsNav__tab, active && styles['coinsNav__tab--active'])} aria-current={active ? 'page' : undefined}>
                {tab.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
