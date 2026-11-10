import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { streamRound, streamToolRound } from '../../lib/hupiModel.js'
import { readBridge, readTrade } from '../../lib/agentProposalContent.js'

const state = { rounds: [], requests: [], proposals: [], charges: [], messages: [], trades: [], bridges: [] }
// A wallet with 0.5 ETH and 1,000 coins; one coin quotes at 0.000001 ETH
const SAMECAT = '0xCF054755122565Ea16CD0A10E9BE7b2914Ea6540'
const resolveTrade = async (input) => {
  state.trades.push(input)
  if (input.coin !== 'SAMECAT') return { error: 'No Hup launchpad coin has that ticker' }
  const buy = input.side === 'buy'
  const amountText = input.amount === 'all' ? '1000' : input.amount
  return { launch: { token: SAMECAT, name: 'Same Cat', symbol: 'SAMECAT' }, network: { name: 'Base', chain: { id: 8453 } }, buy, amountText, held: buy ? 0.5 : 1000 }
}
const describeTrade = (trade) => ({
  coin: trade.launch.token,
  name: trade.launch.name,
  symbol: trade.launch.symbol,
  side: trade.buy ? 'buy' : 'sell',
  pay: trade.amountText,
  ...(Number(trade.amountText) > trade.held ? { warning: 'Your wallet does not hold enough for this trade.' } : {}),
})
const client = { chat: { completions: { create: async (request) => {
  state.requests.push(structuredClone(request))
  assert.ok(state.rounds.length, 'unexpected model request')
  const deltas = state.rounds.shift()
  return (async function* () {
    for (const delta of deltas) yield { choices: [{ delta }] }
    yield { meta: { usage: { credits_used: 2 } }, choices: [] }
  })()
} } } }
class AgentError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const noop = async () => null
const modules = {
  '@/lib/hupiModel': { createModelClient: () => ({ client }), streamRound, streamToolRound },
  '@/lib/hupiTools': { hupiTools: () => [], hupiToolStatus: () => 'Working', readHupiMember: noop, runHupiTool: noop },
  '@/lib/hostedAgents': {
    AgentError,
    MEMORY_MAX: 1000,
    addProposal: async (address, proposal) => {
      const saved = { ...proposal, id: state.proposals.length + 1, status: 'pending' }
      state.proposals.push(saved)
      return saved
    },
    appendMessage: async (...args) => state.messages.push(args),
    getAgent: async () => ({ memory: '' }),
    getSession: async () => ({ id: 7, summary: null }),
    readMessages: async () => [{ role: 'user', content: 'Run the morning digest' }],
    readProposals: async () => [],
    listAgentPosts: noop,
    readAgentPost: noop,
    readPost: noop,
    resolveRecipient: noop,
    setMemory: noop,
    setSessionSummary: noop,
  },
  '@/lib/hostedAgentMessages': { AGENT_BIO_MAX: 500, AGENT_NAME_MAX: 100, AGENT_POST_MAX: 1000 },
  '@/lib/agentBilling': { chargeRun: async (address, charge) => state.charges.push(charge) },
  '@/lib/agentWorkspacePrompt': { workspaceForPrompt: noop },
  '@/config/agentModels': { MIN_RUN_CREDITS: 1 },
  '@/config/contracts': { appChains: [], CONTRACTS: {} },
  '@/lib/agentMcp': { agentMcpTools: async () => [], isAgentMcpTool: () => false, runAgentMcpTool: noop },
  '@/lib/agentFeeds': { FEED_ITEMS_MAX: 10, readFeed: noop },
  '@/lib/agentPrices': { PRICE_SYMBOLS_MAX: 10, readPrices: noop },
  '@/lib/agentCoins': {
    COINS_LIST_MAX: 20,
    listCoins: async () => ({ coins: [] }),
    readHoldings: async (account) => ({ asked: account, coins: [{ symbol: 'SAMECAT', balance: '1000' }] }),
    resolveTrade,
    describeTrade,
    // 1,000 coins on Base; the lane to Robinhood Chain is open, the one to "Mars" is not a network
    resolveBridge: async (input) => {
      state.bridges.push(input)
      if (input.to === 'Mars') return { error: 'SAMECAT is live on: Base, Robinhood Chain. Bridge between two of these.' }
      const amountText = input.amount === 'all' ? '1000' : input.amount
      return { launch: { token: SAMECAT, name: 'Same Cat', symbol: 'SAMECAT' }, from: { chain: { id: 8453 } }, to: { chain: { id: 4663 } }, fast: input.speed === 'fast', amountText }
    },
    describeBridge: (bridge) => ({
      coin: bridge.launch.token,
      name: bridge.launch.name,
      symbol: bridge.launch.symbol,
      send: bridge.amountText,
      ...(Number(bridge.amountText) > 1000 ? { warning: 'Your wallet does not hold enough for this bridge.' } : {}),
    }),
  },
  '@/lib/agentProposalContent': { readBridge, readTrade },
}
globalThis.__agentRuntimeTestModules = modules
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(modules, specifier)) {
      const source = Object.keys(modules[specifier]).map((name) => `export const ${name} = globalThis.__agentRuntimeTestModules[${JSON.stringify(specifier)}][${JSON.stringify(name)}]`).join('\n')
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
const { runAgentTurn } = await import('../../lib/agentRuntime.js')
hooks.deregister()

const call = (name, args = {}) => ({ tool_calls: [{ index: 0, id: `call-${name}`, function: { name, arguments: JSON.stringify(args) } }] })
const markup = '<｜DSML｜calls><｜DSML｜invoke name="propose_post"><｜DSML｜parameter name="text" string="true">Morning digest</｜DSML｜parameter></｜DSML｜invoke></｜DSML｜calls>'
const run = async (rounds) => {
  for (const key of Object.keys(state)) state[key] = []
  state.rounds = rounds
  const events = []
  const result = await runAgentTurn({
    agent: { name: 'Dispatch', address: 'agent-wallet', model: 'deepseek/deepseek-chat', persona: '' },
    owner: 'owner-wallet',
    sessionId: 7,
    task: { id: 9, title: 'Morning digest', instructions: 'Draft a digest' },
    send: (event) => events.push(event),
  })
  return { result, events }
}

test('a task with leaked DSML persists a pending proposal and emits its card', async () => {
  const { result, events } = await run([[{ content: markup }], [call('propose_post', { text: 'Morning digest' })], [{ content: 'Here is the draft.' }]])
  assert.equal(state.proposals.length, 1)
  assert.equal(state.proposals[0].status, 'pending')
  assert.equal(state.proposals[0].sessionId, 7)
  assert.deepEqual(events.filter((event) => event.type === 'proposal').map((event) => event.proposal), state.proposals)
  assert.ok(!events.filter((event) => event.type === 'delta').map((event) => event.text).join('').includes('DSML'))
  assert.equal(result.credits, 6)
  assert.equal(state.charges[0].credits, 6)
  assert.equal(state.messages.at(-1)[2], 'Here is the draft.')
})

test('the final research round can still create a proposal', async () => {
  const { events } = await run([
    ...Array.from({ length: 4 }, () => [call('read_memory')]),
    [call('propose_post', { text: 'Digest after research' })],
    [{ content: 'Please review the draft.' }],
  ])
  const finalTools = state.requests[4].tools.map((tool) => tool.function.name)
  assert.ok(finalTools.includes('propose_post'))
  assert.ok(!finalTools.includes('read_feed'))
  assert.equal(state.proposals.length, 1)
  assert.equal(events.filter((event) => event.type === 'proposal').length, 1)
})

test('repeated malformed output fails clearly, bills usage, and creates no proposal', async () => {
  await assert.rejects(run([[{ content: markup }], [{ content: markup }]]), /could not create the proposal card/)
  assert.equal(state.proposals.length, 0)
  assert.equal(state.messages.length, 0)
  assert.equal(state.requests.length, 2)
  assert.equal(state.charges[0].credits, 4)
})

test('a trade the owner asked for becomes a card naming the coin, side, amount and network', async () => {
  const { events } = await run([[call('propose_trade', { coin: 'SAMECAT', network: 'Base', side: 'buy', amount: '0.01' })], [{ content: 'Here is the trade.' }]])
  assert.equal(state.proposals.length, 1)
  const [card] = state.proposals
  assert.equal(card.kind, 'trade')
  assert.equal(card.recipient, SAMECAT)
  assert.equal(card.amount, '0.01')
  assert.equal(card.networkId, 8453)
  assert.deepEqual(readTrade(card.text), { side: 'buy', symbol: 'SAMECAT', name: 'Same Cat' })
  assert.equal(state.trades[0].account, 'agent-wallet', 'quoted for the agent wallet, not the owner')
  assert.equal(events.filter((event) => event.type === 'proposal').length, 1)
})

test('selling everything stores the balance that was read, not the word', async () => {
  await run([[call('propose_trade', { coin: 'SAMECAT', network: 'Base', side: 'sell', amount: 'all' })], [{ content: 'Here is the trade.' }]])
  assert.equal(state.proposals[0].amount, '1000')
  assert.equal(readTrade(state.proposals[0].text).side, 'sell')
})

test('a quote, an unknown coin and a trade the wallet cannot cover make no card', async () => {
  await run([
    [call('launchpad_quote', { coin: 'SAMECAT', network: 'Base', side: 'buy', amount: '0.01' })],
    [call('propose_trade', { coin: 'FAKECAT', network: 'Base', side: 'buy', amount: '0.01' })],
    [call('propose_trade', { coin: 'SAMECAT', network: 'Base', side: 'buy', amount: '5' })],
    [{ content: 'I could not draft that.' }],
  ])
  assert.equal(state.proposals.length, 0)
  const results = state.requests.at(-1).messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content))
  assert.equal(results[0].side, 'buy')
  assert.match(results[1].error, /No Hup launchpad coin/)
  assert.match(results[2].error, /does not hold enough/)
})

