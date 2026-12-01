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
  CheckIcon,
  GearSixIcon,
  HouseIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SmileyIcon,
  UserIcon,
} from '@phosphor-icons/react'

import { toast } from '@/components/NextToast'
import Avatar from '@/components/ui/Avatar'
import NativePopover from '@/components/ui/NativePopover'
import StatusEditorSheet from '@/components/status/StatusEditorSheet'
import { useClientMounted } from '@/hooks/useClientMount'
import { useScrollDim } from '@/hooks/useScrollDim'
import { useScrollChrome } from '@/hooks/useScrollChrome'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useProfile } from '@/hooks/useProfile'
import { useSwitchNetwork } from '@/hooks/useSwitchNetwork'
import { MORE_NAV_ITEMS_SCHEMA, NAV_ITEMS_SCHEMA, useSidebarStore } from '@/stores/useSidebarStore'
import { usePostStore } from '@/stores/usePostStore'
import { useChatDockStore } from '@/stores/useChatDockStore'
import { openConnect } from '@/lib/connectDialog'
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

// The sections a phone can't reach without the sidebar, as tiles in the network menu. Names and icons
// come from the sidebar's own schema so both lists stay in step; reorder or trim the ids here.
const APP_IDS = ['radio', 'games', 'communities', 'stocks', 'predict', 'bazaar', 'launchpad', 'polls', 'articles']
const APPS = APP_IDS.map((id) => [...NAV_ITEMS_SCHEMA, ...MORE_NAV_ITEMS_SCHEMA].find((item) => item.id === id)).filter(Boolean)

// Which footer menu is open after one popover toggles
const trackMenu = (current, name, event) => (event.newState === 'open' ? name : current === name ? null : current)

const chainMark = (chain) => (chain?.iconUrl ? <img src={chain.iconUrl} alt="" /> : chain?.name?.charAt(0))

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
  const { address, isConnected } = useActiveWallet()
  const hasWallet = Boolean(isConnected && address)
  const { profile } = useProfile(hasWallet ? address : null)
  const { chain, chainId, chains, switchTo } = useSwitchNetwork()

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
  const isNetworkOpen = openMenu === 'network'
  const isFolded = openMenu !== null
  const popoverRef = useRef(null)
  const networkRef = useRef(null)
  const handleMenuToggle = useCallback((event) => setOpenMenu((current) => trackMenu(current, 'account', event)), [])
  const handleNetworkToggle = useCallback((event) => setOpenMenu((current) => trackMenu(current, 'network', event)), [])
  const statusEditorRef = useRef(null)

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
    { name: 'Activity', path: '/notifications', icon: BellIcon },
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
    { id: 'settings', name: 'Settings', icon: GearSixIcon },
  ]

  const handleMenuAction = (id) => {
    popoverRef.current?.close()

    if (id === 'post') return setIsComponentOpen(true)
    if (id === 'status') return statusEditorRef.current?.open()

    closeChatOnNavigate()
    router.push(id === 'profile' ? profilePath(address, profile?.username) : '/settings')
  }

  const handleNetworkPick = (target) => {
    networkRef.current?.close()
    if (target.id !== chainId) switchTo(target)
  }

  const handleAppClick = () => {
    networkRef.current?.close()
    closeChatOnNavigate()
  }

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
        tabIndex={isFolded ? -1 : undefined}
        onClick={(event) => {
          closeChatOnNavigate()
          if (item.path === '/') handleHomeLinkClick(event)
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
      <Avatar className={styles['footer__avatar']} src={profile?.profileImage ?? ''} size={40} />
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

  const networkBubble = (
    <button
      type="button"
      className={clsx(styles['footer__network'], isNetworkOpen && styles['footer__network--expanded'])}
      aria-label={isNetworkOpen ? 'Close network and apps menu' : `Network: ${chain?.name}. Switch network or open apps`}
      aria-expanded={isNetworkOpen}
    >
      <span className={styles['footer__chain']}>{chainMark(chain)}</span>
      {isNetworkOpen && (
        <>
          <span className={styles['footer__identity']}>
            <span className={styles['footer__name']}>{chain?.name}</span>
            <span className={styles['footer__subtitle']}>Switch network</span>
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

        {chain && (
          // Anchored by its end: that edge sits against the profile bubble and holds still while the tabs fold
          <NativePopover
            ref={networkRef}
            trigger={networkBubble}
            placement="top-end"
            className={clsx(styles['footer__menu'], styles['footer__menu--apps'])}
            onToggle={handleNetworkToggle}
          >
            <p className={styles['footer__menu-heading']}>Network</p>
            <div className={styles['footer__chains']} role="group" aria-label="Network">
              {chains.map((item) => {
                const isCurrent = item.id === chainId
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.name}
                    aria-label={item.name}
                    aria-pressed={isCurrent}
                    className={clsx(styles['footer__chain-option'], isCurrent && styles['footer__chain-option--current'])}
                    onClick={() => handleNetworkPick(item)}
                  >
                    <span className={styles['footer__chain']}>{chainMark(item)}</span>
                    {isCurrent && (
                      <span className={styles['footer__chain-check']} aria-hidden="true">
                        <CheckIcon size={10} weight="bold" />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            <p className={styles['footer__menu-heading']}>Apps</p>
            <ul className={styles['footer__apps']}>
              {APPS.map((app) => {
                const Icon = app.icon
                return (
                  <li key={app.id}>
                    <Link href={app.path} className={styles['footer__app']} onClick={handleAppClick}>
                      <span className={styles['footer__app-icon']}>
                        <Icon size={22} weight="fill" aria-hidden="true" />
                      </span>
                      <span className={styles['footer__app-name']}>{app.name}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </NativePopover>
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
    </>
  )
}
