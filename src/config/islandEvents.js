/**
 * @file config/islandEvents.js
 * @description Hup Island events: what an island owner can host on their island, who can come,
 * and the limits on both (lib/islandEvents.js enforces them, components/island/IslandEvents.jsx
 * shows them). Pure, shared by the browser and the server.
 */

/** The kinds of event a host picks from, each with its own emoji and a line for the picker. */
export const EVENT_KINDS = [
  { id: 'party', name: 'Party', emoji: '🎉', blurb: 'Music, dancing and good company.' },
  { id: 'watch', name: 'Watch party', emoji: '📺', blurb: 'Everyone watches the island’s TV together.' },
  { id: 'fishing', name: 'Fishing trip', emoji: '🎣', blurb: 'Cast lines side by side off the island.' },
  { id: 'meetup', name: 'Meetup', emoji: '👋', blurb: 'Hang out and meet people.' },
  { id: 'ama', name: 'AMA', emoji: '🎤', blurb: 'Ask the host anything.' },
]

export const findEventKind = (id) => EVENT_KINDS.find((kind) => kind.id === id) ?? null

/** Who can come: anyone, the wallets the host invites, or holders of a token. */
export const EVENT_ACCESS = [
  { id: 'open', name: 'Open', blurb: 'Anyone can come.' },
  { id: 'invite', name: 'Invite only', blurb: 'Only the people you invite.' },
  { id: 'token', name: 'Token holders', blurb: 'Anyone holding a token you choose (LSP7, LSP8, ERC20 or ERC721).' },
]

/** The networks a token-gated event can check holders on. */
export const GATE_CHAINS = [
  { id: 42, name: 'LUKSO' },
  { id: 8453, name: 'Base' },
  { id: 1, name: 'Ethereum' },
]

export const findGateChain = (id) => GATE_CHAINS.find((chain) => chain.id === Number(id)) ?? null

export const EVENT_TITLE_MAX = 60
export const EVENT_ABOUT_MAX = 280
export const EVENT_GATE_NAME_MAX = 40
export const EVENT_MAX_INVITES = 50
/** The shortest and longest an event runs, in minutes. */
export const EVENT_MIN_MINUTES = 15
export const EVENT_MAX_MINUTES = 12 * 60
/** How far ahead an event can be set, in days. */
export const EVENT_MAX_DAYS_AHEAD = 60
/** How many upcoming or live events one host can have at once. */
export const EVENT_MAX_PER_HOST = 5
/** "Starting soon" notifications go out this many minutes before the start. */
export const EVENT_REMIND_MINUTES = 15