test('quotes are capped per turn', async () => {
  await run([
    Array.from({ length: 5 }, (_, index) => ({ tool_calls: [{ index, id: `quote-${index}`, function: { name: 'launchpad_quote', arguments: JSON.stringify({ coin: 'SAMECAT', network: 'Base', side: 'buy', amount: '0.01' }) } }] })),
    [{ content: 'Done.' }],
  ])
  assert.equal(state.trades.length, 4)
})

test('balances are read for the agent wallet and make no card', async () => {
  await run([[call('launchpad_balances')], [{ content: 'I hold 1,000 SAMECAT.' }]])
  const [result] = state.requests.at(-1).messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content))
  assert.equal(result.asked, 'agent-wallet')
  assert.equal(result.coins[0].symbol, 'SAMECAT')
  assert.equal(state.proposals.length, 0)
})

test('a bridge the owner asked for becomes a card naming the coin, amount and both networks', async () => {
  await run([[call('propose_bridge', { coin: 'SAMECAT', from: 'Base', to: 'Robinhood Chain', amount: 'all' })], [{ content: 'Here is the bridge.' }]])
  assert.equal(state.proposals.length, 1)
  const [card] = state.proposals
  assert.equal(card.kind, 'bridge')
  assert.equal(card.recipient, SAMECAT)
  assert.equal(card.amount, '1000')
  assert.equal(card.networkId, 8453)
  assert.deepEqual(readBridge(card.text), { symbol: 'SAMECAT', name: 'Same Cat', to: 4663, fast: false })
  assert.equal(state.bridges[0].account, 'agent-wallet', 'quoted for the agent wallet, which is also where the coins land')
})

test('a bridge quote, an unknown network and a bridge the wallet cannot cover make no card', async () => {
  await run([
    [call('launchpad_bridge_quote', { coin: 'SAMECAT', from: 'Base', to: 'Robinhood Chain', amount: '10' })],
    [call('propose_bridge', { coin: 'SAMECAT', from: 'Base', to: 'Mars', amount: '10' })],
    [call('propose_bridge', { coin: 'SAMECAT', from: 'Base', to: 'Robinhood Chain', amount: '5000' })],
    [{ content: 'I could not draft that.' }],
  ])
  assert.equal(state.proposals.length, 0)
  const results = state.requests.at(-1).messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content))
  assert.equal(results[0].send, '10')
  assert.match(results[1].error, /Bridge between two of these/)
  assert.match(results[2].error, /does not hold enough/)
})
