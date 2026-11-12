/**
 * @file lib/launchpad/protocol.js
 * @description The launchpad model (burn-and-mint factory) in viem: where the factory and every launch land, how a
 * launch's chain table is built, how a v4 swap and a CCIP transfer are encoded.
 *
 * Ported from CCT's lib/relay.js (ethers v5), now the only copy. The addresses it predicts must be
 * where the contracts actually land: src/tests/launchpad/addresses.test.mjs deploys the stack on a
 * local Anvil and checks every one. Pure functions only — reads live in lib/launchpad/market.js.
 *
 * Hup launches split supply only: 1B worldwide, divided by a share table. The factory also takes a
 * per-chain mode (1B on every market), which multiplies the worldwide supply by the chain count and
 * blurs every market-cap figure, so the composer never builds it and the API refuses to list it.
 */

import {
  bytesToHex,
  concat,
  encodeAbiParameters,
  getAddress,
  getContractAddress,
  hexToBytes,
  isAddress,
  keccak256,
  parseAbiParameters,
  parseEther,
  slice,
  toHex,
  zeroAddress,
} from 'viem'
import artifacts from '@/abis/launchpad.json'
import { FACTORY_DEPLOYER, LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS, LAUNCH_SETTINGS, MAIN_CHAIN_SHARE_BPS, MAX_OPENING_BUY_BPS, SHARED } from '@/config/launchpadChains'

// The factory's settings (config/launchpadChains.js LAUNCH_SETTINGS): a launch's worldwide supply,
// the curve's fee tier and spacing
export const SUPPLY_UNIT = LAUNCH_SETTINGS.supplyUnit
export const SUPPLY_SPLIT = 0
// The factory's other mode, recognised only so the API can refuse it
export const SUPPLY_PER_CHAIN = 1
export const LAUNCH_FEE = LAUNCH_SETTINGS.launchFee
export const TICK_SPACING = LAUNCH_SETTINGS.tickSpacing
export const LAUNCH_WINDOW_SECONDS = LAUNCH_SETTINGS.launchWindowSeconds

// The browser's clock against the chain's: a window planned from the browser starts this far back,
// so a chain whose clock runs a little behind still finds it open
const CLOCK_MARGIN_SECONDS = 600
export const BPS = 10000
// Every trading fee, buys and sells alike: Hup keeps this share and the creator earns the rest
// (fixed in the locker)
export const PROTOCOL_SHARE_BPS = LAUNCH_SETTINGS.protocolShareBps
export const CREATOR_SHARE_BPS = BPS - PROTOCOL_SHARE_BPS

// The settings as people read them, for copy that must follow them: "1%", "1B", "80%"
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 2 })
export const FEE_LABEL = percent.format(LAUNCH_FEE / 1_000_000)
export const SUPPLY_LABEL = new Intl.NumberFormat('en', { notation: 'compact' }).format(Number(SUPPLY_UNIT / 10n ** 18n))
export const OPENING_CAP_LABEL = percent.format(MAX_OPENING_BUY_BPS / BPS)
export const CREATOR_SHARE_LABEL = percent.format(CREATOR_SHARE_BPS / BPS)
export const PROTOCOL_SHARE_LABEL = percent.format(PROTOCOL_SHARE_BPS / BPS)

const PROXY_CODE_HASH = keccak256('0x67363d3d37363d34f03d5260086018f3')
const Q192 = 1n << 192n

const create2 = (from, salt, bytecode) => getContractAddress({ opcode: 'CREATE2', from, salt, bytecode })
const created = (from, nonce) => getContractAddress({ opcode: 'CREATE', from, nonce: BigInt(nonce) })

// --- the deployed stack, identical on every chain ---

// Uniswap v4 reads a hook's permissions from its address's low 14 bits; the factory is its launch
// pools' hook and must carry exactly beforeInitialize (Hooks.BEFORE_INITIALIZE_FLAG)
const HOOK_MASK = 0x3fff
const BEFORE_INITIALIZE_FLAG = 0x2000
const found = new Map()

/**
 * The factory's CreateX salt: deployer ‖ 0x00 ‖ seven bytes of keccak(label) ‖ a counter, usable by
 * that deployer only and the same on every chain. The counter is the first whose CREATE3 address
 * carries the beforeInitialize flag: about 16k tries, a fraction of a second, done once per deployer.
 * CreateX guards a permissioned salt as keccak256(deployer ‖ salt), places its proxy with CREATE2
 * under that, and the proxy's first CREATE is the factory.
 */
