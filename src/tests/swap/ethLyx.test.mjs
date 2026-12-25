// pnpm swap:test
import assert from 'node:assert/strict'
import test from 'node:test'
import { encodeAbiParameters, encodeEventTopics, pad, parseAbi, parseEther } from 'viem'
import { ETHEREUM_CHAIN_ID, HYPERLANE_MAILBOX, KYBER_ROUTER, LUKSO_CHAIN_ID, LYX_ROUTE, MAX_SWAP_FEE_BPS, swapFeeBpsFromPercent } from '../../config/swap.js'
import { buildExchange, quoteExchange } from '../../lib/ethereumExchange.js'
import { canReceiveOn, isContractCode, lyxReceived, messageIdOf, moveRequest } from '../../lib/hyperlane.js'

const ME = '0x1111111111111111111111111111111111111111'
const HUP = { bps: 25, recipient: '0xd38265f15ef14dff8ae7b8fa8d1e62d5f3d96135' }
const ONE = parseEther('1')

// KyberSwap, answering with whatever the test hands it
const kyber = (t, answers) => {
  const asked = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    asked.push({ url: new URL(url), body: init.body ? JSON.parse(init.body) : null })
    const answer = answers[asked.length - 1]
    return { ok: (answer.status ?? 200) < 400, status: answer.status ?? 200, json: async () => answer.body }
  })
  return asked
}
const route = (amountOut, usdIn, usdOut) => ({ body: { data: { routeSummary: { amountOut: String(amountOut), amountInUsd: String(usdIn), amountOutUsd: String(usdOut) } } } })

test('selling ETH: the fee comes off the ETH going in', async (t) => {
  const asked = kyber(t, [route(parseEther('7500'), 1000, 977.55)])
  const quote = await quoteExchange({ selling: 'ETH', amountIn: ONE, hup: HUP, trader: ME })
  const params = asked[0].url.searchParams
  assert.deepEqual([params.get('chargeFeeBy'), params.get('feeAmount'), params.get('feeReceiver').toLowerCase()], ['currency_in', '25', HUP.recipient])
  assert.equal(params.get('tokenOut'), LYX_ROUTE)
  assert.equal(quote.fee, parseEther('0.0025'))
  assert.equal(quote.minOut, parseEther('7425'))
  // 2% lost to the pool, with Hup's own fee not counted as loss
  assert.equal(quote.lossBps, 200)
})

test('selling LYX: the fee comes off the ETH coming out', async (t) => {
  const asked = kyber(t, [route(parseEther('0.9975'), 1000, 997.5)])
  const quote = await quoteExchange({ selling: 'LYX', amountIn: parseEther('7500'), hup: HUP, trader: ME })
  assert.equal(asked[0].url.searchParams.get('chargeFeeBy'), 'currency_out')
  assert.equal(quote.fee, parseEther('0.0025'))
  assert.equal(quote.lossBps, 0)
})

test('no fee when it is off, has nowhere to go or would be paid to oneself, and never past the limit', async (t) => {
  const asked = kyber(t, Array(4).fill(route(ONE, 1, 1)))
  for (const [hup, trader] of [[{ ...HUP, bps: 0 }, ME], [{ ...HUP, recipient: null }, ME], [HUP, HUP.recipient.toUpperCase().replace('0X', '0x')]]) {
    assert.equal((await quoteExchange({ selling: 'ETH', amountIn: ONE, hup, trader })).feeBps, 0)
    assert.equal(asked.at(-1).url.searchParams.has('feeAmount'), false)
  }
  assert.equal((await quoteExchange({ selling: 'ETH', amountIn: ONE, hup: { ...HUP, bps: 9000 }, trader: ME })).feeBps, MAX_SWAP_FEE_BPS)
})

test('no route is no quote, an outage is an error, and an unknown value is not called fair', async (t) => {
  kyber(t, [{ status: 400, body: { code: 4008, message: 'route not found' } }, { status: 503, body: {} }, { status: 403, body: null }, route(ONE, 0, 0)])
  assert.equal(await quoteExchange({ selling: 'ETH', amountIn: ONE }), null)
  await assert.rejects(quoteExchange({ selling: 'ETH', amountIn: ONE }), /not answering/)
  // Blocked is not "no route" either
  await assert.rejects(quoteExchange({ selling: 'ETH', amountIn: ONE }), /not answering/)
  assert.equal((await quoteExchange({ selling: 'ETH', amountIn: ONE })).lossBps, null)
})

