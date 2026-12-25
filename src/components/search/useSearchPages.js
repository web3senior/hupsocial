'use client'

import { useMemo } from 'react'
import { GearSixIcon, HandHeartIcon, UserIcon } from '@phosphor-icons/react'
import { MENU_PAGES } from '@/components/MoreMenu'
import { VOICE_PAGES } from '@/config/voicePages'
import { useUiLanguage } from '@/hooks/useUiLanguage'
import { profilePath } from '@/lib/username'
import { useSidebarStore } from '@/stores/useSidebarStore'

// The other words people use for a page ("nfts", "alerts"), kept in one list with the voice assistant
const OTHER_NAMES = new Map(VOICE_PAGES.map(({ id, names }) => [id, names]))

/**
 * Every page the search popup can jump to, in sidebar order and then the More menu's, named in the
 * reader's interface language. The English name still finds a page in any language.
 * @param {string|null} address The connected wallet; without one, wallet-only pages stay out.
 * @returns {Array<{id: string, label: string, names: string[], path: string, icon: Function}>}
 */
export default function useSearchPages(address) {
  const { t } = useUiLanguage()
  const getNavItems = useSidebarStore((state) => state.getNavItems)

  return useMemo(() => {
    const rows = [
      ...getNavItems(address)
        .filter(({ id, path }) => path && id !== 'search')
        .map((item) => ({ labelKey: `nav.${item.id}`, ...item })),
      ...MENU_PAGES.map((item) => ({ labelKey: `more.${item.id}`, ...item })),
      { id: 'settings', labelKey: 'more.settings', name: 'Settings', path: '/settings', icon: GearSixIcon },
      { id: 'patrons', labelKey: 'more.patrons', name: 'Hup Patrons', path: '/patrons', icon: HandHeartIcon },
      ...(address ? [{ id: 'profile', labelKey: 'nav.profile', name: 'Profile', path: profilePath(address), icon: UserIcon }] : []),
    ]

    // Premium and Agents sit in both the sidebar and the menu
    const byId = new Map()
    for (const { id, labelKey, labelVars, name, path, icon } of rows) {
      if (byId.has(id)) continue
      byId.set(id, { id, label: t(labelKey, labelVars, name), names: [name, ...(OTHER_NAMES.get(id) ?? [])], path, icon })
    }
    return [...byId.values()]
  }, [address, getNavItems, t])
}
