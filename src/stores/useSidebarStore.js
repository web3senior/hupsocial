'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import {
  ArticleIcon,
  BellIcon,
  BroadcastIcon,
  BookmarkSimpleIcon,
  CalendarBlankIcon,
  ChartBarIcon,
  ChartLineUpIcon,
  ChartPieSliceIcon,
  CubeIcon,
  CoinVerticalIcon,
  VaultIcon,
  CurrencyCircleDollarIcon,
  CurrencyDollarIcon,
  GameControllerIcon,
  IslandIcon,
  HandshakeIcon,
  HouseIcon,
  ImageIcon,
  ListChecksIcon,
  SealCheckIcon,
  MagnifyingGlassIcon,
  MedalIcon,
  MusicNotesIcon,
  PlusIcon,
  PlayCircleIcon,
  PulseIcon,
  RadioIcon,
  RobotIcon,
  RocketLaunchIcon,
  SquaresFourIcon,
  ToolboxIcon,
  TrophyIcon,
  UsersIcon,
} from '@phosphor-icons/react'
import { HupiIcon } from '@/components/hupi/HupiFace'
import { ASSISTANT_NAME, ASSISTANT_PATH } from '@/config/hupi'
import { SECTIONS, sectionLanding, sectionPaths } from '@/config/sections'

// Static navigation schema with icons.
// Keeps components out of localStorage to prevent serialization crashes.
//
// Grouped by what the user came to do, not by which contract backs the page: a row
// with `activePaths` is a section (config/sections.js) whose member routes are
// reached through the tab strip on its pages, and it stays highlighted on all of them.
// Rows that do nothing without a wallet behind them, so a signed-out visitor never sees them.
// Tighten this to hide more of the surface from a stranger; every other row stays browsable.
const WALLET_ONLY_NAV = new Set(['new-post', 'notifications', 'activity', 'insights'])

// Filtering a group empty leaves its divider drawing a line under nothing, so drop any divider
// that ends up leading, trailing, or doubled.
const withoutStrandedDividers = (items) =>
  items.filter((item, index, list) => {
    if (item.type !== 'divider') return true
    const previous = list[index - 1]
    const next = list.slice(index + 1).find((entry) => entry.type !== 'divider')
    return Boolean(previous) && previous.type !== 'divider' && Boolean(next)
  })

// Rows kept out of the aside for everyone. Their pages stay live and linkable; delete an id here
// to bring its row back.
const HIDDEN_NAV = new Set(['token'])

export const NAV_ITEMS_SCHEMA = [
  { id: 'search', name: 'Search', path: '/search', icon: MagnifyingGlassIcon },
  { id: 'foryou', name: 'Home', path: '/', icon: HouseIcon},
  { id: 'shorts', name: 'Shorts', path: '/shorts', icon: PlayCircleIcon },
  { id: 'new-post', name: 'New Post', component: 'new-post', icon: PlusIcon },
  { id: 'notifications', name: 'Notifications', path: '/notifications', icon: BellIcon, hasBadge: true },
  { id: 'divider-primary', type: 'divider' },
  // `badge` keys into NAV_BADGES in Aside.jsx; drop it once the feature has settled in.
  { id: 'communities', name: 'Communities', path: '/communities', icon: UsersIcon },
  { id: 'leaderboard', name: 'Leaderboard', path: '/leaderboard', icon: TrophyIcon },
  { id: 'bazaar', name: 'Marketplace', path: sectionLanding(SECTIONS.bazaar), icon: ImageIcon, activePaths: sectionPaths(SECTIONS.bazaar) },
  { id: 'token', name: '$HUP', path: '/token', icon: CoinVerticalIcon },
  { id: 'launchpad', name: 'Launchpad', path: '/launchpad', icon: RocketLaunchIcon },
  { id: 'predict', name: 'Predict', path: '/predict', icon: ChartLineUpIcon },
  { id: 'stocks', name: 'Stocks', path: sectionLanding(SECTIONS.stocks), icon: ChartPieSliceIcon, activePaths: sectionPaths(SECTIONS.stocks) },
  { id: 'apps', name: 'Apps', path: '/apps', icon: SquaresFourIcon },
  // AI artists and their songs, played in the bar at the bottom (components/music)
  { id: 'music', name: 'Music', path: sectionLanding(SECTIONS.music), icon: MusicNotesIcon, activePaths: sectionPaths(SECTIONS.music) },
  // Hup Clash and the mini games, each with its own leaderboard (config/games.js)
  { id: 'games', name: 'Games', path: '/games', icon: GameControllerIcon },
  // Hup Island: one walkable summer map ringed by mini islands people own and decorate
  { id: 'islands', name: 'Island', path: '/islands', icon: IslandIcon },
  // The owner's own hosted agents; sending an outside agent is documented on /docs#agents
  { id: 'agents', name: 'Agents', path: '/agents', icon: RobotIcon },
  { id: 'divider-secondary', type: 'divider' },
  // Reads with Insights as a pair: what the network did, then what you did.
  { id: 'activity', name: 'Activity', path: '/activity', icon: PulseIcon },
  { id: 'insights', name: 'Insights', path: '/insights', icon: ChartBarIcon },
  { id: 'premium', name: 'Premium', labelKey: 'more.premium', path: '/premium', icon: SealCheckIcon },
].filter((item) => !HIDDEN_NAV.has(item.id))

