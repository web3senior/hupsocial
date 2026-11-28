/**
 * @file lib/skills/security.js
 * @description Token Security skill: GoPlus token data where GoPlus covers the chain, Hup's own
 * onchain reads on every EVM chain, scored into one risk answer. Server-only.
 *
 * Coverage is reported honestly: 'full' when GoPlus knew the token, 'basic' when only the onchain
 * reads ran (LUKSO, Celo, or a token too new for GoPlus). A basic answer with no red flag is
 * 'unknown', never 'low' — the absence of evidence is not a clean bill.
 */

import { ethers } from 'ethers'
import { withServerProvider } from '@/lib/serverRpc'
import { NATIVE_EVM, isSolana } from '@/lib/skills/tokens'

const GOPLUS = 'https://api.gopluslabs.io/api/v1'
const FETCH_TIMEOUT_MS = 6000
// Token code and owners change rarely; five minutes keeps repeat checks inside GoPlus's free quota
const CACHE_TTL_MS = 5 * 60_000
const MAX_CACHE_ENTRIES = 1000

const GOPLUS_EVM_CHAINS = new Set([1, 56, 137, 143, 1868, 4663, 8453, 42161, 43114])
const EIP1967_IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc'
const DEAD_OWNERS = new Set(['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead'])
// Selectors a basic check looks for in bytecode when GoPlus has nothing to say
const RISKY_SELECTORS = {
  '40c10f19': { id: 'mint_function', severity: 'medium', label: 'Has a mint function' },
  '8456cb59': { id: 'pause_function', severity: 'medium', label: 'Transfers can be paused' },
  f9f92be4: { id: 'blacklist_function', severity: 'medium', label: 'Has a blacklist function' },
}

const PENALTY = { high: 40, medium: 15, info: 0 }

const cache = new Map()

// --- Scoring ---

const flag = (id, severity, label) => ({ id, severity, label })
const on = (value) => value === '1' || value === 1
const percent = (fraction) => `${Math.round(fraction * 1000) / 10}%`

/** Flags from a GoPlus EVM token record. Exported for tests. */
export const evmFlagsFromGoPlus = (record) => {
  const flags = []
  if (on(record.is_honeypot)) flags.push(flag('honeypot', 'high', 'Cannot be sold (honeypot)'))
  if (on(record.cannot_buy)) flags.push(flag('cannot_buy', 'high', 'Cannot be bought'))
  if (on(record.cannot_sell_all)) flags.push(flag('cannot_sell_all', 'medium', 'Holders cannot sell their whole balance'))
  if (on(record.hidden_owner)) flags.push(flag('hidden_owner', 'high', 'Has a hidden owner'))
  if (on(record.can_take_back_ownership)) flags.push(flag('reclaim_ownership', 'high', 'Ownership can be taken back after renouncing'))
  if (on(record.owner_change_balance)) flags.push(flag('owner_change_balance', 'high', 'Owner can change balances'))
  if (on(record.selfdestruct)) flags.push(flag('selfdestruct', 'high', 'Contract can self-destruct'))
  if (record.is_open_source === '0') flags.push(flag('closed_source', 'high', 'Source code is not verified'))
  if (on(record.is_mintable)) flags.push(flag('mintable', 'medium', 'Supply can be minted'))
  if (on(record.is_blacklisted)) flags.push(flag('blacklist', 'medium', 'Owner can blacklist wallets'))
  if (on(record.transfer_pausable)) flags.push(flag('pausable', 'medium', 'Transfers can be paused'))
  if (on(record.slippage_modifiable) || on(record.personal_slippage_modifiable)) flags.push(flag('tax_modifiable', 'medium', 'Tax can be changed by the owner'))
  if (on(record.trading_cooldown)) flags.push(flag('cooldown', 'medium', 'Trading cooldown between trades'))
  if (on(record.external_call)) flags.push(flag('external_call', 'medium', 'Calls external contracts on transfer'))
  if (on(record.is_proxy)) flags.push(flag('proxy', 'medium', 'Upgradeable: code can change'))
  for (const [side, raw] of [['buy', record.buy_tax], ['sell', record.sell_tax]]) {
    const tax = Number(raw)
    if (raw === undefined || raw === '' || !Number.isFinite(tax) || tax <= 0) continue
    flags.push(flag(`${side}_tax`, tax >= 0.1 ? 'high' : tax >= 0.01 ? 'medium' : 'info', `${side === 'buy' ? 'Buy' : 'Sell'} tax ${percent(tax)}`))
  }
  // Concentration among people, not pools and lockers: those are contracts or marked locked
  const topPeople = (record.holders ?? []).filter((holder) => !on(holder.is_contract) && !on(holder.is_locked))
  const share = topPeople.reduce((sum, holder) => sum + (Number(holder.percent) || 0), 0)
  if (share >= 0.5) flags.push(flag('concentrated', 'medium', `Top wallets hold ${percent(share)}`))
  if (on(record.trust_list)) flags.push(flag('trusted', 'info', 'On GoPlus’s trusted list'))
  return flags
}

