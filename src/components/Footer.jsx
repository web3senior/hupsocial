'use client'

import React, { useCallback, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import useSWR from 'swr'
import clsx from 'clsx'
import {
  BellIcon,
  CaretUpIcon,
  ChatCircleIcon,
  GearSixIcon,
  HouseIcon,
  IslandIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SmileyIcon,
  UserIcon,
  UserSwitchIcon,
} from '@phosphor-icons/react'

import { toast } from '@/components/NextToast'
import Avatar from '@/components/ui/Avatar'
import NativePopover from '@/components/ui/NativePopover'
import StatusEditorSheet from '@/components/status/StatusEditorSheet'
import SwitchAccountDialog from '@/components/SwitchAccountDialog'
import { useClientMounted } from '@/hooks/useClientMount'
import { useScrollDim } from '@/hooks/useScrollDim'
import { useScrollChrome } from '@/hooks/useScrollChrome'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useProfile } from '@/hooks/useProfile'
import { useSidebarStore } from '@/stores/useSidebarStore'
import { usePostStore } from '@/stores/usePostStore'
import { useChatDockStore } from '@/stores/useChatDockStore'
import { openConnect } from '@/lib/connectDialog'
import { openSearchFromLink } from '@/lib/searchDialog'
import { shortAddress } from '@/lib/address'
import { profilePath } from '@/lib/username'
import { hidesBottomNav } from '@/lib/postRoute'
import styles from './Footer.module.scss'

// Helper function synced with Aside to track active sub-routes accurately
const isActivePath = (pathname, path) => {
  if (!pathname || !path) return false
  if (path === '/') return pathname === '/'
  return pathname === path || pathname.startsWith(`${path}/`)
}

// Which footer menu is open after one popover toggles
const trackMenu = (current, name, event) => (event.newState === 'open' ? name : current === name ? null : current)

// The unread count: the same key as the sidebar's badge (components/Aside), so SWR shares one
// cached read and the sidebar's poll keeps this fresh too
const notificationsKey = (address) => `/api/v1/notifications?wallet_address=${address}&filter=inbox&limit=1`
const fetchJson = (url) => fetch(url).then((response) => response.json())

// Same read and key as the home status strip (components/home/StatusStrip), so both share one cache entry
const fetchOwnStatus = async ([, address]) => {
  const response = await fetch(`/api/v1/users/status?address=${encodeURIComponent(address)}`, { cache: 'no-store' })
  const body = await response.json()
  if (!response.ok || !body.success) throw new Error(body.error || 'Could not load status')
  return body.data
}

