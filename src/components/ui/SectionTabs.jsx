'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import clsx from 'clsx'
import { SECTIONS } from '@/config/sections'
import styles from './SectionTabs.module.scss'

/**
 * Sub-navigation for the routes bundled under one sidebar row (config/sections.js).
 * Sits between the page title and the page's own container, and carries its own
 * container so every section page lines the strip up with the content below it
 * without repeating the wrapper. Links rather than buttons: every tab is a real
 * page, so middle-click, open-in-new-tab and a plain reload all keep working.
 * @param {Object} props
 * @param {string} props.section Its key in SECTIONS.
 * @param {string} [props.width] The page container's data-width.
 * @param {Object<string, React.ElementType>} [props.icons] A Phosphor icon for each tab, by the tab's id.
 * @param {string} [props.className]
 * @param {React.ReactNode} [props.children] The section's own tools, such as a search, on the strip's
 *   line. With them the strip is only as wide as its tabs.
 */
export default function SectionTabs({ section, className, width = 'medium', icons = {}, children }) {
  const pathname = usePathname() ?? ''
  const config = SECTIONS[section]

  if (!config) return null

  // Prefix match so detail routes (/nfts/offers, /drops/[id]) keep their tab lit. When one tab's
  // path nests inside another's (/stocks and /stocks/market) only the longest match lights up.
  const matches = config.tabs.filter((tab) => pathname === tab.path || pathname.startsWith(`${tab.path}/`))
  const activeId = matches.sort((a, b) => b.path.length - a.path.length)[0]?.id

  return (
    <div className={clsx('__container', styles.sectionTabs, children && styles['sectionTabs--tools'], className)} data-width={width}>
      <nav className={styles.sectionTabs__nav} aria-label={`${config.name} sections`}>
        <ul className={styles.sectionTabs__list}>
          {config.tabs.map((tab) => {
            const isActive = tab.id === activeId
            const Icon = icons[tab.id]

            return (
              <li key={tab.id} className={styles.sectionTabs__item}>
                <Link
                  href={tab.path}
                  className={clsx(styles.sectionTabs__tab, isActive && styles['sectionTabs__tab--active'])}
                  aria-current={isActive ? 'page' : undefined}
                >
                  {Icon && <Icon size={16} weight={isActive ? 'fill' : 'bold'} aria-hidden="true" />}
                  {tab.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
      {children}
    </div>
  )
}
