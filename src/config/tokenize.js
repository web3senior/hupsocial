/**
 * @file config/tokenize.js
 * @description Tokenize templates: the things a person can turn into a token without a company,
 * each mapped onto a Hup Drop — the token shape, the launch terms that are fixed forever, and the
 * details the creator fills in, which become the token's metadata attributes.
 *
 * Every template gives a thing or access, never a share of profits: anything that promises a
 * return from someone else's work is a security and is refused by lib/tokenize/guardrail.js.
 *
 * Launch terms (burnable, transferable, revocable) are only the defaults; the creator can change
 * them on the drop form before launch. Transferable = false and revocable = true need the V2 drop
 * contracts on the chosen network.
 *
 * A template's `form` says which parts of components/DropForm it uses. Every key defaults to on (the
 * full drop form), so a template lists only what it turns off, and a new template needs no change
 * to the form. Keys: branding (banner, icon, socials), family (token family picker), shape
 * (numbered vs editions), phases ('full' | 'single' | 'none'), royalty, burnable, terms
 * (transferable and revocable), featured, referral, artwork (per-token artwork step), payout
 * (payout step).
 */

import { DROP_GATES, DROP_START_MODES, emptySchedule } from '@/lib/drops'

/** A thing someone buys: one sale phase, no art-drop extras. */
const SELL_FORM = { branding: false, family: false, shape: false, phases: 'single', featured: false, referral: false, artwork: false }

/** A thing the creator hands out: no sale at all, so no phases, payout or royalty to set. */
const SEND_FORM = { ...SELL_FORM, phases: 'none', payout: false, royalty: false }

export const TOKENIZE_TEMPLATES = [
  {
    id: 'ticket',
    form: SELL_FORM,
    emoji: '🎟️',
    label: 'Event ticket',
    pitch: 'Seats for a meetup, show or class. Guests show a QR code at the door.',
    example: 'Hup Berlin meetup, 50 seats',
    shape: 'editions',
    terms: { burnable: true, transferable: true, revocable: false },
    royaltyBps: 0,
    supplyLabel: 'Seats',
    defaultSupply: '50',
    actions: ['checkin', 'airdrop'],
    fields: [
      { key: 'date', label: 'When', type: 'datetime-local', required: true },
      { key: 'venue', label: 'Where', type: 'text', placeholder: 'Venue and city, or "Online"', required: true },
      { key: 'entry', label: 'Entry details', type: 'textarea', placeholder: 'Doors open at 18:30. Bring an ID.' },
    ],
  },
  {
    id: 'membership',
    form: SELL_FORM,
    emoji: '🔑',
    label: 'Membership pass',
    pitch: 'Holders get perks: a private community, early drops, discounts.',
    example: 'Backstage pass, 100 members',
    shape: 'editions',
    terms: { burnable: false, transferable: true, revocable: false },
    royaltyBps: 500,
    supplyLabel: 'Passes',
    defaultSupply: '100',
    actions: ['airdrop'],
    fields: [
      { key: 'perks', label: 'What members get', type: 'textarea', placeholder: 'Private community, early access to new songs, a meet-up ticket each year', required: true },
      { key: 'duration', label: 'How long it lasts', type: 'text', placeholder: 'Forever, or "Until Dec 2027"' },
    ],
  },
  {
    id: 'product',
    form: SELL_FORM,
    emoji: '📦',
    label: 'Digital product',
    pitch: 'An e-book, course, preset pack or track. Holding the token is the licence.',
    example: 'Lightroom preset pack',
    shape: 'editions',
    terms: { burnable: false, transferable: true, revocable: false },
    royaltyBps: 500,
    supplyLabel: 'Copies',
    defaultSupply: '',
    actions: ['airdrop'],
    fields: [
      { key: 'includes', label: 'What buyers get', type: 'textarea', placeholder: '20 presets, a PDF guide and future updates', required: true },
      { key: 'delivery', label: 'How they get it', type: 'text', placeholder: 'Download link sent by DM, or unlocked in my community' },
    ],
  },
  {
    id: 'physical',
    form: SELL_FORM,
    emoji: '👟',
    label: 'Physical item',
    pitch: 'A real object, as a token. The holder redeems it and you ship it.',
    example: 'Signed jersey, one of one',
    shape: 'numbered',
    terms: { burnable: true, transferable: true, revocable: false },
    royaltyBps: 500,
    supplyLabel: 'Items',
    defaultSupply: '1',
    actions: ['redeem', 'airdrop'],
    fields: [
      { key: 'item', label: 'The item', type: 'textarea', placeholder: 'Match-worn jersey, signed, size L', required: true },
      { key: 'condition', label: 'Condition', type: 'text', placeholder: 'New, worn, vintage…' },
      { key: 'shipsTo', label: 'Ships to', type: 'text', placeholder: 'Worldwide, or "EU only"', required: true },
    ],
  },
  {
    id: 'certificate',
    form: SEND_FORM,
    emoji: '🏅',
    label: 'Certificate',
    pitch: 'Proof someone did something: finished a course, attended, is genuine.',
    example: 'Course completion, cohort 3',
    shape: 'numbered',
    terms: { burnable: false, transferable: false, revocable: true },
    royaltyBps: 0,
    supplyLabel: 'Certificates (0 = no limit)',
    defaultSupply: '0',
    actions: ['airdrop', 'revoke'],
    // Nobody mints a certificate for themselves: the creator sends each one (Send to wallets)
    airdropOnly: true,
    fields: [
      { key: 'awardedFor', label: 'Awarded for', type: 'text', placeholder: 'Completing Solidity Basics', required: true },
      { key: 'issuer', label: 'Issued by', type: 'text', placeholder: 'Your name or organisation', required: true },
    ],
  },
  {
    id: 'collectible',
    emoji: '🎨',
    label: 'Collectible',
    pitch: 'Art, photos or a series people collect and trade.',
    example: 'Night city photo series',
    shape: 'numbered',
    terms: { burnable: false, transferable: true, revocable: false },
    royaltyBps: 500,
    supplyLabel: 'Pieces',
    defaultSupply: '100',
    actions: ['airdrop'],
    fields: [{ key: 'series', label: 'About the series', type: 'textarea', placeholder: '10 nights, 10 cities' }],
  },
  {
    id: 'time',
    form: SELL_FORM,
    emoji: '⏱️',
    label: 'Time or a service',
    pitch: 'An hour of your time, a shout-out, a song request. Redeem to book.',
    example: '1-hour portfolio review',
    shape: 'editions',
    terms: { burnable: true, transferable: true, revocable: false },
    royaltyBps: 0,
    supplyLabel: 'Slots',
    defaultSupply: '10',
    actions: ['redeem', 'airdrop'],
    fields: [
      { key: 'service', label: 'What they get', type: 'textarea', placeholder: 'A 1-hour video call reviewing your portfolio', required: true },
      { key: 'booking', label: 'How to book', type: 'text', placeholder: 'Redeem and I DM you a calendar link' },
    ],
  },
  {
    id: 'points',
    form: SEND_FORM,
    emoji: '⭐',
    label: 'Loyalty points',
    pitch: 'Reward regulars. You send points, they spend them on rewards.',
    example: 'Coffee stamps: 10 = a free coffee',
    shape: 'editions',
    terms: { burnable: true, transferable: false, revocable: true },
    royaltyBps: 0,
    supplyLabel: 'Points (0 = no limit)',
    defaultSupply: '0',
    actions: ['airdrop', 'revoke'],
    // Points are earned, never bought or self-minted: the creator sends them
    airdropOnly: true,
    fields: [
      { key: 'earn', label: 'How people earn points', type: 'text', placeholder: '1 point per coffee', required: true },
      { key: 'reward', label: 'What points buy', type: 'text', placeholder: '10 points = a free coffee', required: true },
    ],
  },
]

