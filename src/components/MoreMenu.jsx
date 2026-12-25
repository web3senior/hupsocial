'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useDisconnect } from 'wagmi'
import clsx from 'clsx'
import { ArrowLeftIcon, ArrowsLeftRightIcon, ArticleIcon, BookIcon, BridgeIcon, CalendarDotsIcon, CaretRightIcon, ChatCenteredDotsIcon, DownloadSimpleIcon, FadersHorizontalIcon, GasPumpIcon, HardDrivesIcon, HeadCircuitIcon, HeartIcon, MoonIcon, QuestionIcon, RobotIcon, ScrollIcon, SealCheckIcon, ShieldCheckIcon, StackIcon, SunHorizonIcon, SunIcon } from '@phosphor-icons/react'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import useThemeChoice from '@/hooks/useThemeChoice'
import { useUiLanguage } from '@/hooks/useUiLanguage'
import { CLOCK_THEME } from '@/lib/dayNightTheme'
import { MORE_NAV_ITEMS_SCHEMA } from '@/stores/useSidebarStore'
import { useSolanaWalletStore } from '@/stores/useSolanaWalletStore'
import NativePopover from './ui/NativePopover'
import SwitchAccountDialog from './SwitchAccountDialog'
import { GitHub } from './Icons'
import styles from './MoreMenu.module.scss'

// System follows the device's own setting; Auto follows the clock, light by day and dark by night
const THEME_OPTIONS = [
  { id: 'system', label: 'System', icon: FadersHorizontalIcon },
  { id: 'light', label: 'Light', icon: SunIcon },
  { id: 'dark', label: 'Dark', icon: MoonIcon },
  { id: CLOCK_THEME, label: 'Auto', icon: SunHorizonIcon },
]

// Sub-pages reachable from the root menu. Link lists render as rows; Appearance is custom.
// Names here are the English fallback; rows render `labelKey` (or `more.<id>`) through the
// reader's interface language, and a row with no translation at all (a brand) keeps its name.
// Schema rows (stores/useSidebarStore) lead each sub-page their `group` names.
const schemaRows = (group) =>
  MORE_NAV_ITEMS_SCHEMA.filter((item) => item.group === group).map((item) => ({ ...item, labelKey: `nav.${item.id}` }))

const SUBMENUS = {
  explore: {
    title: 'more.explore',
    items: [
      ...schemaRows('explore'),
      { id: 'networks', name: 'Networks', path: '/networks', icon: StackIcon },
      { id: 'bridge', name: 'LUKSO Bridge', path: '/bridge', icon: BridgeIcon },
    ],
  },
  money: {
    title: 'more.money',
    items: [...schemaRows('money'), { id: 'swap', name: 'Swap', path: '/swap', icon: ArrowsLeftRightIcon }, { id: 'gas', name: 'Gas tank', path: '/gas', icon: GasPumpIcon }],
  },
  activity: {
    title: 'more.activity',
    items: [
      ...schemaRows('activity'),
      { id: 'liked', name: 'Liked', path: '/liked', icon: HeartIcon },
      { id: 'scheduled', name: 'Scheduled posts', path: '/scheduled', icon: CalendarDotsIcon },
      { id: 'write', name: 'Write an article', path: '/compose/article', icon: ArticleIcon },
      { id: 'premium', name: 'Premium', path: '/premium', icon: SealCheckIcon },
    ],
  },
  appearance: { title: 'more.appearance' },
  resources: {
    title: 'more.resources',
    items: [
      { id: 'help', name: 'Help', path: '/help', icon: QuestionIcon },
      { id: 'feedback', name: 'Send feedback', path: '/help', icon: ChatCenteredDotsIcon },
      { id: 'docs', name: 'Documentation', path: '/docs', icon: BookIcon },
      { id: 'agents', name: 'AI agents', path: '/agents', icon: HeadCircuitIcon },
      { id: 'llms', name: 'llms.txt', href: '/llms.txt', icon: RobotIcon },
      { id: 'github', name: 'GitHub', href: 'https://github.com/web3senior/hupsocial', icon: GitHub },
      { id: 'status', name: 'System status', path: '/status', icon: HardDrivesIcon },
      { id: 'install', name: `Install ${process.env.NEXT_PUBLIC_NAME}`, labelVars: { name: process.env.NEXT_PUBLIC_NAME }, path: '/install', icon: DownloadSimpleIcon },
      { id: 'terms', name: 'Terms of use', path: '/terms', icon: ScrollIcon },
      { id: 'privacy', name: 'Privacy Policy', path: '/privacy-policy', icon: ShieldCheckIcon },
    ],
  },
}

/** Every in-app page the menu lists, for the search popup to jump to. */
export const MENU_PAGES = Object.values(SUBMENUS)
  .flatMap(({ items = [] }) => items)
  .filter(({ path }) => path)

const isActivePath = (pathname, path) => Boolean(path) && (pathname === path || pathname?.startsWith(`${path}/`))

/**
 * Sidebar "More" popover: a short grouped root menu whose `>` rows drill into a
 * sub-page with a back button. One NativePopover; `view` swaps the rendered level
 * (same pattern as AddTabMenu) instead of nesting popovers.
 */
