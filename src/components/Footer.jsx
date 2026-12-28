'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import useSWR from 'swr'
import clsx from 'clsx'
import { BellIcon, ChatCircleIcon, HouseIcon, MagnifyingGlassIcon, NotePencilIcon } from '@phosphor-icons/react'

import { toast } from '@/components/NextToast'
import HupiFace from '@/components/hupi/HupiFace'
import { ASSISTANT_NAME, ASSISTANT_PATH } from '@/config/hupi'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useClientMounted } from '@/hooks/useClientMount'
import { useScrollDim } from '@/hooks/useScrollDim'
import { useUiLanguage } from '@/hooks/useUiLanguage'
import { useChatDockStore } from '@/stores/useChatDockStore'
import { usePostStore } from '@/stores/usePostStore'
import { useSidebarStore } from '@/stores/useSidebarStore'
import { openConnect } from '@/lib/connectDialog'
import { hidesBottomNav, hidesCompose } from '@/lib/postRoute'
import { openSearchFromLink } from '@/lib/searchDialog'
import styles from './Footer.module.scss'

const ICON_SIZE = 26
// The icons keep a margin inside their box, and the logo fills its own
const HUPI_SIZE = 27

// Helper function synced with Aside to track active sub-routes accurately
const isActivePath = (pathname, path) => {
  if (!pathname || !path) return false
  if (path === '/') return pathname === '/'
  return pathname === path || pathname.startsWith(`${path}/`)
}

// The unread count: the same key as the sidebar's badge (components/Aside), so SWR shares one
// cached read and the sidebar's poll keeps this fresh too
const notificationsKey = (address) => `/api/v1/notifications?wallet_address=${address}&filter=inbox&limit=1`
const fetchJson = (url) => fetch(url).then((response) => response.json())

/**
 * The phone's bottom navigation, after X's: five icon tabs in a pill, and New post as a round
 * button standing on its end. Browsing down folds the pill to a round Home button on one side and
 * brings New post level with it on the other; browsing up unfolds it. It never leaves the screen.
 */
export default function Footer() {
  const mounted = useClientMounted()
  const pathname = usePathname()
  const isDimmed = useScrollDim()
  const { t } = useUiLanguage()
  // Identity follows the active network, like the sidebar's profile item
  const { address, isConnected } = useActiveWallet()
  const { data: notifications } = useSWR(isConnected && address ? notificationsKey(address) : null, fetchJson, { revalidateOnFocus: false })
  const unreadCount = notifications?.success ? (notifications.meta?.unread_count ?? 0) : 0

  const setIsComponentOpen = useSidebarStore((state) => state.setIsComponentOpen)
  const requestFeedRefresh = usePostStore((state) => state.requestFeedRefresh)

  // The chat room is a tab here rather than a floating pill (components/chat/ChatDock)
  const chatMode = useChatDockStore((state) => state.mode)
  const chatUnread = useChatDockStore((state) => state.unread)
  const openChat = useChatDockStore((state) => state.open)
  const minimizeChat = useChatDockStore((state) => state.minimize)
  const isChatOpen = chatMode !== 'minimized'

  // A keyboard inside the bar needs every tab, wherever the page is scrolled to
  const [hasKeyboardFocus, setHasKeyboardFocus] = useState(false)
  const isCompact = isDimmed && !isChatOpen && !hasKeyboardFocus

  if (!mounted) return null

  // The open room covers the page, so leaving for another tab has to put it away
  const closeChatOnNavigate = () => {
    if (isChatOpen) minimizeChat()
  }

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

  // The composer can only publish with a wallet behind it, so a signed-out tap gets the chooser
  const handleCompose = () => {
    if (!isConnected) {
      if (!openConnect()) toast('Please connect wallet', 'error')
      return
    }
    setIsComponentOpen(true)
  }

  const tabs = [
    { id: 'home', label: t('nav.foryou'), path: '/', icon: HouseIcon },
    { id: 'search', label: t('nav.search'), path: '/search', icon: MagnifyingGlassIcon },
    { id: 'hupi', label: `${ASSISTANT_NAME} AI`, path: ASSISTANT_PATH },
    { id: 'notifications', label: t('nav.notifications'), path: '/notifications', icon: BellIcon, unread: unreadCount },
    { id: 'chat', label: 'Chat', icon: ChatCircleIcon, unread: chatUnread },
  ]

  // While the room is open it owns the screen, so only the Chat tab reads as selected
  const isTabActive = (tab) => (tab.path ? !isChatOpen && isActivePath(pathname, tab.path) : isChatOpen)
  const activeIndex = tabs.findIndex(isTabActive)

  const renderTab = (tab) => {
    const Icon = tab.icon
    const isActive = isTabActive(tab)
    const props = {
      className: styles.footer__tab,
      'aria-label': tab.unread > 0 ? `${tab.label}, ${t('aside.unread', { count: tab.unread })}` : tab.label,
    }

    const content = (
      <span className={styles.footer__icon}>
        {/* The assistant's logo, in line or filled like the icons beside it, and still because it is on every page */}
        {Icon ? <Icon size={ICON_SIZE} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" /> : <HupiFace mood="still" isOutlined={!isActive} size={HUPI_SIZE} />}
        {tab.unread > 0 && <span className={styles.footer__dot} aria-hidden="true" />}
      </span>
    )

    if (!tab.path) {
      return (
        <button type="button" {...props} aria-pressed={isActive} onClick={() => (isChatOpen ? minimizeChat() : openChat())}>
          {content}
        </button>
      )
    }

    return (
      <Link
        href={tab.path}
        {...props}
        aria-current={isActive ? 'page' : undefined}
        aria-haspopup={tab.id === 'search' ? 'dialog' : undefined}
        onClick={(event) => {
          closeChatOnNavigate()
          if (tab.id === 'home') handleHomeLinkClick(event)
          if (tab.id === 'search') openSearchFromLink(event)
        }}
      >
        {content}
      </Link>
    )
  }

  return (
    <footer className={clsx(styles.footer, isCompact && styles['footer--compact'], hidesBottomNav(pathname) && styles['footer--hidden'])}>
      <nav
        className={styles.footer__bar}
        aria-label="Mobile Navigation"
        onFocus={(event) => {
          if (event.target.matches(':focus-visible')) setHasKeyboardFocus(true)
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setHasKeyboardFocus(false)
        }}
      >
        {/* One highlight that slides between tabs instead of each tab lighting up on its own */}
        <span
          className={clsx(styles.footer__highlight, activeIndex >= 0 && styles['footer__highlight--visible'])}
          style={{ '--tab-count': tabs.length, '--tab-index': Math.max(activeIndex, 0) }}
          aria-hidden="true"
        />
        <ul className={styles.footer__list}>
          {tabs.map((tab) => (
            <li key={tab.id} className={clsx(styles.footer__item, tab.id === 'home' && styles['footer__item--home'])}>
              {renderTab(tab)}
            </li>
          ))}
        </ul>
      </nav>

      {!hidesCompose(pathname) && (
        <button type="button" className={styles.footer__compose} onClick={handleCompose} aria-label={t('aside.createPost')} data-compose="">
          <NotePencilIcon size={26} weight="bold" aria-hidden="true" />
        </button>
      )}
    </footer>
  )
}