export default function Footer() {
  const mounted = useClientMounted()
  const router = useRouter()
  // The bar dims to a faint outline the moment you browse downward and returns on the way up
  const isDimmed = useScrollDim()
  const pathname = usePathname()
  // Identity follows the active network, like the sidebar's profile item
  const { address, isConnected, kind } = useActiveWallet()
  const hasWallet = Boolean(isConnected && address)
  const { profile } = useProfile(hasWallet ? address : null)
  const { data: notifications } = useSWR(hasWallet ? notificationsKey(address) : null, fetchJson, { revalidateOnFocus: false })
  const unreadCount = notifications?.success ? (notifications.meta?.unread_count ?? 0) : 0

  const { data: ownStatus, mutate: setOwnStatus } = useSWR(hasWallet ? ['own-status', address] : null, fetchOwnStatus, {
    revalidateOnFocus: false,
  })

  const setIsComponentOpen = useSidebarStore((state) => state.setIsComponentOpen)
  const requestFeedRefresh = usePostStore((state) => state.requestFeedRefresh)

  // The chat room is a tab here rather than a floating pill (components/chat/ChatDock)
  const chatMode = useChatDockStore((state) => state.mode)
  const chatUnread = useChatDockStore((state) => state.unread)
  const openChat = useChatDockStore((state) => state.open)
  const minimizeChat = useChatDockStore((state) => state.minimize)
  const isChatOpen = chatMode !== 'minimized'

  // A menu is open: the tabs fold into one circle and the bubble that owns the menu widens into a card.
  // Only one auto popover is open at a time, so a close only clears the state if it was the open one.
  const [openMenu, setOpenMenu] = useState(null)
  const isExpanded = openMenu === 'account'
  const isFolded = openMenu !== null
  const popoverRef = useRef(null)
  const handleMenuToggle = useCallback((event) => setOpenMenu((current) => trackMenu(current, 'account', event)), [])
  const statusEditorRef = useRef(null)
  const switchDialogRef = useRef(null)

  const chromeRef = useScrollChrome(isDimmed && !isChatOpen && !isFolded, mounted, 'bottom')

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

  const navLinks = useMemo(() => [
    { name: 'Home', path: '/', icon: HouseIcon },
    { name: 'Search', path: '/search', icon: MagnifyingGlassIcon },
    // The bar hides on /islands itself (lib/postRoute's hidesBottomNav), so this tab never lights up
    { name: 'Island', path: '/islands', icon: IslandIcon },
    {
      name: 'Chat',
      action: () => (isChatOpen ? minimizeChat() : openChat()),
      icon: ChatCircleIcon,
      isActive: isChatOpen,
      hasDot: chatUnread > 0,
    },
  ], [isChatOpen, chatUnread, openChat, minimizeChat])

  // While the room is open it owns the screen, so only the Chat tab reads as selected
  const isItemActive = (item) => (item.path ? !isChatOpen && isActivePath(pathname, item.path) : Boolean(item.isActive))
  const activeIndex = navLinks.findIndex(isItemActive)
  // Folded, the bar keeps the current tab's glyph (Home off any tab) so it still says where you are
  const FoldedIcon = (navLinks[activeIndex] ?? navLinks[0]).icon

  // The open room covers the page, so leaving for another tab has to put it away
  const closeChatOnNavigate = () => {
    if (isChatOpen) minimizeChat()
  }

  const menuItems = [
    { id: 'post', name: 'New post', icon: PlusIcon },
    { id: 'status', name: ownStatus?.content ? 'Edit status' : 'Set status', icon: SmileyIcon },
    { id: 'profile', name: 'Profile', icon: UserIcon },
    // Switching juggles wagmi's EVM connections; on a Solana network identity is the Solana wallet
    ...(kind === 'evm' ? [{ id: 'switch', name: 'Switch accounts', icon: UserSwitchIcon }] : []),
    { id: 'settings', name: 'Settings', icon: GearSixIcon },
  ]

  const handleMenuAction = (id) => {
    popoverRef.current?.close()

    if (id === 'post') return setIsComponentOpen(true)
    if (id === 'status') return statusEditorRef.current?.open()
    if (id === 'switch') return switchDialogRef.current?.open()

    closeChatOnNavigate()
    router.push(id === 'profile' ? profilePath(address, profile?.username) : '/settings')
  }

  const isActivityActive = !isChatOpen && isActivePath(pathname, '/notifications')

  if (!mounted) return null

  const displayName = profile?.name || shortAddress(address)
  const subtitle = ownStatus?.content || (profile?.username ? `@${profile.username}` : shortAddress(address))

  const renderTab = (item) => {
    const Icon = item.icon
    const isActive = isItemActive(item)
    const label = item.hasDot ? `${item.name}, unread messages` : item.name
    const className = clsx(styles['footer__tab'], isActive && styles['footer__tab--active'])

    const content = (
      <>
        <span className={styles['footer__icon']}>
          <Icon size={22} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />
          {item.hasDot && <span className={styles['footer__dot']} aria-hidden="true" />}
        </span>
        <span className={styles['footer__label']}>{item.name}</span>
      </>
    )

    if (item.action) {
      return (
        <button
          type="button"
          className={className}
          onClick={item.action}
          aria-label={label}
          aria-pressed={isActive}
          tabIndex={isFolded ? -1 : undefined}
        >
          {content}
        </button>
      )
    }

    return (
      <Link
        href={item.path}
        className={className}
        aria-current={isActive ? 'page' : undefined}
        aria-label={label}
        aria-haspopup={item.path === '/search' ? 'dialog' : undefined}
        tabIndex={isFolded ? -1 : undefined}
        onClick={(event) => {
          closeChatOnNavigate()
          if (item.path === '/') handleHomeLinkClick(event)
          if (item.path === '/search') openSearchFromLink(event)
        }}
      >
        {content}
      </Link>
    )
  }

  const profileBubble = (
    <button
      type="button"
      className={clsx(styles['footer__profile'], isExpanded && styles['footer__profile--expanded'])}
      aria-label={isExpanded ? 'Close account menu' : 'Account menu'}
      aria-expanded={isExpanded}
    >
      {/* Plain picture: decorations overflow the bubble and crowd the card */}
      <Avatar className={styles['footer__avatar']} src={profile?.profileImage ?? ''} size={48} />
      {/* Plain mount and unmount: any exit motion holds the bubble wide while it folds */}
      {isExpanded && (
        <>
          <span className={styles['footer__identity']}>
            <span className={styles['footer__name']}>{displayName}</span>
            <span className={styles['footer__subtitle']}>{subtitle}</span>
          </span>
          <span className={styles['footer__caret']} aria-hidden="true">
            <CaretUpIcon size={16} weight="bold" />
          </span>
        </>
      )}
    </button>
  )


  return (
    <>
      {/* The open room is seated above the bar and closes from it, so the bar stays while it is open */}
      <footer ref={chromeRef} className={clsx(styles.footer, isFolded && styles['footer--expanded'], hidesBottomNav(pathname) && styles['footer--hidden'])}>
        <nav className={styles['footer__bar']} aria-label="Mobile Navigation">
          <ul
            className={styles['footer__list']}
            style={{ '--tab-count': navLinks.length, '--tab-index': Math.max(activeIndex, 0) }}
            aria-hidden={isFolded || undefined}
          >
            {/* One highlight that slides between tabs instead of each tab lighting up on its own */}
            <span
              className={clsx(styles['footer__highlight'], activeIndex >= 0 && styles['footer__highlight--visible'])}
              aria-hidden="true"
            />
            {navLinks.map((item) => (
              <li key={item.name} className={styles['footer__item']}>
                {renderTab(item)}
              </li>
            ))}
          </ul>

          {/* Folded face: tapping it is a tap outside the menu, which light-dismisses it */}
          <span className={styles['footer__folded']} aria-hidden="true">
            <FoldedIcon size={24} weight="fill" />
          </span>
        </nav>

        {/* Activity sits beside the profile picture, a round bubble with the unread dot */}
        {hasWallet && (
          <Link
            href="/notifications"
            className={clsx(styles['footer__activity'], isActivityActive && styles['footer__activity--active'])}
            aria-label={unreadCount > 0 ? `Activity, ${unreadCount} unread` : 'Activity'}
            aria-current={isActivityActive ? 'page' : undefined}
            tabIndex={isFolded ? -1 : undefined}
            onClick={closeChatOnNavigate}
          >
            <span className={styles['footer__bell']}>
              <BellIcon size={22} weight={isActivityActive ? 'fill' : 'regular'} aria-hidden="true" />
              {unreadCount > 0 && <span className={styles['footer__dot']} aria-hidden="true" />}
            </span>
          </Link>
        )}

        {hasWallet ? (
          <NativePopover
            ref={popoverRef}
            trigger={profileBubble}
            placement="top-end"
            className={styles['footer__menu']}
            onToggle={handleMenuToggle}
          >
            <ul className={styles['footer__menu-list']}>
              {menuItems.map((item) => {
                const Icon = item.icon
                return (
                  <li key={item.id}>
                    <button type="button" className={styles['footer__menu-item']} onClick={() => handleMenuAction(item.id)}>
                      <span className={styles['footer__menu-icon']}>
                        <Icon size={20} weight="fill" aria-hidden="true" />
                      </span>
                      {item.name}
                    </button>
                  </li>
                )
              })}
            </ul>
          </NativePopover>
        ) : (
          <button
            type="button"
            className={styles['footer__profile']}
            aria-label="Connect wallet"
            onClick={() => {
              if (!openConnect()) toast('Please connect wallet', 'error')
            }}
          >
            <span className={styles['footer__connect']}>
              <UserIcon size={24} aria-hidden="true" />
            </span>
          </button>
        )}
      </footer>

      {/* Outside the footer: the footer hides itself while any modal is open, and would take the sheet with it */}
      {hasWallet && (
        <StatusEditorSheet
          ref={statusEditorRef}
          status={ownStatus}
          profileImage={profile?.profileImage}
          onSaved={(next) => setOwnStatus(next, { revalidate: false })}
        />
      )}
      {hasWallet && kind === 'evm' && <SwitchAccountDialog ref={switchDialogRef} />}
    </>
  )
}
