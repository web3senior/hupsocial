'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ConnectWallet } from '@/components/ConnectWallet'
import HeaderSearch from '@/components/HeaderSearch'
import BackLink from '@/components/ui/BackLink'
import { useScrollDim } from '@/hooks/useScrollDim'
import { useScrollChrome } from '@/hooks/useScrollChrome'
import logo from '@/../public/logo.svg'
import { usePageTitleStore } from '@/stores/usePageTitleStore'
import { useSidebarStore } from '@/stores/useSidebarStore'
import { isPostRoute } from '@/lib/postRoute'
import { Menu } from './Icons'
import clsx from 'clsx'
import styles from './Header.module.scss'

const DESKTOP_QUERY = '(min-width: 768px)'
const COIN_ROUTE = /^\/launchpad\/0x[a-fA-F0-9]{40}\/?$/

// The page's bordered shell: the first wide container in <main> that draws a side border
// An explicit shell avoids selecting a nested card whose border changes when marked.
const findPageShell = (main) =>
  main.querySelector('[data-header-shell]') ||
  [...main.querySelectorAll('div[class*="__container"]')].find((element) => {
    if (getComputedStyle(element).borderLeftWidth === '0px') return false
    return element.getBoundingClientRect().width > 300
  }) || [...main.querySelectorAll('div[class*="__container"][data-width]')].find((element) => element.getBoundingClientRect().width > 300)

/**
 * Where the title bar sits: over the page's own shell, so the title centres on the card and the
 * back arrow starts at its edge. Pages never say how wide they are (PageTitle's containerWidth
 * goes unused), so the shell is measured.
 * Null on phones, where shells go borderless, and while no shell is on the page.
 *
 * `clear` is how far a wide shell runs under the header's right-hand controls, so the bar can
 * keep its own contents (a page action) out from under them.
 */
const useTitleCell = (isActive, pathname, controlsRef) => {
  const [cell, setCell] = useState(null)

  useEffect(() => {
    const main = document.querySelector('main')
    if (!isActive || !main) {
      setCell(null)
      return undefined
    }

    let markedShell = null

    const measure = () => {
      const shell = window.matchMedia(DESKTOP_QUERY).matches ? findPageShell(main) : null
      if (shell !== markedShell) {
        markedShell?.removeAttribute('data-page-shell')
        shell?.setAttribute('data-page-shell', '')
        markedShell = shell
      }
      if (!shell) {
        setCell(null)
        return
      }

      const rect = shell.getBoundingClientRect()
      const controls = controlsRef.current?.getBoundingClientRect()
      const clear = controls?.width ? Math.max(0, Math.round(rect.right - controls.left + 12)) : 0
      const next = { left: Math.round(rect.left), width: Math.round(rect.width), clear }
      setCell((prev) => (prev && prev.left === next.left && prev.width === next.width && prev.clear === next.clear ? prev : next))
    }

    measure()
    // <main> resizes as the page's content arrives, which is also when a late shell mounts
    const observer = new ResizeObserver(measure)
    observer.observe(main)
    // The controls follow the sidebar and widen when Connect joins them
    if (controlsRef.current) observer.observe(controlsRef.current)
    window.addEventListener('resize', measure)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      markedShell?.removeAttribute('data-page-shell')
    }
  }, [isActive, pathname, controlsRef])

  return cell
}

export default function Header() {
  const pathname = usePathname()
  const action = usePageTitleStore((state) => state.action)
  const title = usePageTitleStore((state) => state.title)
  const subtitle = usePageTitleStore((state) => state.subtitle)
  const back = usePageTitleStore((state) => state.back)
  const width = usePageTitleStore((state) => state.width)
  const isMobileMenuOpen = useSidebarStore((state) => state.isMobileMenuOpen)
  const openMobileMenu = useSidebarStore((state) => state.openMobileMenu)

  // The feed's own heading row is home's top bar, so there the header is just search and Connect floating
  // over it. A post page is the same: its title row (PostTitleRow) sits in the header's strip on a
  // desktop and needs the clicks. Matched by path so a post opened in place gets it too. Activity
  // and Insights title themselves the same way (ActivityHeader, InsightsHeader).
  const isPost = isPostRoute(pathname)
  const isBare = pathname === '/' || pathname === '/activity' || pathname === '/insights' || isPost
  const hasTitle = Boolean(title || back)
  const controlsRef = useRef(null)
  const cell = useTitleCell(hasTitle, pathname, controlsRef)
  // Leaves while browsing down, as the footer nav folds (phones only, see Header.module.scss)
  const isDimmed = useScrollDim()
  const chromeRef = useScrollChrome(isDimmed)

  const cellStyle = cell && {
    '--title-cell-left': `${cell.left}px`,
    '--title-cell-width': `${cell.width}px`,
    '--title-cell-clear': `${cell.clear}px`,
  }

  // Full-width layer so the container inside centres against the same box as the page's own
  // containers, clearing the aside the same way. With a measured shell it sits over that shell
  // instead.
  const titleBar = hasTitle && (
    <div className={clsx(styles.header__bar, cell && styles['header__bar--cell'], COIN_ROUTE.test(pathname ?? '') && styles['header__bar--borderless'])} style={cellStyle || undefined}>
      <div className={clsx('__container', styles.header__inner)} data-width={cell ? undefined : width || undefined}>
        {back && <BackLink href={back.href} label={back.label} className={styles.back} />}
        {title && (
          <div className={clsx(styles.header__heading, back && styles['header__heading--start'])}>
            <h1 className={styles.header__title}>
              <span>{title}</span>
            </h1>
            {subtitle && <p className={styles.header__subtitle}>{subtitle}</p>}
          </div>
        )}
        {action?.pathname === pathname && (
          <button
            type="button"
            className={styles.header__action}
            onClick={action.onClick}
            disabled={action.disabled}
            title={action.label}
            aria-label={action.label}
          >
            <action.icon size={20} />
          </button>
        )}
      </div>
    </div>
  )

  // Hup Island is a full-window game: no header over it (its own top row carries a menu button)
  if (pathname === '/islands') return null

  return (
    <header ref={chromeRef} className={clsx(styles.header, isBare && styles['header--bare'], isPost && styles['header--hidden-on-phone'])}>
      <button
        type="button"
        className={styles.menuButton}
        onClick={openMobileMenu}
        aria-label="Open menu"
        aria-expanded={isMobileMenuOpen}
        data-mobile-menu-trigger
      >
        <Menu />
      </button>

      {/* Phones without a page title get the brand mark in the middle; the sidebar has it on desktops */}
      {!hasTitle && (
        <Link href="/" className={styles.header__logo} aria-label="Home">
          {/* No `priority`: the mark is never the LCP element, and a high-priority preload on
              every route competed with the image that is (same as the aside's logo) */}
          <Image src={logo} alt={`${process.env.NEXT_PUBLIC_NAME || 'Hup'} logo`} width={28} height={28} />
        </Link>
      )}

      {/* Over a card the bar belongs to the page and scrolls away with it; only the controls stay
          pinned. Phones keep it in the fixed header, where it is the only title there is. */}
      {cell ? createPortal(titleBar, document.body) : titleBar}

      <div ref={controlsRef} data-header-controls className={clsx(styles.connectWallet, 'flex justify-content-end align-items-center gap-050')}>
        <HeaderSearch />
        <ConnectWallet />
      </div>
    </header>
  )
}