test('only the known router, for the exact amount, is ever sent', async (t) => {
  const quote = { selling: 'ETH', amountIn: ONE, amountOut: 100n, summary: {} }
  const built = (routerAddress, transactionValue) => ({ body: { data: { routerAddress, transactionValue: String(transactionValue), data: '0x01', amountOut: '100' } } })
  kyber(t, [built(KYBER_ROUTER, ONE), built(ME, ONE), built(KYBER_ROUTER, ONE * 2n), built(KYBER_ROUTER, 5n)])
  assert.deepEqual(await buildExchange(quote, ME), { to: KYBER_ROUTER, data: '0x01', value: ONE, minOut: 99n })
  await assert.rejects(buildExchange(quote, ME), /did not expect/)
  await assert.rejects(buildExchange(quote, ME), /did not expect/)
  await assert.rejects(buildExchange({ ...quote, selling: 'LYX' }, ME), /did not expect/)
})

test('a move carries the LYX as coin on LUKSO, and only the delivery fee on Ethereum', () => {
  const out = moveRequest({ fromChainId: LUKSO_CHAIN_ID, recipient: ME, amount: ONE, fee: 6n })
  assert.deepEqual([out.address, out.value, out.args, out.chainId], [LYX_ROUTE, ONE + 6n, [ETHEREUM_CHAIN_ID, pad(ME), ONE], LUKSO_CHAIN_ID])
  const back = moveRequest({ fromChainId: ETHEREUM_CHAIN_ID, recipient: ME, amount: ONE, fee: 6n })
  assert.deepEqual([back.value, back.args[0]], [6n, LUKSO_CHAIN_ID])
})

test('a receipt gives up the LYX that came in and the id to follow, from the right contracts only', () => {
  const transfer = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)'])
  const dispatched = parseAbi(['event DispatchId(bytes32 indexed messageId)'])
  const moved = (address, from, to, value) => ({ address, topics: encodeEventTopics({ abi: transfer, args: { from, to } }), data: encodeAbiParameters([{ type: 'uint256' }], [value]) })
  const id = pad('0x99')
  const logs = [moved(LYX_ROUTE, KYBER_ROUTER, ME, 10n), moved(LYX_ROUTE, ME, KYBER_ROUTER, 3n), moved(KYBER_ROUTER, KYBER_ROUTER, ME, 500n)]
  assert.equal(lyxReceived({ logs }, ME), 7n)

  const dispatch = (address) => ({ address, topics: encodeEventTopics({ abi: dispatched, args: { messageId: id } }), data: '0x' })
  assert.equal(messageIdOf({ logs: [...logs, dispatch(HYPERLANE_MAILBOX[LUKSO_CHAIN_ID])] }, LUKSO_CHAIN_ID), id)
  assert.equal(messageIdOf({ logs: [dispatch(ME)] }, LUKSO_CHAIN_ID), null)
})

test('nothing is sent to a Universal Profile on Ethereum, where nobody controls it', () => {
  const profile = { [ETHEREUM_CHAIN_ID]: false, [LUKSO_CHAIN_ID]: true }
  assert.equal(canReceiveOn(profile, LUKSO_CHAIN_ID), true)
  assert.equal(canReceiveOn(profile, ETHEREUM_CHAIN_ID), false)
  const wallet = { [ETHEREUM_CHAIN_ID]: false, [LUKSO_CHAIN_ID]: false }
  assert.equal(canReceiveOn(wallet, ETHEREUM_CHAIN_ID) && canReceiveOn(wallet, LUKSO_CHAIN_ID), true)
  // A regular wallet with delegated code still has its own key everywhere
  assert.deepEqual([undefined, '0x', '0xef0100aabb', '0x6080'].map(isContractCode), [false, false, false, true])
})

test('the rate the admin types is read as a percentage, up to 1%', () => {
  assert.deepEqual(['0', '0.25', '0,5', '1', ' .5', '0.29'].map(swapFeeBpsFromPercent), [0, 25, 50, 100, null, 29])
  assert.deepEqual(['', '-1', '1.01', '0.255', '25', 'abc', null].map(swapFeeBpsFromPercent), Array(7).fill(null))
})
