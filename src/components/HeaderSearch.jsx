'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import { useClientMounted } from '@/hooks/useClientMount'
import useMediaQuery from '@/hooks/useMediaQuery'
import { getSearchShortcut, useSearchShortcut } from '@/hooks/useSearchShortcut'
import { useUiLanguage } from '@/hooks/useUiLanguage'
import { openSearchFromLink } from '@/lib/searchDialog'
import styles from './HeaderSearch.module.scss'

// Where the field shows (HeaderSearch.module.scss). Phones have the Search tab in the footer nav
const DESKTOP_QUERY = '(min-width: 768px)'

/**
 * The search field at the top of the right column, Threads-style. It looks like a field but is a
 * link: a click opens the search popup (components/search/SearchDialog), which does the typing,
 * and a click asking for a new tab still gets the /search page.
 */
export default function HeaderSearch() {
  const pathname = usePathname()
  const mounted = useClientMounted()
  const { language, t } = useUiLanguage()

  useSearchShortcut(useMediaQuery(DESKTOP_QUERY))

  // The search page opens with a field of its own
  if (pathname === '/search') return null

  const label = t('nav.search', null, 'Search')
  // The keys depend on the device, which the server cannot know
  const shortcut = mounted ? getSearchShortcut() : null

  return (
    <div className={styles.search} lang={language}>
      <Link
        href="/search"
        className={styles.search__field}
        aria-label={label}
        aria-haspopup="dialog"
        aria-keyshortcuts={shortcut?.aria}
        onClick={openSearchFromLink}
      >
        <MagnifyingGlassIcon size={18} className={styles.search__glyph} aria-hidden="true" />
        <span className={styles.search__label}>{label}</span>
        {/* Drawn for the eye only: the link announces the same keys through aria-keyshortcuts */}
        {shortcut && (
          <span className={styles.search__keys} aria-hidden="true">
            {shortcut.keys.map((key) => (
              <kbd key={key} className={styles.search__key}>
                {key}
              </kbd>
            ))}
          </span>
        )}
      </Link>
    </div>
  )
}