/** Flags from a GoPlus Solana token record. Exported for tests. */
export const solanaFlagsFromGoPlus = (record) => {
  const flags = []
  if (on(record.freezable?.status)) flags.push(flag('freezable', 'high', 'Accounts can be frozen'))
  if (on(record.closable?.status)) flags.push(flag('closable', 'high', 'Mint can be closed'))
  if (on(record.balance_mutable_authority?.status)) flags.push(flag('balance_mutable', 'high', 'An authority can change balances'))
  if (on(record.non_transferable)) flags.push(flag('non_transferable', 'high', 'Token cannot be transferred'))
  if (on(record.mintable?.status)) flags.push(flag('mintable', 'medium', 'Supply can be minted'))
  if ((record.transfer_hook ?? []).length > 0) flags.push(flag('transfer_hook', 'medium', 'Runs a hook on every transfer'))
  if (on(record.transfer_fee_upgradable?.status)) flags.push(flag('fee_upgradable', 'medium', 'Transfer fee can be changed'))
  const feeBps = Number(record.transfer_fee?.current_fee_rate?.fee_rate)
  if (Number.isFinite(feeBps) && feeBps > 0) flags.push(flag('transfer_fee', feeBps >= 1000 ? 'high' : 'medium', `Transfer fee ${feeBps / 100}%`))
  if (on(record.metadata_mutable?.status)) flags.push(flag('metadata_mutable', 'info', 'Name and image can be changed'))
  if (on(record.trusted_token)) flags.push(flag('trusted', 'info', 'On GoPlus’s trusted list'))
  return flags
}

/**
 * Score and risk from flags. Exported for tests.
 * @param {{severity: string}[]} flags
 * @param {'full'|'basic'} coverage
 * @returns {{score: number, risk: 'low'|'medium'|'high'|'unknown'}}
 */
export const scoreFlags = (flags, coverage) => {
  const score = Math.max(0, Math.min(100, 100 - flags.reduce((sum, entry) => sum + (PENALTY[entry.severity] ?? 0), 0)))
  const risk = flags.some((entry) => entry.severity === 'high') ? 'high' : score < 70 ? 'medium' : coverage === 'basic' ? 'unknown' : 'low'
  return { score, risk }
}

// --- Sources ---

const goplus = async (path) => {
  try {
    const headers = { Accept: 'application/json' }
    if (process.env.GOPLUS_ACCESS_TOKEN) headers.Authorization = process.env.GOPLUS_ACCESS_TOKEN
    const response = await fetch(`${GOPLUS}${path}`, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!response.ok) return null
    const body = await response.json()
    if (body?.code !== 1 || !body.result) return null
    const record = Object.values(body.result)[0]
    return record && Object.keys(record).length > 0 ? record : null
  } catch {
    return null
  }
}