export function factorySalt(deployer) {
  const key = getAddress(deployer)
  if (found.has(key)) return found.get(key).salt

  const owner = hexToBytes(key)
  const salt = new Uint8Array(32)
  salt.set(owner, 0)
  salt.set(hexToBytes(keccak256(toHex(SHARED.factoryLabel))).slice(0, 7), 21)
  const guardInput = new Uint8Array(64)
  guardInput.set(owner, 12)
  const create2Input = new Uint8Array(85)
  create2Input[0] = 0xff
  create2Input.set(hexToBytes(SHARED.createX), 1)
  create2Input.set(hexToBytes(PROXY_CODE_HASH), 53)
  const createInput = new Uint8Array(23)
  createInput.set([0xd6, 0x94], 0)
  createInput[22] = 0x01

  for (let n = 0; n < 2 ** 24; n++) {
    salt.set([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], 28)
    guardInput.set(salt, 32)
    create2Input.set(keccak256(guardInput, 'bytes'), 21)
    createInput.set(keccak256(create2Input, 'bytes').slice(12), 2)
    const child = keccak256(createInput, 'bytes')
    if ((((child[30] << 8) | child[31]) & HOOK_MASK) === BEFORE_INITIALIZE_FLAG) {
      const result = { salt: bytesToHex(salt), address: getAddress(bytesToHex(child.slice(12))) }
      found.set(key, result)
      return result.salt
    }
  }
  throw new Error('No hook-flagged factory salt for this deployer')
}

/** HupLaunchpad: CreateX's CREATE3 under the deployer's salt, so one address on every chain. */
export function factoryAddress(deployer) {
  factorySalt(deployer)
  return found.get(getAddress(deployer)).address
}

/** The hook every launch pool names: the configured factory, the only one allowed to open them. */
export const launchHook = () => (FACTORY_DEPLOYER ? factoryAddress(FACTORY_DEPLOYER) : zeroAddress)

// --- launches ---

/** Shares in basis points per chain key of `keys` (a coin's chains), summing to 10000. */
export function equalShares(keys = LAUNCH_CHAIN_KEYS) {
  const each = Math.floor(BPS / keys.length)
  return Object.fromEntries(keys.map((key, i) => [key, i === keys.length - 1 ? BPS - each * (keys.length - 1) : each]))
}

/**
 * The default split: MAIN_CHAIN_SHARE_BPS on the creator's main chain and the rest shared equally,
 * so liquidity is deep where most trading happens instead of thin everywhere. The last other chain
 * takes the rounding.
 */
export function mainChainShares(mainKey, keys = LAUNCH_CHAIN_KEYS) {
  if (!keys.includes(mainKey)) return equalShares(keys)
  const others = keys.filter((key) => key !== mainKey)
  if (!others.length) return { [mainKey]: BPS }
  const each = Math.floor((BPS - MAIN_CHAIN_SHARE_BPS) / others.length)
  return Object.fromEntries(
    keys.map((key) => [key, key === mainKey ? MAIN_CHAIN_SHARE_BPS : key === others.at(-1) ? BPS - MAIN_CHAIN_SHARE_BPS - each * (others.length - 1) : each]),
  )
}

/**
 * The chain keys a coin lists, in table order. A coin launches on any of the factory's chains,
 * not necessarily all; a selector this app does not know is left out.
 */
export function chainsOf(params) {
  if (!params?.chainSelectors?.length) return LAUNCH_CHAIN_KEYS
  const listed = params.chainSelectors.map((selector) => BigInt(selector))
  return LAUNCH_CHAIN_KEYS.filter((key) => listed.includes(LAUNCH_CHAINS[key].selector))
}

/** Whether a coin lists a chain. */
export const listsChain = (key, params) => chainsOf(params).includes(key)

/** The chain holding the largest share of a launch: its main market. */
export function mainChainOf(params) {
  if (!params?.shareBps?.length) return chainsOf(params)[0] ?? LAUNCH_CHAIN_KEYS[0]
  let best = 0
  params.shareBps.forEach((bps, i) => {
    if (Number(bps) > Number(params.shareBps[best])) best = i
  })
  const selector = BigInt(params.chainSelectors[best])
  return LAUNCH_CHAIN_KEYS.find((key) => LAUNCH_CHAINS[key].selector === selector) ?? LAUNCH_CHAIN_KEYS[0]
}

/** The most the creator's opening buy may take on one chain, in tokens (HupLaunchpad.maxOpeningBuyBps). */
export const maxOpeningBuyTokens = () => (SUPPLY_UNIT * BigInt(MAX_OPENING_BUY_BPS)) / BigInt(BPS)