export const tokenizeTemplate = (id) => TOKENIZE_TEMPLATES.find((template) => template.id === id) ?? null

/**
 * What a collection's metadata says about the template it was made from. EVM metadata carries
 * `hup_tokenize.template` and its terms; LSP4 metadata only has the attributes, so the "Kind"
 * attribute (the template's label) names it there. Details are every other attribute.
 */
export const readTokenizeMetadata = (metadata) => {
  const body = metadata?.LSP4Metadata ?? metadata
  const attributes = (Array.isArray(body?.attributes) ? body.attributes : [])
    .map((item) => ({ label: String(item?.trait_type ?? item?.key ?? ''), value: String(item?.value ?? '') }))
    .filter((item) => item.label && item.value)
  const kind = attributes.find((item) => item.label === 'Kind')?.value
  const template = tokenizeTemplate(body?.hup_tokenize?.template) ?? TOKENIZE_TEMPLATES.find((item) => item.label === kind) ?? null
  return { template, terms: body?.hup_tokenize?.terms ?? null, details: attributes.filter((item) => item.label !== 'Kind') }
}

/** The metadata attributes a template's filled-in details become (`trait_type` / `value`). */
export const templateAttributes = (template, values) => [
  { trait_type: 'Kind', value: template.label },
  ...template.fields
    .filter((field) => String(values[field.key] ?? '').trim())
    .map((field) => ({
      trait_type: field.label,
      value: field.type === 'datetime-local' ? new Date(values[field.key]).toISOString() : String(values[field.key]).trim().slice(0, 500),
    })),
]

/** A readable description built from the details, which the creator can still edit on the drop form. */
export const templateDescription = (template, values, intro = '') =>
  [
    intro.trim(),
    ...template.fields
      .filter((field) => String(values[field.key] ?? '').trim())
      .map((field) => {
        const value = field.type === 'datetime-local' ? new Date(values[field.key]).toLocaleString() : String(values[field.key]).trim()
        return `${field.label}: ${value}`
      }),
  ]
    .filter(Boolean)
    .join('\n')

/** A free, paused phase in the drop form's own phase shape: nobody can mint until the creator starts it. */
const sendOnlyPhase = () => ({
  name: 'Sent by the creator',
  schedule: emptySchedule({ startMode: DROP_START_MODES.MANUAL }),
  price: '',
  perWallet: '',
  allocation: '',
  gate: DROP_GATES.OPEN,
  communityId: '',
  gateAsset: '',
  gateMin: '',
  gateTokenId: '',
  token: '',
  isLsp7: false,
})

/**
 * The drop form's starting values for a template, in the draft's own shape. Airdrop-only
 * templates get their one required phase paused, so nobody can mint one for themselves.
 */
export const templatePreset = (template) => ({
  step: 'chain',
  shape: template.shape,
  supply: template.defaultSupply === '0' ? '' : template.defaultSupply,
  royaltyBps: template.royaltyBps,
  ...template.terms,
  ...(template.airdropOnly ? { phases: [sendOnlyPhase()] } : {}),
})