// Rows behind the aside's More button. `group` names the MoreMenu sub-page each one is listed on
// (SUBMENUS in components/MoreMenu.jsx); the button stays lit on any of these routes.
export const MORE_NAV_ITEMS_SCHEMA = [
  // Live stations on a 88.0–108.0 dial; owners buy a frequency by the year (config/radio.js)
  { id: 'radio', name: 'Radio', path: '/radio', icon: RadioIcon, group: 'explore' },
  { id: 'hupi', name: ASSISTANT_NAME, path: ASSISTANT_PATH, icon: HupiIcon, group: 'explore' },
  { id: 'live', name: 'Live', path: '/live', icon: BroadcastIcon, group: 'explore' },
  { id: 'articles', name: 'Articles', path: '/articles', icon: ArticleIcon, group: 'explore' },
  { id: 'polls', name: 'Polls', path: '/polls', icon: ListChecksIcon, group: 'explore' },
  { id: 'events', name: 'Events', path: '/events', icon: CalendarBlankIcon, group: 'explore' },
  { id: 'achievements', name: 'Achievements', path: '/achievements', icon: MedalIcon, group: 'explore' },
  { id: 'tasks', name: 'Tasks', path: '/tasks', icon: ToolboxIcon, group: 'explore' },
  // Your own sales and the vault that holds your funds
  { id: 'revenue', name: 'Money', path: '/revenue', icon: CurrencyDollarIcon, group: 'money' },
  { id: 'personal-vault', name: 'Vault', path: '/vault', icon: VaultIcon, group: 'money' },
  { id: 'token', name: '$HUP', path: '/token', icon: CoinVerticalIcon, group: 'money' },
  // Tickets, passes, products, items, certificates and points as tokens (config/tokenize.js)
  { id: 'tokenize', name: 'Tokenize', path: '/tokenize', icon: CubeIcon, group: 'money' },
  { id: 'fund', name: 'Fundraise', path: '/fund', icon: CurrencyCircleDollarIcon, group: 'money' },
  { id: 'p2p', name: 'P2P', path: '/p2p', icon: HandshakeIcon, group: 'money' },
  { id: 'saved', name: 'Saved', path: '/saved', icon: BookmarkSimpleIcon, group: 'activity' },
]

// Baskets migrated from the pre-wallet era live under this key until the
// next wallet that connects claims them via claimLegacyBatch
const LEGACY_BATCH_KEY = '__legacy'