/**
 * What buys `bps` of one chain's own market at the opening price, in that chain's pair: the opening
 * price times the tokens, grossed up for the 1% fee. The price only rises as the buy fills, so the
 * real share is a little less, and at MAX_OPENING_BUY_BPS it stays under the factory's cap.
 */
export const openingBuyFor = (key, params, bps) =>
  (pairOf(key, params).openingValue * localSupply(key, params) * BigInt(bps) * 100n) / (totalSupplyOf(params) * BigInt(BPS) * 99n)

// Hup's own coin name and ticker: no launch may claim them. Compared after folding case, width and
// punctuation, so "$hup", "H.U.P" and fullwidth "ＨＵＰ" are caught too.
const RESERVED_NAMES = new Set(['hup'])
export const RESERVED_NAME_MESSAGE = 'Reserved for Hup'
export const isReservedName = (text) => RESERVED_NAMES.has(String(text).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))

const byteLength = (value) => new TextEncoder().encode(value).length

/** Every chain paired with ETH at one opening value: the default, and every coin before v9. */
export const ethPairs = (openingValueEth) => {
  if (!/^\d+(\.\d+)?$/.test(String(openingValueEth ?? '').trim())) throw new Error('Set a starting value in ETH')
  const openingValue = parseEther(String(openingValueEth).trim())
  return Object.fromEntries(LAUNCH_CHAIN_KEYS.map((key) => [key, { quote: zeroAddress, openingValue }]))
}

/**
 * The factory's LaunchParams, split supply: 1B divided by `shares`. Every chain must be sent the
 * same params, or the salt — and with it every address — differs between them.
 * `pairs`: per chain key, `{ quote, openingValue }`: the pair asset (zeroAddress for ETH) and the
 * whole supply's value at the opening price, in that asset's base units.
 */
export function buildParams({ name, symbol, chains = LAUNCH_CHAIN_KEYS, pairs, shares = equalShares(chains), launchBy, nonce = 0 }) {
  name = String(name || '').trim()
  symbol = String(symbol || '').trim()
  if (!name || !symbol) throw new Error('Give the coin a name and a ticker')
  if (byteLength(name) > 64) throw new Error('The name is too long')
  if (byteLength(symbol) > 16) throw new Error('The ticker is too long')

  if (!chains.length) throw new Error('Pick at least one chain')
  const rows = chains.map((key) => {
    const pair = pairs?.[key]
    if (!pair || !isAddress(pair.quote ?? '')) throw new Error(`Pick what ${LAUNCH_CHAINS[key].name} pairs with`)
    const openingValue = BigInt(pair.openingValue ?? 0)
    if (openingValue <= 0n || openingValue >= 2n ** 128n) throw new Error(`Set a starting value on ${LAUNCH_CHAINS[key].name}`)
    return { selector: LAUNCH_CHAINS[key].selector, bps: Number(shares[key]), quote: getAddress(pair.quote), openingValue }
  })
  if (rows.some((row) => !Number.isInteger(row.bps) || row.bps <= 0) || rows.reduce((sum, row) => sum + row.bps, 0) !== BPS) {
    throw new Error('Every chain you picked needs a share, and the shares must add up to 100%')
  }
  if (!(Number(launchBy) > 0)) throw new Error('The launch window is not set')
  rows.sort((a, b) => (a.selector < b.selector ? -1 : 1))

  return {
    name,
    symbol,
    chainSelectors: rows.map((row) => row.selector),
    quotes: rows.map((row) => row.quote),
    openingValues: rows.map((row) => row.openingValue),
    shareBps: rows.map((row) => row.bps),
    supplyMode: SUPPLY_SPLIT,
    launchBy: BigInt(launchBy),
    nonce: toHex(BigInt(nonce), { size: 32 }),
  }
}

/** One chain's pair and opening value, as `buildParams` takes them back. */
export function pairOf(key, params) {
  const i = params.chainSelectors.findIndex((selector) => BigInt(selector) === LAUNCH_CHAINS[key].selector)
  if (i < 0) throw new Error(`The chain table leaves out ${LAUNCH_CHAINS[key].name}`)
  return { quote: params.quotes[i], openingValue: BigInt(params.openingValues[i]) }
}

const PARAMS_TYPE = parseAbiParameters(
  'address creator, (string name, string symbol, uint64[] chainSelectors, address[] quotes, uint128[] openingValues, uint16[] shareBps, uint8 supplyMode, uint64 launchBy, bytes32 nonce) params',
)

export const launchSalt = (creator, params) => keccak256(encodeAbiParameters(PARAMS_TYPE, [getAddress(creator), params]))