/** Code, proxy slot, owner() and, when asked, risky selectors in the bytecode. */
const onchainChecks = async (chainId, token, withSelectors) =>
  withServerProvider(chainId, async (provider) => {
    const [code, implementationSlot, owner] = await Promise.all([
      provider.getCode(token),
      provider.getStorage(token, EIP1967_IMPLEMENTATION_SLOT).catch(() => null),
      new ethers.Contract(token, ['function owner() view returns (address)'], provider).owner().catch(() => null),
    ])
    const flags = []
    if (!code || code === '0x') return { flags: [flag('not_contract', 'high', 'No contract at this address')], owner: null, proxy: false }

    const proxy = Boolean(implementationSlot && BigInt(implementationSlot) !== 0n)
    if (proxy && withSelectors) flags.push(flag('proxy', 'medium', 'Upgradeable: code can change'))
    if (owner && DEAD_OWNERS.has(owner.toLowerCase())) flags.push(flag('renounced', 'info', 'Ownership renounced'))
    if (withSelectors) {
      const body = code.toLowerCase()
      for (const [selector, risky] of Object.entries(RISKY_SELECTORS)) if (body.includes(`63${selector}`)) flags.push(flag(risky.id, risky.severity, risky.label))
    }
    return { flags, owner: owner && !DEAD_OWNERS.has(owner.toLowerCase()) ? owner : null, proxy }
  })

// --- Logic ---

/**
 * Risk answer for one token.
 * @param {number} chainId
 * @param {string} token As parsed by lib/skills/input parseToken (never the native placeholder).
 * @returns {Promise<object>} Throws only when no source could be read at all.
 */
export const readTokenSecurity = async (chainId, token) => {
  const cacheKey = `${chainId}:${token}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value

  let value
  if (isSolana(chainId)) {
    const record = await goplus(`/solana/token_security?contract_addresses=${token}`)
    if (!record) throw Object.assign(new Error('No security data for this mint yet'), { status: 404 })
    const flags = solanaFlagsFromGoPlus(record)
    value = {
      chainId,
      token,
      coverage: 'full',
      ...scoreFlags(flags, 'full'),
      flags,
      tax: null,
      holders: Number(record.holder_count) || null,
      owner: null,
      proxy: false,
      sources: ['goplus'],
    }
  } else {
    const record = GOPLUS_EVM_CHAINS.has(chainId) ? await goplus(`/token_security/${chainId}?contract_addresses=${token.toLowerCase()}`) : null
    const chain = await onchainChecks(chainId, token, !record).catch(() => null)
    if (!record && !chain) throw new Error('No security source answered')

    const coverage = record ? 'full' : 'basic'
    const flags = [...(record ? evmFlagsFromGoPlus(record) : []), ...(chain?.flags ?? [])]
    const tax = record && (record.buy_tax !== undefined || record.sell_tax !== undefined) ? { buy: Number(record.buy_tax) || 0, sell: Number(record.sell_tax) || 0 } : null
    value = {
      chainId,
      token,
      coverage,
      ...scoreFlags(flags, coverage),
      flags,
      tax,
      holders: record ? Number(record.holder_count) || null : null,
      owner: chain?.owner ?? (record?.owner_address || null),
      // Either source may see it: the slot check misses older proxy patterns (Base USDC), GoPlus misses new tokens
      proxy: Boolean(chain?.proxy) || on(record?.is_proxy),
      sources: [record && 'goplus', chain && 'onchain'].filter(Boolean),
    }
  }

  if (cache.size >= MAX_CACHE_ENTRIES) cache.clear()
  cache.set(cacheKey, { at: Date.now(), value })
  return value
}

/** Whether a token can be screened at all: the gas token has no contract to inspect. */
export const isScreenable = (token) => token !== NATIVE_EVM
