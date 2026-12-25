'use client'

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import useSWR from 'swr'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import clsx from 'clsx'
import { CircleIcon, EqualsIcon, UserIcon, XIcon } from '@phosphor-icons/react'
import logo from '@/../public/logo.svg'
import NewPost from '@/components/NewPost'
import { toast } from '@/components/NextToast'
import { useClientMounted } from '@/hooks/useClientMount'
import { useFaviconBadge } from '@/hooks/useFaviconBadge'
import { useTitleBadge } from '@/hooks/useTitleBadge'
import { useProfile } from '@/hooks/useProfile'
import { getSearchShortcut, useSearchShortcut } from '@/hooks/useSearchShortcut'
import { useUiLanguage } from '@/hooks/useUiLanguage'
import { profilePath } from '@/lib/username'
import { MORE_NAV_ITEMS_SCHEMA, useSidebarStore } from '@/stores/useSidebarStore'
import { usePostStore } from '@/stores/usePostStore'
import { openConnect } from '@/lib/connectDialog'
import { openSearchFromLink } from '@/lib/searchDialog'
import { wordmarkFont } from '@/lib/wordmarkFont'
import BatchLikeTrigger from './BatchLikeTrigger'
import MoreMenu from './MoreMenu'
import { SidebarCaret } from './Icons'
import NativeDialog from './ui/NativeDialog'
import Tooltip from './ui/Tooltip'
import NavBadge from './ui/NavBadge'
import Avatar from './ui/Avatar'
import VoiceAssistant from '@/components/voice/VoiceAssistant'
import RadioDock from '@/components/radio/RadioDock'
import styles from './Aside.module.scss'

// A visible tab revalidates on focus and on every client-side navigation, so its tick only has to
// cover a reader sitting still on one page. A hidden tab polls for one reason — raising the
// favicon badge — and nobody is waiting on it, so it ticks far more slowly.
// Two breakpoint queries instead of a resize listener: `change` fires once per crossing, where
// resize fired on every pixel of a window drag and re-read the width each time
const TABLET_QUERY = '(min-width: 768px)'
const DESKTOP_QUERY = '(min-width: 1024px)'
const subscribeViewport = (onChange) => {
  const queries = [window.matchMedia(TABLET_QUERY), window.matchMedia(DESKTOP_QUERY)]
  queries.forEach((query) => query.addEventListener('change', onChange))
  return () => queries.forEach((query) => query.removeEventListener('change', onChange))
}
const getViewport = () =>
  window.matchMedia(DESKTOP_QUERY).matches ? 'desktop' : window.matchMedia(TABLET_QUERY).matches ? 'tablet' : 'mobile'
const getServerViewport = () => 'desktop'

const NOTIFICATION_POLL_MS = 120_000
const HIDDEN_NOTIFICATION_POLL_MS = 300_000

const NAV_COMPONENTS = {
  'new-post': NewPost,
}

// Inline pills a nav item can opt into via `badge` in the store. Colors are theme tokens
// (Globals.scss defines each pair per theme), so nothing here changes per theme.
const NAV_BADGES = {
  new: { label: 'NEW', background: 'var(--new-badge-background)', color: 'var(--new-badge-color)' },
  orange: { label: 'NEW', background: 'var(--new-orange-badge-background)', color: 'var(--new-orange-badge-color)' },
}

// Split the flat nav list on its dividers so each group renders as its own section
const groupNavItems = (items) =>
  items
    .reduce(
      (groups, item) => {
        if (item.type === 'divider') {
          groups.push({ id: item.id, items: [] })
        } else {
          groups[groups.length - 1].items.push(item)
        }
        return groups
      },
      [{ id: 'primary', items: [] }]
    )
    .filter((group) => group.items.length > 0)

const isActivePath = (pathname, path) => {
  if (!pathname || !path) return false
  if (path === '/') return pathname === '/'
  return pathname === path || pathname.startsWith(`${path}/`)
}

// A section row links to one route but owns several (config/sections.js), so it has
// to stay lit on any of them — plain `path` matching would drop the highlight the
// moment the user moved to a sibling tab.
const isActiveItem = (pathname, item) =>
  isActivePath(pathname, item.path) || Boolean(item.activePaths?.some((path) => isActivePath(pathname, path)))