/** The cell is CREATE2'd under the launch salt; it then creates the token and the burn-mint pool. */
export function predictLaunch(factory, creator, params) {
  const cell = create2(factory, launchSalt(creator, params), artifacts.cellBytecode)
  return { cell, token: created(cell, 1), pool: created(cell, 2) }
}

const isPerChain = (params) => Number(params?.supplyMode) === SUPPLY_PER_CHAIN

/** The launch's worldwide supply, as HupLaunchpad.totalSupplyOf: the supply unit, or the unit for every chain. */
export const totalSupplyOf = (params) => (isPerChain(params) ? SUPPLY_UNIT * BigInt(params.chainSelectors.length) : SUPPLY_UNIT)

/** A stored launch's worldwide supply. Launches stored without a mode are split. */
export const launchTotalSupply = (launch) => (launch?.params ? totalSupplyOf(launch.params) : SUPPLY_UNIT)

export function localSupply(key, params) {
  const i = params.chainSelectors.findIndex((selector) => BigInt(selector) === LAUNCH_CHAINS[key].selector)
  if (i < 0) throw new Error(`The chain table leaves out ${LAUNCH_CHAINS[key].name}`)
  if (isPerChain(params)) return SUPPLY_UNIT
  return (SUPPLY_UNIT * BigInt(params.shareBps[i])) / BigInt(BPS)
}

/** Params as JSON-safe strings, for the database and for the API. */
export const serializeParams = (params) => ({
  ...params,
  openingValues: params.openingValues.map(String),
  chainSelectors: params.chainSelectors.map(String),
  launchBy: String(params.launchBy),
})

export const deserializeParams = (params) => ({
  ...params,
  openingValues: params.openingValues.map(BigInt),
  chainSelectors: params.chainSelectors.map(BigInt),
  supplyMode: Number(params.supplyMode ?? SUPPLY_SPLIT),
  launchBy: BigInt(params.launchBy ?? 0),
})

// --- Tickers ---

// Letters from other scripts that read as Latin ones, after lowercasing: a ticker spelled with them
// is the same ticker to a reader, so it is the same ticker to Hup
const LOOKALIKES = {
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', һ: 'h', ԁ: 'd', ս: 'u',
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x',
}

/**
 * The form two tickers are compared in: NFKC (so full-width and styled letters fold), with no
 * whitespace or invisible joiners (ZWJ, ZWNJ, BOM), no leading $, lowercase, lookalikes folded. Only
 * for comparing: the ticker itself is stored and shown as the creator typed it.
 */
export const tickerKey = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/^\$+/, '')
    .toLowerCase()
    .replace(/./gu, (letter) => LOOKALIKES[letter] ?? letter)

// --- Launch window ---

const PLANNED_SPAN = LAUNCH_WINDOW_SECONDS - CLOCK_MARGIN_SECONDS

/** When a coin planned at `now` (unix seconds) must be live everywhere: its window opens now. */
export const planLaunchBy = (now) => now + PLANNED_SPAN

/** The span every chain of the coin must launch in (HupLaunchpad._validate), in unix seconds. */
export const launchWindowOf = (params) => {
  const closesAt = Number(params?.launchBy ?? 0)
  return { opensAt: closesAt - LAUNCH_WINDOW_SECONDS, closesAt }
}

// --- Uniswap v4 ---

/** True when the token sorts before its pair; never against ETH, which is address 0. */
export const tokenIsCurrency0 = (token, quote = zeroAddress) => BigInt(token) < BigInt(quote)

/**
 * A coin's pool on one chain (HupLaunchpad._poolKeyFor): the token against its pair, sorted. Every
 * pool names the factory that launched it as its hook, so a coin from an earlier factory passes
 * that factory (its stored `launch.factory`); a new coin takes the configured one.
 */
export const poolKey = (token, quote = zeroAddress, hooks = launchHook()) => {
  const [coin, pair] = [getAddress(token), getAddress(quote)]
  const first = tokenIsCurrency0(coin, pair)
  return { currency0: first ? coin : pair, currency1: first ? pair : coin, fee: LAUNCH_FEE, tickSpacing: TICK_SPACING, hooks: getAddress(hooks) }
}

const POOL_KEY_TYPE = parseAbiParameters('(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)')

export const poolId = (token, quote, hooks) => keccak256(encodeAbiParameters(POOL_KEY_TYPE, [poolKey(token, quote, hooks)]))

/** Any v4 pool's id from its key: for pools that are not a Hup coin's (the bot's custom tokens). */
export const poolIdOfKey = (key) => keccak256(encodeAbiParameters(POOL_KEY_TYPE, [key]))