// Normalize a wallet address into a stable storage bucket key
export const walletBatchKey = (address) => (typeof address === 'string' && address !== '' ? address.toLowerCase() : '__guest')

// Resolve the per-network queue map that belongs to one wallet
export const getWalletBatchMap = (likedPostIds, address) => {
  const buckets = likedPostIds ?? {}
  if (Array.isArray(buckets)) return {}

  const bucket = buckets[walletBatchKey(address)]
  return bucket && !Array.isArray(bucket) ? bucket : {}
}

// Aggregate the total queued items across every network in one wallet bucket
export const countBatchItems = (networkMap) => {
  return Object.values(networkMap ?? {}).reduce((acc, currentArray) => {
    return acc + (Array.isArray(currentArray) ? currentArray.length : 0)
  }, 0)
}

// Optimistic like overrides outlive the cidex indexing lag; entries older than
// this are ignored so the server state becomes authoritative again
export const LIKE_OVERRIDE_TTL_MS = 5 * 60 * 1000

// Resolve a still-fresh optimistic override for one post, or null
export const getLikeOverride = (likeOverrides, address, networkId, postId) => {
  const entry = likeOverrides?.[walletBatchKey(address)]?.[networkId]?.[postId]
  if (!entry) return null
  return Date.now() - entry.at < LIKE_OVERRIDE_TTL_MS ? entry : null
}