const normalizeNavItem = (item) => {
  if (item.name === 'br' || item.type === 'divider') {
    return {
      id: item.id,
      type: 'divider',
    }
  }

  return {
    id: item.id ?? item.path ?? item.href ?? item.component ?? item.name ?? item.label,
    name: item.name ?? item.label,
    labelKey: item.labelKey,
    path: item.path ?? item.href,
    activePaths: item.activePaths,
    icon: item.icon,
    component: item.component,
    badge: item.badge,
  }
}

// `item.name` stays English — it is the row's identity (data-icon, notification match) — while
// `label` is what the reader sees in their interface language
const NavLink = ({ item, label, unreadText, isActive, isCompact, showTooltip, unreadCount, shortcut, onNavigate, onLinkClick }) => {
  const setIsComponentOpen = useSidebarStore((state) => state.setIsComponentOpen)
  // The wallet for the active network: a Solana wallet on a Solana cluster, EVM elsewhere
  const { isConnected: canCompose } = useActiveWallet()

  if (item.type === 'divider') {
    return <hr className={styles.divider} aria-hidden="true" />
  }

  const Icon = item.icon ?? CircleIcon
  const Component = typeof item.component === 'string' ? NAV_COMPONENTS[item.component] : item.component

  // Match target item flags against common dynamic identifier properties
  const badge = NAV_BADGES[item.badge]
  const isNotificationItem = item.id === 'notifications' || item.path === '/notifications' || item.name === 'Notifications'
  // The visible label already names an expanded item, so it only needs aria-label when compact
  // (icon only). Overriding the text in every state hid the unread count from screen readers,
  // and the compact dot is aria-hidden, so the count rides in the label instead.
  const unreadLabel = isNotificationItem && unreadCount > 0 ? `, ${unreadText}` : ''
  const accessibleName = isCompact ? `${label}${unreadLabel}` : undefined

  const content = (
    <>
      <div className={styles.iconWrapper} data-icon={item.name}>
        {item.avatarSrc !== undefined ? (
          <Avatar className={clsx(styles.navAvatar, isActive && styles.navAvatarActive)} src={item.avatarSrc} size={20} />
        ) : (
          <Icon size={20} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />
        )}

        {/* Render a tiny alert badge overlay over icon when sidebar is tightly compact */}
        {isNotificationItem && isCompact && unreadCount > 0 && <span className={styles.notificationBadgeDot} aria-hidden="true" />}
      </div>
      {!isCompact && <span className={styles.linkText}>{label}</span>}

      {badge && !isCompact && <NavBadge label={badge.label} background={badge.background} color={badge.color} />}

      {/* Drawn for the eye only: the link announces the same keys through aria-keyshortcuts */}
      {shortcut && !isCompact && (
        <span className={styles.shortcut} aria-hidden="true">
          {shortcut.keys.map((key) => (
            <kbd key={key} className={styles.shortcut__key}>
              {key}
            </kbd>
          ))}
        </span>
      )}

      {/* Render full numeric indicator tag layout when sidebar is wide/expanded */}
      {isNotificationItem && !isCompact && unreadCount > 0 && (
        <span className={styles.notificationBadgeCounter}>
          <span aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>
          <span className={styles.visuallyHidden}>{unreadText}</span>
        </span>
      )}
    </>
  )

  if (Component) {
    return (
      <>
        <Tooltip content={showTooltip ? label : null} placement="right" size="compact" hoverOnly>
          <button
            type="button"
            className={clsx(styles.link, styles.moreButton)}
            aria-label={accessibleName}
            onClick={() => {
              // The composer can only publish with a wallet behind it — offer the chooser here
              // rather than letting the author write a whole post into a dialog that cannot submit
              if (!canCompose) {
                if (!openConnect()) toast('Please connect wallet', 'error')
                return
              }
              setIsComponentOpen(true)
              onNavigate?.()
            }}
          >
            {content}
          </button>
        </Tooltip>
      </>
    )
  }

  return (
    <Tooltip content={showTooltip ? label : null} placement="right" size="compact" hoverOnly>
      <Link
        href={item.path}
        prefetch={item.prefetch}
        className={clsx(styles.link, isActive && styles.linkActive)}
        aria-label={accessibleName}
        aria-current={isActive ? 'page' : undefined}
        aria-keyshortcuts={shortcut?.aria}
        aria-haspopup={item.id === 'search' ? 'dialog' : undefined}
        onClick={(event) => {
          onLinkClick?.(event)
          onNavigate?.()
        }}
      >
        {content}
      </Link>
    </Tooltip>
  )
}