/** A native-ETH v4 pool for any token: ETH is address 0, so it is always currency0. */
export const ethPoolKey = ({ token, fee, tickSpacing, hooks }) => ({
  currency0: zeroAddress,
  currency1: getAddress(token),
  fee: Number(fee),
  tickSpacing: Number(tickSpacing),
  hooks: hooks ? getAddress(hooks) : zeroAddress,
})

/**
 * Whole pair units per whole token, scaled by 1e18: wei per token against ETH. Against an
 * 8-decimal stock a token costs far less than one base unit, so the price is kept at 18 decimals
 * whatever the pair's own. The pool's raw price is currency1 per currency0, so it is inverted when
 * the token is currency1, as it always is against ETH.
 */
export function priceFromSqrt(sqrtPriceX96, tokenFirst = false, pairDecimals = 18) {
  const s = BigInt(sqrtPriceX96)
  if (s === 0n) return 0n
  const scale = 10n ** 36n
  const pairUnit = 10n ** BigInt(pairDecimals)
  return tokenFirst ? (s * s * scale) / (Q192 * pairUnit) : (Q192 * scale) / (s * s * pairUnit)
}

/** The gap between two prices in basis points of the lower one. */
export function spreadBps(a, b) {
  a = BigInt(a)
  b = BigInt(b)
  const lo = a < b ? a : b
  if (lo === 0n) return 0
  return Number(((a > b ? a - b : b - a) * 10000n) / lo)
}

/** Lowers an expected output by a slippage percentage. */
export function minimumOut(amountOut, slippagePercent) {
  const bps = BigInt(Math.round(Number(slippagePercent) * 100))
  return (BigInt(amountOut) * (10000n - bps)) / 10000n
}

const SWAP_PARAMS = parseAbiParameters(
  '((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, bytes hookData)',
)

/**
 * A buy spends the pair, a sell the token: zeroForOne exactly when the spent side is currency0.
 * Read from the key, so it serves a coin's pool in either order and any ETH pool alike.
 */
export const swapDirection = (token, buy, key) => {
  const tokenFirst = getAddress(key.currency0) === getAddress(token)
  return buy ? !tokenFirst : tokenFirst
}

/**
 * UniversalRouter V4_SWAP: exact input, settle everything owed, take at least the minimum. An
 * ERC20 input settles through Permit2, so the payer approves the router there first.
 */
export function encodeSwap(token, buy, amountIn, minOut, key = poolKey(token)) {
  const zeroForOne = swapDirection(token, buy, key)
  const [input, output] = zeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0]
  const actions = '0x060c0f' // SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL
  const params = [
    encodeAbiParameters(SWAP_PARAMS, [{ poolKey: key, zeroForOne, amountIn, amountOutMinimum: minOut, hookData: '0x' }]),
    encodeAbiParameters(parseAbiParameters('address, uint256'), [input, amountIn]),
    encodeAbiParameters(parseAbiParameters('address, uint256'), [output, minOut]),
  ]
  return {
    commands: '0x10',
    inputs: [encodeAbiParameters(parseAbiParameters('bytes, bytes[]'), [actions, params])],
    // Only ETH travels as value
    value: input === zeroAddress ? amountIn : 0n,
  }
}

// --- CCIP ---

// GenericExtraArgsV3, gas limit 0, a block depth as the finality (Chainlink's FinalityCodec: the low
// 16 bits): tag ‖ uint32 gasLimit ‖ bytes4 finality ‖ 7 zero bytes (no CCVs, executor, receiver or
// token args). Chainlink's lanes take block depths, not the `safe` flag, today.
const fastExtraArgs = (blockDepth) => concat(['0xa69dd4aa', '0x00000000', toHex(blockDepth, { size: 4 }), '0x00000000000000'])

/**
 * A token-only CCIP message paid in native gas. Default: GenericExtraArgsV2, gas limit 0, waits for
 * finality. `fastBlockDepth` waits that many source blocks instead; the coin's pool and the lane
 * must both allow it (lib/market.js checks).
 */
export function bridgeMessage(token, receiver, amount, { fastBlockDepth = null } = {}) {
  return {
    receiver: encodeAbiParameters(parseAbiParameters('address'), [getAddress(receiver)]),
    data: '0x',
    tokenAmounts: [{ token: getAddress(token), amount: BigInt(amount) }],
    feeToken: zeroAddress,
    extraArgs: fastBlockDepth
      ? fastExtraArgs(fastBlockDepth)
      : concat(['0x181dcf10', encodeAbiParameters(parseAbiParameters('uint256, bool'), [0n, true])]),
  }
}

export { artifacts }