export default function MoreMenu({ trigger, placement }) {
  const pathname = usePathname()
  const { choice: theme, choose: chooseTheme } = useThemeChoice()
  const { isConnected, kind } = useActiveWallet()
  const { disconnect: disconnectEvm } = useDisconnect()
  const disconnectSolana = useSolanaWalletStore((state) => state.disconnect)
  const popoverRef = useRef(null)
  const panelRef = useRef(null)
  const lastSubmenu = useRef(null)
  const switchDialogRef = useRef(null)
  const [view, setView] = useState('root')
  const { language, t } = useUiLanguage()

  // A level change resizes the panel, so re-anchor it, and keep keyboard focus inside:
  // the back button on a sub-page, the row that opened it on the way back
  useLayoutEffect(() => {
    popoverRef.current?.reposition()
    const panel = panelRef.current
    if (!panel || !panel.closest(':popover-open')) return
    const target = view === 'root'
      ? panel.querySelector(`[data-submenu="${lastSubmenu.current}"]`)
      : panel.querySelector('[data-back]')
    target?.focus()
  }, [view])

  const openSubmenu = (id) => {
    lastSubmenu.current = id
    setView(id)
  }

  const handleDisconnect = async (close) => {
    close()
    if (kind === 'solana') await disconnectSolana()
    else disconnectEvm()
  }

  const submenu = SUBMENUS[view]

  return (
    <>
      <NativePopover
        ref={popoverRef}
        trigger={trigger}
        placement={placement}
        type="auto"
        openOnPress
        // Reset to the root as it opens, not as it closes: resetting on close swapped the sub-page
        // back to the root mid fade-out, so the menu blinked before vanishing. flushSync commits
        // the root before the browser paints the newly opened popover.
        onBeforeToggle={(event) => {
          if (event.newState === 'open') {
            lastSubmenu.current = null
            flushSync(() => setView('root'))
          }
        }}
      >
        {({ close }) => (
          <div ref={panelRef} className={styles['more-menu']} lang={language}>
            {view === 'root' && (
              <>
                <div className={styles['more-menu__group']}>
                  <Link href="/settings" onClick={close} className={styles['more-menu__row']}>{t('more.settings')}</Link>
                  <Link
                    href="/patrons"
                    onClick={close}
                    className={clsx(styles['more-menu__row'], isActivePath(pathname, '/patrons') && styles['more-menu__row--active'])}
                    aria-current={isActivePath(pathname, '/patrons') ? 'page' : undefined}
                  >
                    Hup Patrons
                  </Link>
                  <SubmenuRow id="explore" label={t('more.explore')} onOpen={openSubmenu} />
                  <SubmenuRow id="money" label={t('more.money')} onOpen={openSubmenu} />
                  <SubmenuRow id="activity" label={t('more.activity')} onOpen={openSubmenu} />
                  <SubmenuRow id="appearance" label={t('more.appearance')} onOpen={openSubmenu} />
                </div>

                <div className={styles['more-menu__group']}>
                  <SubmenuRow id="resources" label={t('more.resources')} onOpen={openSubmenu} />
                  <Link href="/help" onClick={close} className={styles['more-menu__row']}>{t('more.report')}</Link>
                </div>

                {isConnected && (
                  <div className={styles['more-menu__group']}>
                    {/* Switching juggles wagmi's EVM connections; on a Solana network identity is the Solana wallet */}
                    {kind === 'evm' && (
                      <button
                        type="button"
                        className={styles['more-menu__row']}
                        onClick={() => {
                          close()
                          switchDialogRef.current?.open()
                        }}
                      >
                        {t('more.switchAccount')}
                      </button>
                    )}
                    <button
                      type="button"
                      className={clsx(styles['more-menu__row'], styles['more-menu__row--danger'])}
                      onClick={() => handleDisconnect(close)}
                    >
                      {t('more.disconnect')}
                    </button>
                  </div>
                )}
              </>
            )}

            {submenu && (
              <>
                <header className={styles['more-menu__header']}>
                  <button type="button" data-back className={styles['more-menu__back']} onClick={() => setView('root')} aria-label={t('more.back')}>
                    <ArrowLeftIcon size={20} />
                  </button>
                  <p className={styles['more-menu__title']}>{t(submenu.title)}</p>
                </header>

                {view === 'appearance' ? (
                  <div className={styles['more-menu__themes']} role="group" aria-label={t('more.theme')}>
                    {THEME_OPTIONS.map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={theme === id}
                        className={clsx(styles['more-menu__theme'], theme === id && styles['more-menu__theme--active'])}
                        onClick={() => chooseTheme(id)}
                      >
                        <Icon size={18} />
                        <span>{t(`theme.${id}`, null, label)}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <ul className={styles['more-menu__list']}>
                    {submenu.items.map(({ id, name, labelKey, labelVars, path, href, icon: Icon }) => {
                      const isActive = isActivePath(pathname, path)
                      const content = (
                        <>
                          <Icon size={18} weight={isActive ? 'fill' : 'regular'} />
                          <span>{t(labelKey ?? `more.${id}`, labelVars, name)}</span>
                        </>
                      )
                      return (
                        <li key={id}>
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer" onClick={close} className={styles['more-menu__row']}>
                              {content}
                            </a>
                          ) : (
                            <Link
                              href={path}
                              onClick={close}
                              className={clsx(styles['more-menu__row'], isActive && styles['more-menu__row--active'])}
                              aria-current={isActive ? 'page' : undefined}
                            >
                              {content}
                            </Link>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </NativePopover>

      {/* Outside the popover: closing the menu must not unmount the dialog it just opened */}
      {isConnected && kind === 'evm' && <SwitchAccountDialog ref={switchDialogRef} />}
    </>
  )
}

function SubmenuRow({ id, label, onOpen }) {
  return (
    <button type="button" data-submenu={id} className={styles['more-menu__row']} onClick={() => onOpen(id)}>
      <span className={styles['more-menu__label']}>{label}</span>
      <CaretRightIcon size={16} className={styles['more-menu__caret']} />
    </button>
  )
}