export default function Aside({ inLayoutGrid = false, hideFloatingActions = false, drawerOnly = false }) {
  const pathname = usePathname()
  const isAgentsPage = isActivePath(pathname, '/agents')
  // Identity follows the active network (hooks/useActiveWallet): profile link, avatar and
  // the notification badge all belong to the wallet that signs on this network
  const { address, isConnected } = useActiveWallet()
  const mounted = useClientMounted()
  const { language, t } = useUiLanguage()

  const getNavItems = useSidebarStore((state) => state.getNavItems)
  const claimLegacyBatch = useSidebarStore((state) => state.claimLegacyBatch)

  // Safe item fallback array structure avoids runtime evaluation crash errors
  const navItems = useMemo(() => getNavItems(address) ?? [], [getNavItems, address])
  const isMenuOpen = useSidebarStore((state) => state.isMenuOpen)
  const toggleMenu = useSidebarStore((state) => state.toggleMenu)
  const isMobileMenuOpen = useSidebarStore((state) => state.isMobileMenuOpen)
  const closeMobileMenu = useSidebarStore((state) => state.closeMobileMenu)
  const isComponentOpen = useSidebarStore((state) => state.isComponentOpen)
  const setIsComponentOpen = useSidebarStore((state) => state.setIsComponentOpen)

  // Hand any pre-wallet basket over to the first wallet that connects
  useEffect(() => {
    if (isConnected && address) claimLegacyBatch(address)
  }, [isConnected, address, claimLegacyBatch])

  const { data: notifData, mutate: revalidateUnread } = useSWR(
    // `filter=inbox` counts only what other people did — the same set the notifications page
    // opens on, so the badge always clears by reading the feed.
    isConnected && address ? `/api/v1/notifications?wallet_address=${address}&filter=inbox&limit=1` : null,
    (url) => fetch(url).then((r) => r.json()),
    // refreshWhenHidden keeps the poll alive in a background tab — without it the favicon badge
    // could never appear while the user is away. SWR re-reads a function interval on each tick,
    // which is what lets the hidden tab hold the badge without polling at the visible rate.
    {
      refreshInterval: () => (typeof document !== 'undefined' && document.hidden ? HIDDEN_NOTIFICATION_POLL_MS : NOTIFICATION_POLL_MS),
      revalidateOnFocus: true,
      refreshWhenHidden: true,
    }
  )
  const unreadCount = notifData?.success ? (notifData.meta?.unread_count ?? 0) : 0

  useFaviconBadge(unreadCount)
  useTitleBadge(unreadCount)

  // Client-side navigation fires no focus event and never remounts the layout, so without this the
  // badge only moves on the poll tick.
  useEffect(() => {
    revalidateUnread()
  }, [pathname, revalidateUnread])

  const viewport = useSyncExternalStore(subscribeViewport, getViewport, getServerViewport)
  const isWideScreen = viewport !== 'mobile'
  const isTablet = viewport === 'tablet'
  const drawerRef = useRef(null)

  const navLinks = useMemo(
    () =>
      navItems.map(normalizeNavItem).filter((item) => item.id !== 'profile' && (item.type === 'divider' || item.path || item.component)),
    [navItems]
  )
  const hasWallet = Boolean(isConnected && address)
  const { profile } = useProfile(hasWallet ? address : null)

  // Profile closes the account group with the connected wallet's picture and page, or
  // the connect flow for a signed-out visitor
  const profileItem = useMemo(
    () =>
      hasWallet
        ? { id: 'profile', name: 'Profile', path: profilePath(address, profile?.username), avatarSrc: profile?.profileImage ?? '' }
        : { id: 'profile', name: 'Profile', path: '/connect', icon: UserIcon, prefetch: false },
    [hasWallet, address, profile?.username, profile?.profileImage]
  )

  const navGroups = useMemo(() => {
    const groups = groupNavItems(navLinks)
    const last = groups[groups.length - 1]
    return last ? [...groups.slice(0, -1), { ...last, items: [...last.items, profileItem] }] : [{ id: 'primary', items: [profileItem] }]
  }, [navLinks, profileItem])

  // drawerOnly (Hup Island's full-window world): no rail at any width, just the drawer its own
  // menu button opens
  const isMobileLayout = !isWideScreen || drawerOnly
  const isExpanded = isMobileLayout || (!isTablet && isMenuOpen)
  const isCompact = !isExpanded
  // Only the desktop rail is the viewer's choice: tablet is always compact and mobile is the drawer.
  // isMenuOpen is persisted by the store, so the choice survives reloads.
  const canToggleRail = !isMobileLayout && !isTablet
  const shouldShowMobileMenu = isMobileLayout && isMobileMenuOpen
  const closeSidebar = closeMobileMenu

  // The drawer has no keyboard to speak of, so the keys work exactly where the rail shows them
  useSearchShortcut(!isMobileLayout)

  useEffect(() => {
    closeMobileMenu()
  }, [pathname, isWideScreen, closeMobileMenu])

  useEffect(() => {
    if (mounted && shouldShowMobileMenu) drawerRef.current?.open()
    else drawerRef.current?.close()
  }, [mounted, shouldShowMobileMenu])

  // How much of the viewport's left edge this sidebar actually owns, published as
  // --aside-width on the root element so CSS can size against the real footprint instead of
  // assuming the widest state (the NFT Market's card does — see MarketViews.module.scss,
  // which used to pin a ghost 250px gap beside a compact sidebar and shove the page right).
  // A ResizeObserver publishes the actual rendered width, including padding and borders,
  // so consumers follow the sidebar's footprint. Nothing here re-renders — the value goes
  // straight to a custom property. On the mobile layout the element parks off-canvas at its
  // full width, so what it owns is zero. Before mount the placeholder renders untracked and
  // the property stays unset — consumers fall back to the expanded width, which is exactly
  // what the placeholder shows.
  const asideRef = useRef(null)

  useEffect(() => {
    const root = document.documentElement
    const aside = asideRef.current
    if (!aside) return undefined

    if (isMobileLayout) {
      root.style.setProperty('--aside-width', '0px')
      return () => root.style.removeProperty('--aside-width')
    }

    const publish = () => root.style.setProperty('--aside-width', `${aside.getBoundingClientRect().width}px`)
    publish()
    const observer = new ResizeObserver(publish)
    observer.observe(aside)

    return () => {
      observer.disconnect()
      root.style.removeProperty('--aside-width')
    }
  }, [isMobileLayout, mounted])

  const tooltipReady = isCompact

  // The scrollbar thumb is transparent at rest and only painted while the list is hovered or
  // scrolling (SCSS). Scroll fires per frame, so the class is toggled on the element directly
  // instead of through state — re-rendering the whole nav 60 times a second buys nothing.
  const navListRef = useRef(null)
  const scrollIdleTimer = useRef(null)

  const handleNavListScroll = () => {
    const list = navListRef.current
    if (!list) return
    list.classList.add(styles.navListScrolling)
    clearTimeout(scrollIdleTimer.current)
    scrollIdleTimer.current = setTimeout(() => list.classList.remove(styles.navListScrolling), 600)
  }

  useEffect(() => () => clearTimeout(scrollIdleTimer.current), [])

  const requestFeedRefresh = usePostStore((state) => state.requestFeedRefresh)

  // Home link double-duty: scrolled down -> back to top, already at top -> pull fresh posts
  const handleHomeLinkClick = (event) => {
    if (pathname !== '/') return

    event.preventDefault()

    if (document.documentElement.scrollTop > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } else {
      requestFeedRefresh()
    }
  }

  if (!mounted) {
    return <aside className={clsx(styles.aside, styles['aside--placeholder'], inLayoutGrid && styles['aside--grid'])} aria-hidden="true" />
  }

  const unreadText = t('aside.unread', { count: unreadCount > 99 ? '99+' : unreadCount })
  const moreLabel = t('nav.more')
  const searchShortcut = isMobileLayout ? undefined : getSearchShortcut()
  // Rows that do more than go to their page
  const linkClickHandlers = { foryou: handleHomeLinkClick, search: openSearchFromLink }

  const isMoreActive = MORE_NAV_ITEMS_SCHEMA.some((item) => isActiveItem(pathname, item))

  const renderMoreMenu = (trigger, placement) => <MoreMenu trigger={trigger} placement={placement} />

  const SidebarSurface = isMobileLayout ? NativeDialog : 'aside'
  const surfaceProps = isMobileLayout
    ? {
        ref: drawerRef,
        lightDismiss: true,
        onCancel: (event) => event.stopPropagation(),
        onClose: (event) => {
          event.stopPropagation()
          closeMobileMenu()
        },
      }
    : { ref: asideRef }

  return (
    <>
      <SidebarSurface
        {...surfaceProps}
        id="main-sidebar"
        aria-label={t('aside.mainMenu')}
        lang={language}
        className={clsx(
          styles.aside,
          inLayoutGrid && styles['aside--grid'],
          isMobileLayout ? styles.aside__drawer : isExpanded ? styles.expanded : styles.compact
        )}
      >
        <div className={styles.navContainer}>
          <header className={styles.header}>
            <div className={styles.logoWrapper}>
              {/* The name when open; the compact rail only has room for the logo */}
              <Link
                href="/"
                className={clsx(isExpanded ? [styles.wordmark, wordmarkFont.className] : styles.logoMark)}
                aria-label={`Hup, ${t('nav.foryou')}`}
              >
                {isExpanded ? (
                  <>
                    Hu<span className={styles.wordmark__hat}>p</span>
                  </>
                ) : (
                  <Image src={logo} alt="" width={24} height={24} />
                )}
              </Link>
            </div>

            {isMobileLayout && (
              <div className={styles.header__actions}>
                <button type="button" className={styles.header__button} onClick={closeMobileMenu} aria-label={t('aside.closeMenu')}>
                  <XIcon size={20} aria-hidden="true" />
                </button>
              </div>
            )}
          </header>

          {/* The site navigation landmark; the drawer/aside around it is only its container */}
          <nav className={styles.navList} ref={navListRef} onScroll={handleNavListScroll} aria-label={t('aside.primary')}>
            {navGroups.map((group, groupIndex) => (
              <section key={group.id} className={styles.navSection}>
                {groupIndex > 0 && <hr className={styles.divider} aria-hidden="true" />}

                <ul className={styles.navSection__list}>
                  {group.items.map((item) => (
                    <li key={item.id}>
                      <NavLink
                        item={item}
                        label={t(item.labelKey ?? `nav.${item.id}`, null, item.name)}
                        unreadText={unreadText}
                        isActive={isActiveItem(pathname, item)}
                        isCompact={isCompact}
                        showTooltip={tooltipReady}
                        unreadCount={unreadCount}
                        shortcut={item.id === 'search' ? searchShortcut : undefined}
                        onNavigate={isMobileLayout ? closeSidebar : undefined}
                        onLinkClick={linkClickHandlers[item.id]}
                      />
                    </li>
                  ))}

                  {/* More closes the list in every width, so it never moves between rail states */}
                  {groupIndex === navGroups.length - 1 && (
                    <li>
                      {renderMoreMenu(
                        <Tooltip content={tooltipReady ? moreLabel : null} placement="right" size="compact" hoverOnly>
                          <button
                            type="button"
                            className={clsx(styles.link, styles.moreButton, isMoreActive && styles.linkActive)}
                            aria-label={isCompact ? moreLabel : undefined}
                          >
                            <div className={styles.iconWrapper}>
                              <EqualsIcon size={20} aria-hidden="true" />
                            </div>
                            <span className={styles.linkText}>{moreLabel}</span>
                          </button>
                        </Tooltip>,
                        isCompact ? 'right-end' : 'top-start'
                      )}
                    </li>
                  )}
                </ul>
              </section>
            ))}
          </nav>
        </div>
      </SidebarSurface>

      {/* At the end of the header when open, straddling the edge of the compact rail, which has no
          room for it. Outside the aside (which clips its overflow) as one element for both, so
          keyboard focus stays on it across a toggle. */}
      {canToggleRail && (
        <div className={clsx(styles.railToggle, isExpanded && styles['railToggle--expanded'])}>
          <Tooltip content={isExpanded ? t('aside.collapse') : t('aside.expand')} placement="right" size="compact" hoverOnly>
            <button
              type="button"
              className={styles.railToggle__button}
              onClick={toggleMenu}
              aria-label={isExpanded ? t('aside.collapse') : t('aside.expand')}
              aria-expanded={isExpanded}
              aria-controls="main-sidebar"
            >
              <SidebarCaret isOpen={isExpanded} />
            </button>
          </Tooltip>
        </div>
      )}

      {/* The composer must stay outside the drawer that closes when Post is tapped. */}
      {isComponentOpen && <NewPost onClose={() => setIsComponentOpen(false)} />}

      {!hideFloatingActions && (
        <>
          <div className={styles.floatingActions}>
            {/* Hup Radio's player, a little tabletop set in the corner (components/radio/RadioDock) */}
            <RadioDock />

            {!isAgentsPage && <BatchLikeTrigger className={styles.floatingActions__button} badgeClassName={styles.floatingActions__badge} />}
          </div>

          {/* Hup by voice, in the left corner. After the others, so it stays on top wherever it is dragged */}
          <div className={clsx(styles.floatingActions, styles['floatingActions--left'])}>
            <VoiceAssistant />
          </div>
        </>
      )}
    </>
  )
}
