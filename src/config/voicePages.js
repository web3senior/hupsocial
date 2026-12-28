/**
 * @file config/voicePages.js
 * @description The pages the voice assistant can open. Shared by the command parser in the browser
 * and the model's action tool on the server, so neither can send a member to a page that isn't here.
 * `names` are lower-case spoken names; the sidebar's own labels in the reader's language are added
 * by the component, through `id`.
 */
import { ASSISTANT_NAME, ASSISTANT_PATH, ASSISTANT_SPOKEN_NAMES } from './hupi.js'

export const VOICE_PAGES = [
  { id: 'foryou', label: 'Home', path: '/', names: ['home', 'feed', 'home feed', 'timeline'] },
  { id: 'shorts', label: 'Shorts', path: '/shorts', names: ['shorts', 'short videos'] },
  { id: 'search', label: 'Search', path: '/search', names: ['search'] },
  { id: 'notifications', label: 'Notifications', path: '/notifications', names: ['notifications', 'alerts'] },
  { id: 'communities', label: 'Communities', path: '/communities', names: ['communities', 'community'] },
  { id: 'leaderboard', label: 'Leaderboard', path: '/leaderboard', names: ['leaderboard', 'leader board', 'rankings'] },
  { id: 'bazaar', label: 'Marketplace', path: '/bazaar', names: ['marketplace', 'market place', 'bazaar', 'nft market', 'nfts'] },
  { id: 'launchpad', label: 'Launchpad', path: '/launchpad', names: ['launchpad', 'launch pad'] },
  { id: 'predict', label: 'Predict', path: '/predict', names: ['predict', 'predictions', 'prediction markets', 'bets'] },
  { id: 'stocks', label: 'Stocks', path: '/stocks', names: ['stocks', 'stock market'] },
  { id: 'apps', label: 'Apps', path: '/apps', names: ['apps', 'mini apps'] },
  { id: 'music', label: 'Music', path: '/music', names: ['music', 'songs', 'music page'] },
  { id: 'games', label: 'Games', path: '/games', names: ['games', 'mini games'] },
  { id: 'islands', label: 'Island', path: '/islands', names: ['island', 'islands', 'hup island'] },
  { id: 'agents', label: 'Agents', path: '/agents', names: ['agents', 'ai agents'] },
  { id: 'activity', label: 'Activity', path: '/activity', names: ['activity'] },
  { id: 'insights', label: 'Insights', path: '/insights', names: ['insights', 'analytics'] },
  { id: 'premium', label: 'Premium', path: '/premium', names: ['premium'] },
  { id: 'radio', label: 'Radio', path: '/radio', names: ['radio', 'radio page'] },
  { id: 'hupi', label: ASSISTANT_NAME, path: ASSISTANT_PATH, names: [...ASSISTANT_SPOKEN_NAMES, 'assistant', 'ai'] },
  { id: 'live', label: 'Live', path: '/live', names: ['live', 'live streams'] },
  { id: 'articles', label: 'Articles', path: '/articles', names: ['articles'] },
  { id: 'polls', label: 'Polls', path: '/polls', names: ['polls'] },
  { id: 'events', label: 'Events', path: '/events', names: ['events'] },
  { id: 'achievements', label: 'Achievements', path: '/achievements', names: ['achievements', 'badges'] },
  { id: 'tasks', label: 'Tasks', path: '/tasks', names: ['tasks', 'bounties'] },
  { id: 'revenue', label: 'Money', path: '/revenue', names: ['money', 'revenue', 'earnings'] },
  { id: 'personal-vault', label: 'Vault', path: '/vault', names: ['vault'] },
  { id: 'tokenize', label: 'Tokenize', path: '/tokenize', names: ['tokenize'] },
  { id: 'fund', label: 'Fundraise', path: '/fund', names: ['fundraise', 'fundraisers', 'funds'] },
  { id: 'p2p', label: 'P2P', path: '/p2p', names: ['p2p', 'peer to peer'] },
  { id: 'saved', label: 'Saved', path: '/saved', names: ['saved', 'saved posts', 'bookmarks'] },
  { id: 'liked', label: 'Liked', path: '/liked', names: ['liked', 'liked posts', 'likes'] },
  { id: 'scheduled', label: 'Scheduled posts', path: '/scheduled', names: ['scheduled', 'scheduled posts'] },
  { id: 'gas', label: 'Gas tank', path: '/gas', names: ['gas', 'gas tank'] },
  { id: 'bridge', label: 'Bridge', path: '/bridge', names: ['bridge'] },
  { id: 'swap', label: 'Swap', path: '/swap', names: ['swap', 'swap tokens', 'token swap'] },
  { id: 'patrons', label: 'Patrons', path: '/patrons', names: ['patrons'] },
  { id: 'settings', label: 'Settings', path: '/settings', names: ['settings', 'preferences'] },
  { id: 'help', label: 'Help', path: '/help', names: ['help'] },
  { id: 'docs', label: 'Documentation', path: '/docs', names: ['docs', 'documentation'] },
  // No fixed path: the component resolves it to the connected wallet's own page
  { id: 'profile', label: 'Profile', path: null, names: ['profile', 'account'] },
]

/** @returns {object|null} The page with this id, or null. */
export const voicePage = (id) => VOICE_PAGES.find((page) => page.id === id) ?? null
