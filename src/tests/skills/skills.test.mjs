// Hup Skills: the catalog's shape, and the pure judgement parts — security scoring, route ranking
// and the trade verdict. Network calls are not exercised here.
//   pnpm skills:test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SKILLS, SKILL_CATEGORIES, SKILL_CHAINS, formatSkillPrice, skillCoverage, skillEndpoint } from '@/config/skills'
import { evmFlagsFromGoPlus, scoreFlags, solanaFlagsFromGoPlus } from '@/lib/skills/security'
import { rankQuotes } from '@/lib/skills/swap/smartQuote'
import { judge } from '@/lib/skills/verdict'
import { skillAvatarSvg } from '@/lib/skillAvatar'

// --- Catalog ---

test('every skill is complete and its endpoints are unique', () => {
  const ids = new Set()
  for (const skill of SKILLS) {
    assert.ok(SKILL_CATEGORIES[skill.category], `${skill.slug} has a known category`)
    assert.ok(skill.chains.length > 0, `${skill.slug} covers a chain`)
    for (const chain of skill.chains) assert.ok(SKILL_CHAINS[chain.id], `${skill.slug} lists only Hup mainnets`)
    for (const endpoint of skill.endpoints) {
      assert.ok(!ids.has(endpoint.id), `endpoint id ${endpoint.id} is unique`)
      ids.add(endpoint.id)
      assert.match(endpoint.path, /^\/api\/v1\/skills\//)
      assert.ok(endpoint.priceUsd >= 0)
      assert.equal(skillEndpoint(endpoint.id).skill, skill)
    }
  }
})

test('coverage and prices read as the page shows them', () => {
  const security = SKILLS.find((skill) => skill.slug === 'token-security')
  assert.equal(skillCoverage(security, 8453), 'full')
  assert.equal(skillCoverage(security, 42), 'basic')
  assert.equal(skillCoverage(SKILLS.find((skill) => skill.slug === 'smart-swap'), 42), null)
  assert.equal(formatSkillPrice(0), 'Free')
  assert.equal(formatSkillPrice(0.005), '$0.005')
  assert.equal(formatSkillPrice(0.03), '$0.03')
})

// --- Security ---

test('a honeypot with a high sell tax is high risk', () => {
  const flags = evmFlagsFromGoPlus({ is_honeypot: '1', sell_tax: '0.35', buy_tax: '0', is_open_source: '1' })
  assert.deepEqual(flags.map((entry) => entry.id), ['honeypot', 'sell_tax'])
  assert.equal(flags.find((entry) => entry.id === 'sell_tax').label, 'Sell tax 35%')
  assert.deepEqual(scoreFlags(flags, 'full'), { score: 20, risk: 'high' })
})

test('a clean token is low risk with full coverage, unknown with basic', () => {
  const flags = evmFlagsFromGoPlus({ is_open_source: '1', buy_tax: '0', sell_tax: '0', trust_list: '1' })
  assert.deepEqual(scoreFlags(flags, 'full'), { score: 100, risk: 'low' })
  assert.deepEqual(scoreFlags([], 'basic'), { score: 100, risk: 'unknown' })
})

test('pools and lockers do not count toward holder concentration', () => {
  const holders = [
    { percent: '0.6', is_contract: 1, is_locked: 0 },
    { percent: '0.3', is_contract: 0, is_locked: 1 },
    { percent: '0.05', is_contract: 0, is_locked: 0 },
  ]
  assert.ok(!evmFlagsFromGoPlus({ holders }).some((entry) => entry.id === 'concentrated'))
  assert.ok(evmFlagsFromGoPlus({ holders: [{ percent: '0.55', is_contract: 0, is_locked: 0 }] }).some((entry) => entry.id === 'concentrated'))
})

test('a freezable Solana mint is high risk', () => {
  const flags = solanaFlagsFromGoPlus({ freezable: { status: '1' }, mintable: { status: '0' }, metadata_mutable: { status: '1' } })
  assert.deepEqual(flags.map((entry) => entry.id), ['freezable', 'metadata_mutable'])
  assert.equal(scoreFlags(flags, 'full').risk, 'high')
})

// --- Ranking ---

test('routes rank by output after gas, not headline output', () => {
  const ranked = rankQuotes(
    [
      { source: 'a', toAmount: '1010000', toAmountUsd: 101, gasUsd: 4 },
      { source: 'b', toAmount: '1000000', toAmountUsd: 100, gasUsd: 0.5 },
    ],
    6,
  )
  assert.deepEqual(ranked.map((quote) => quote.source), ['b', 'a'])
  assert.equal(ranked[0].netUsd, 99.5)
})

test('a quote without a USD value is valued from another quote’s unit price', () => {
  const ranked = rankQuotes(
    [
      { source: 'a', toAmount: '2000000', toAmountUsd: 2, gasUsd: 0 },
      { source: 'b', toAmount: '3000000', toAmountUsd: null, gasUsd: 0.5 },
    ],
    6,
  )
  assert.equal(ranked[0].source, 'b')
  assert.equal(ranked[0].netUsd, 2.5)
})

test('without decimals the ranking falls back to raw output', () => {
  const ranked = rankQuotes(
    [
      { source: 'a', toAmount: '5', toAmountUsd: null, gasUsd: null },
      { source: 'b', toAmount: '9', toAmountUsd: null, gasUsd: null },
    ],
    null,
  )
  assert.equal(ranked[0].source, 'b')
})

// --- Verdict ---

test('a high security flag means avoid, whatever else is fine', () => {
  const result = judge({
    security: { risk: 'high', score: 60, coverage: 'full', flags: [{ severity: 'high', label: 'Cannot be sold (honeypot)' }] },
    price: { liquidityUsd: 5_000_000 },
    quote: { priceImpact: 0.001, simulation: 'ok' },
  })
  assert.equal(result.verdict, 'avoid')
  assert.ok(result.reasons.includes('Cannot be sold (honeypot)'))
  assert.ok(result.score <= 30)
})

test('thin liquidity and price impact mean caution', () => {
  const result = judge({
    security: { risk: 'low', score: 100, coverage: 'full', flags: [] },
    price: { liquidityUsd: 18_200 },
    quote: { priceImpact: 0.034, simulation: null },
  })
  assert.equal(result.verdict, 'caution')
  assert.deepEqual(result.reasons, ['Liquidity is thin: $18.2K', 'Price impact 3.4%'])
})

test('a clean, liquid token with a cheap route is go', () => {
  const result = judge({
    security: { risk: 'low', score: 100, coverage: 'full', flags: [] },
    price: { liquidityUsd: 40_000_000 },
    quote: { priceImpact: 0.002, simulation: 'ok' },
  })
  assert.deepEqual(result, { verdict: 'go', score: 100, reasons: [] })
})

test('a swap that would revert means avoid', () => {
  const result = judge({
    security: { risk: 'low', score: 100, coverage: 'full', flags: [] },
    price: { liquidityUsd: 1_000_000 },
    quote: { priceImpact: 0.001, simulation: 'reverted' },
  })
  assert.equal(result.verdict, 'avoid')
})

// --- Avatar ---

test('the skill bot is a well-formed SVG for any hue and activity', () => {
  for (const options of [{}, { hue: 152, activity: 1 }, { hue: -20, activity: 9 }, { hue: 'x', activity: 'y', background: false }]) {
    const svg = skillAvatarSvg(options)
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'))
    assert.ok(!svg.includes('NaN') && !svg.includes('undefined'))
  }
})