export const useSidebarStore = create(
  persist(
    (set) => ({
      // State configurations
      isMenuOpen: true,
      isMobileMenuOpen: false,
      isComponentOpen: false,

      // Dictionary mapping wallet address keys to network-id keyed post id arrays
      likedPostIds: {},

      // Optimistic like state written the moment a like/unlike tx lands,
      // consumed by Like cards until the indexer confirms (wallet → network → post)
      likeOverrides: {},

      markLikeOverride: (wallet, networkId, postIds, liked) =>
        set((state) => {
          const walletKey = walletBatchKey(wallet)
          const now = Date.now()
          const walletMap = state.likeOverrides?.[walletKey] ?? {}
          const networkMap = {}

          // Re-copy only entries still inside the TTL so the persisted map stays small
          for (const [id, entry] of Object.entries(walletMap[networkId] ?? {})) {
            if (entry && now - entry.at < LIKE_OVERRIDE_TTL_MS) networkMap[id] = entry
          }

          for (const id of Array.isArray(postIds) ? postIds : [postIds]) {
            networkMap[id] = { liked, at: now }
          }

          return {
            likeOverrides: {
              ...state.likeOverrides,
              [walletKey]: { ...walletMap, [networkId]: networkMap },
            },
          }
        }),

      // Actions for Batch Like queue management split by wallet then network id
      addToBatch: (wallet, networkId, postId) =>
        set((state) => {
          const walletKey = walletBatchKey(wallet)
          const walletQueues = getWalletBatchMap(state.likedPostIds, wallet)
          const currentNetworkQueue = walletQueues[networkId] ?? []

          // Prevent duplicate queuing inside the specific network sub-array
          if (currentNetworkQueue.includes(postId)) return state

          return {
            likedPostIds: {
              ...state.likedPostIds,
              [walletKey]: {
                ...walletQueues,
                [networkId]: [...currentNetworkQueue, postId],
              },
            },
          }
        }),

      removeFromBatch: (wallet, networkId, postId) =>
        set((state) => {
          const walletKey = walletBatchKey(wallet)
          const walletQueues = getWalletBatchMap(state.likedPostIds, wallet)
          const currentNetworkQueue = walletQueues[networkId] ?? []

          return {
            likedPostIds: {
              ...state.likedPostIds,
              [walletKey]: {
                ...walletQueues,
                [networkId]: currentNetworkQueue.filter((id) => id !== postId),
              },
            },
          }
        }),

      // Clear one chain queue for the wallet, or the wallet's whole basket if no network given
      clearBatch: (wallet, networkId) =>
        set((state) => {
          const walletKey = walletBatchKey(wallet)

          if (networkId !== undefined) {
            return {
              likedPostIds: {
                ...state.likedPostIds,
                [walletKey]: {
                  ...getWalletBatchMap(state.likedPostIds, wallet),
                  [networkId]: [],
                },
              },
            }
          }

          return {
            likedPostIds: {
              ...state.likedPostIds,
              [walletKey]: {},
            },
          }
        }),

      // Hand the pre-wallet legacy basket to the first wallet that connects
      claimLegacyBatch: (wallet) =>
        set((state) => {
          const legacyQueues = state.likedPostIds?.[LEGACY_BATCH_KEY]
          if (!wallet || !legacyQueues || Array.isArray(legacyQueues)) return state

          const walletKey = walletBatchKey(wallet)
          const mergedQueues = { ...getWalletBatchMap(state.likedPostIds, wallet) }

          for (const [networkId, legacyIds] of Object.entries(legacyQueues)) {
            if (!Array.isArray(legacyIds)) continue
            const existingIds = mergedQueues[networkId] ?? []
            mergedQueues[networkId] = [...existingIds, ...legacyIds.filter((id) => !existingIds.includes(id))]
          }

          const { [LEGACY_BATCH_KEY]: _claimed, ...remainingBuckets } = state.likedPostIds

          return {
            likedPostIds: {
              ...remainingBuckets,
              [walletKey]: mergedQueues,
            },
          }
        }),

      // UI Actions
      // A setter, never a toggle: the composer's close paths can fire twice for one dismissal
      setIsComponentOpen: (isOpen) => set({ isComponentOpen: Boolean(isOpen) }),
      openComponent: () => set({ isComponentOpen: true }),

      openMenu: () => set({ isMenuOpen: true }),
      closeMenu: () => set({ isMenuOpen: false }),
      toggleMenu: () => set((state) => ({ isMenuOpen: !state.isMenuOpen })),

      openMobileMenu: () => set({ isMobileMenuOpen: true }),
      closeMobileMenu: () => set({ isMobileMenuOpen: false }),
      toggleMobileMenu: () => set((state) => ({ isMobileMenuOpen: !state.isMobileMenuOpen })),

      // The basket lives in the floating heart (components/BatchLikeTrigger) rather than a
      // nav row, so the schema needs no per-item badge wiring
      // Takes the viewer's address: the argument was already being passed and silently dropped,
      // so every stranger got all twenty rows including the ones that only answer with a wallet.
      getNavItems: (address) => (address ? NAV_ITEMS_SCHEMA : withoutStrandedDividers(NAV_ITEMS_SCHEMA.filter((item) => !WALLET_ONLY_NAV.has(item.id)))),
    }),
    {
      name: 'hup-sidebar-state',
      storage: createJSONStorage(() => localStorage),
      version: 3,
      migrate: (persistedState, version) => {
        const migrated = { ...persistedState }

        // v1: one-time reset so browsers holding the old collapsed default open expanded
        if (version < 1) {
          migrated.isMenuOpen = true
        }

        // v2: baskets became wallet-keyed; park the old network-keyed map under the
        // legacy bucket so the next connecting wallet can claim it
        if (version < 2) {
          const legacyMap = migrated.likedPostIds
          const hasLegacyEntries =
            legacyMap && typeof legacyMap === 'object' && !Array.isArray(legacyMap) && Object.keys(legacyMap).length > 0

          migrated.likedPostIds = hasLegacyEntries ? { [LEGACY_BATCH_KEY]: legacyMap } : {}
        }

        // v3: the composer's open state stopped persisting — a stored true reopened it on every visit
        if (version < 3) {
          delete migrated.isComponentOpen
        }

        return migrated
      },
      // Only persist specific variables to localStorage to keep things fast
      partialize: (state) => ({
        isMenuOpen: state.isMenuOpen,
        likedPostIds: state.likedPostIds,
        likeOverrides: state.likeOverrides,
      }),
    }
  )
)
