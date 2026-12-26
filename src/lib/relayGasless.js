/**
 * @file lib/relayGasless.js
 * @description Trial gasless path for the actions we sponsor: creating content (posts,
 * replies, quotes, reposts), editing it, deleting it (un-repost included), liking and
 * unliking, opening and voting on polls, plus turning the in-app wallet (session key) on and off. Instead of prompting for a transaction, the app signs an ERC-2771 ForwardRequest
 * and posts it to /api/v1/relay, where our relayer pays the gas. Deliberately self-contained:
 * the experiment reverts by deleting this file plus its call sites in components/NewPost.jsx,
 * components/Post.jsx, components/ui/Like.jsx, components/ui/Repost.jsx, hooks/useBatchLike.js,
 * the article owner actions and the settings toggle.
 *
 * Two signer paths, both ending in a plain ECDSA signature because OZ's ERC2771Forwarder
 * recovers with ECDSA and nothing else:
 *   1. Active session key — the burner signs and Hup._resolveActor maps it back to the
 *      owner through userSessions. This is the only path that works for Universal
 *      Profiles, since a contract account can never be `from` on the forwarder.
 *   2. No session — the connected wallet signs for itself. EOAs only.
 * Anything outside those two cases throws RELAY_UNSUPPORTED so the caller can fall back to
 * the basket or an ordinary transaction.
 */

import { ethers } from 'ethers'
import { getConnection, switchChain } from 'wagmi/actions'
import hupAbi from '@/abi/post.json'
import pollsAbi from '@/abis/HupPolls.json'
import { CONTRACTS } from '@/config/contracts'
import { config } from '@/config/wagmi'
import { formatWait, gaslessBucketFor, gaslessPolicyFor, isGaslessChainId } from '@/config/gasless'
import { BURNER_FIELDS, burnerOwner, readBurner } from '@/lib/burnerStorage'
import { isSocialAction, openSocialSigner } from '@/lib/rememberedSession'
import { ensureVaultUnlocked, getBurnerSignerSilent, isSessionActive } from '@/lib/burnerSession'
import { createRelaySubmissionQueue, retryRelayNonce } from './relaySubmission.mjs'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''

export const localStorageGaslessKey = `${prefix}gasless_enabled`

// Trial default for users who never touched the toggle. Flip to false to park the
// experiment for everyone without editing any call site.
export const GASLESS_DEFAULT = true

// Forwarder overhead plus the call itself: `create` stores a struct and a CID string;
// `batchLike` scales with the basket, dominated by one cold storage slot per liked post.
// Values are a bigint or a function of the call args. The relay route adds its own headroom
// for the outer transaction, and unused gas is never charged — these only need to be safe
// ceilings, not estimates.
const RELAY_GAS = {
  create: 600000n,
  update: 300000n, // Rewrites one metadata string plus two flags; no feed or counter writes
  // Clears the metadata string, sets the deleted flag and decrements at most one parent counter
  deleteContent: 200000n,
  batchLike: (args) => 150000n + 45000n * BigInt(args?.[1]?.length || 1),
  unlike: 150000n,
  // A ballot is two cold slots (the voter's choice and that option's counter) plus the poll's
  // own packed row. Headroom above that covers a gated poll, which also pays for up to three
  // gas-capped requirement reads and a Merkle proof before it writes anything.
  vote: 300000n,
  // The poll row plus its CID string, and for a gated poll up to three requirement entries,
  // a balanceOf probe per asset gate and the allowlist root
  createPoll: 500000n,
  // One Session struct (two slots) and an event; revoke clears the same two slots
  authorizeSession: 200000n,
  revokeSession: 120000n,
}

// Sponsored actions are fire-and-forget, so a request has no reason to stay signable for long
const RELAY_DEADLINE_SECONDS = 300

const FORWARD_REQUEST_TYPES = {
  ForwardRequest: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'gas', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint48' },
    { name: 'data', type: 'bytes' },
  ],
}

// An EIP-7702 upgraded EOA (MetaMask Smart Account) still signs with its own key, so the forwarder accepts it
const EIP7702_DESIGNATOR = '0xef0100'

const isContractAccountCode = (code) => Boolean(code) && code !== '0x' && !code.toLowerCase().startsWith(EIP7702_DESIGNATOR)

const unsupported = (message, code = 'RELAY_UNSUPPORTED') => {
  const error = new Error(message)
  error.code = code
  return error
}

// A cooldown is a deliberate answer, not a relay failure — callers surface it instead of
// quietly falling back to a path that charges the user.
const throttled = (retryAfter) => {
  const error = new Error(`Slow down — you can do that again in ${formatWait(retryAfter)}.`)
  error.code = 'RELAY_COOLDOWN'
  error.retryAfter = retryAfter
  return error
}

// Local mirror of the server's throttle, so an early tap costs no round trip. Holds the epoch
// ms the account is free again, set from our own cooldown after a success and from the
// server's Retry-After when it turns one down.
const waitKey = (bucket, chainId, owner) => `${prefix}gasless_wait_${bucket}_${chainId}_${owner.toLowerCase()}`

const remainingCooldown = (bucket, chainId, owner) => {
  if (typeof window === 'undefined') return 0

  const blockedUntil = Number(localStorage.getItem(waitKey(bucket, chainId, owner))) || 0
  const remaining = blockedUntil - Date.now()
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0
}

const holdUntil = (bucket, chainId, owner, ms) => {
  if (typeof window === 'undefined') return
  localStorage.setItem(waitKey(bucket, chainId, owner), String(Date.now() + ms))
}

/**
 * True when the chain is on the sponsored list (NEXT_PUBLIC_GASLESS_CHAINS, the single place
 * that list lives) and has both a forwarder and a Hup contract configured. A listed chain
 * still has to trust the forwarder onchain and the relayer still needs funding there.
 */
export const isGaslessChain = (networkId) => {
  if (!isGaslessChainId(networkId)) return false

  const contracts = CONTRACTS[`chain${Number(networkId)}`]
  return Boolean(hupForwarderFor(contracts).address && contracts?.hup)
}

/**
 * The forwarder the Hup contract itself trusts. Most chains use one forwarder for
 * everything, but where Hup was deployed against its own (LUKSO, Monad) the chat forwarder
 * in `forwarder` is a different contract that Hup will refuse.
 */
export const hupForwarderFor = (contracts) => ({
  address: contracts?.hupForwarder ?? contracts?.forwarder ?? null,
  name: contracts?.hupForwarder ? (contracts?.hupForwarderName ?? 'HupForwarder') : (contracts?.forwarderName ?? 'HupForwarder'),
})

/** Reads the user's stored preference, falling back to the trial default. */
export const readGaslessPreference = () => {
  if (typeof window === 'undefined') return GASLESS_DEFAULT

  const stored = localStorage.getItem(localStorageGaslessKey)
  return stored === null ? GASLESS_DEFAULT : stored === 'true'
}

/** Preference plus chain support — the single check call sites make. */
export const isGaslessEnabled = (networkId) => {
  if (typeof window === 'undefined') return false
  return isGaslessChain(networkId) && readGaslessPreference()
}

/**
 * Forwarders to try for a sponsored call, most likely first. Hup is deployed against
 * `hupForwarder` where a chain has one, so that is its only candidate. An extension is
 * deployed trusting whichever forwarder its deployer passed — polls on LUKSO or Monad could
 * legitimately be behind either — so both are offered and the contract itself decides,
 * through the trust read below. Deduplicated because on most chains the two are the same.
 */
const forwarderCandidatesFor = (contracts, contract) => {
  const hupChoice = hupForwarderFor(contracts)
  if (contract === 'hup') return hupChoice.address ? [hupChoice] : []

  const chatChoice = { address: contracts?.forwarder ?? null, name: contracts?.forwarderName ?? 'HupForwarder' }
  const unique = new Map()
  for (const candidate of [hupChoice, chatChoice]) {
    if (candidate.address) unique.set(candidate.address.toLowerCase(), candidate)
  }

  return [...unique.values()]
}

/**
 * Whether a sponsored contract actually trusts a forwarder, cached per (chain, target,
 * forwarder).
 *
 * Listing a chain in the env and deploying a forwarder is not enough — until an admin calls
 * setTrustedForwarder the forwarder refuses with ERC2771UntrustfulTarget, and the app would
 * discover that only after asking the user to sign. That costs a signature prompt followed
 * by a transaction prompt for the same post, which reads like the app is broken. One cheap
 * read up front turns that into a single, ordinary transaction.
 *
 * Only a definite answer is cached: a failed read stays unknown so a flaky RPC does not
 * disable the trial for the rest of the session.
 */
const forwarderTrust = new Map()

const TRUSTED_FORWARDER_ABI = [
  {
    inputs: [{ internalType: 'address', name: 'forwarder', type: 'address' }],
    name: 'isTrustedForwarder',
    outputs: [{ internalType: 'bool', name: '', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
]

const chainTrustsForwarder = async (publicClient, chainId, targetAddress, forwarderAddress) => {
  // Keyed by target and forwarder as well as chain: each sponsored contract registers
  // forwarders separately, so a chain whose Hup trusts one says nothing about its polls
  // contract, and a target refusing one forwarder says nothing about the other
  const cacheKey = `${chainId}:${String(targetAddress).toLowerCase()}:${String(forwarderAddress).toLowerCase()}`
  if (forwarderTrust.has(cacheKey)) return forwarderTrust.get(cacheKey)

  try {
    const trusted = Boolean(
      await publicClient.readContract({
        address: targetAddress,
        abi: TRUSTED_FORWARDER_ABI,
        functionName: 'isTrustedForwarder',
        args: [forwarderAddress],
      }),
    )

    forwarderTrust.set(cacheKey, trusted)
    return trusted
  } catch (err) {
    console.warn('Could not read forwarder trust:', err.message)
    return false
  }
}

// The first candidate the target trusts, or null when it trusts none of them
const trustedForwarderFor = async (publicClient, chainId, targetAddress, candidates) => {
  for (const candidate of candidates) {
    if (await chainTrustsForwarder(publicClient, chainId, targetAddress, candidate.address)) return candidate
  }

  return null
}

/**
 * Seconds the account must wait before the relayer sponsors `functionName` again, or 0 when
 * it is free to go. Call sites use this to bail before any expensive work (an IPFS pin, an
 * optimistic update) rather than discovering the cooldown at the end of the flow. Pass the
 * call's `args` when it matters for bucketing — a repost `create` throttles separately from
 * a post `create`.
 */
export const gaslessCooldown = (functionName, networkId, owner, args) => {
  const bucket = gaslessBucketFor(functionName, args)
  if (!bucket || !owner || !isGaslessEnabled(networkId)) return 0

  return remainingCooldown(bucket, Number(networkId), owner)
}

const NONCES_ABI = [
  {
    inputs: [{ internalType: 'address', name: 'owner', type: 'address' }],
    name: 'nonces',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
]

/** The forwarder's next nonce for `from`. */
export const readForwarderNonce = async (publicClient, forwarderAddress, from) =>
  BigInt(await publicClient.readContract({ address: forwarderAddress, abi: NONCES_ABI, functionName: 'nonces', args: [from] }))

/**
 * Signs `functionName(...args)` against a sponsored contract as a ForwardRequest, without
 * sending it. relayHupAction hands the result to the relayer straight away; a scheduled post
 * stores it so the relayer can send it when the time comes (see lib/scheduledPosts.js).
 *
 * @param {Object} params
 * @param {Object} params.chain Viem chain object for the target network (RPC + id).
 * @param {Object} params.publicClient Viem client on that same chain.
 * @param {string} params.owner Connected wallet — the account the action is attributed to.
 * @param {string} params.functionName Function to relay (create / update / deleteContent / batchLike / unlike / vote / createPoll).
 * @param {Array} params.args Arguments for that function, owner-first as Hup expects.
 * @param {Function} [params.signTypedDataAsync] wagmi signer, used when no session exists.
 * @param {boolean} [params.useSessionKey] Sign with the burner instead of the wallet.
 * @param {import('ethers').Wallet} [params.localSigner] Sign with this key instead — a hosted
 *   agent's wallet, which is its own `owner` and never touches the connected wallet.
 * @param {'hup'|'polls'} [params.contract] Which sponsored contract to target. Extensions ride
 *   the same forwarder and the same relay route; only the address and ABI differ.
 * @param {number} [params.deadline] Unix seconds the request stays valid until; a few minutes by default.
 * @param {(from: string, forwarderAddress: string) => Promise<bigint>} [params.nonceFor] Picks the
 *   nonce to sign with once the signer is known; the signer's current forwarder nonce by default.
 * @returns {Promise<{request: Object, signature: string, forwarderAddress: string, forwarderName: string, chainId: number, from: string, bucket: string}>}
 */
export const signHupForwardRequest = async ({
  chain,
  publicClient,
  owner,
  functionName,
  args,
  signTypedDataAsync,
  useSessionKey = false,
  localSigner = null,
  contract = 'hup',
  deadline = null,
  nonceFor = null,
}) => {
  const chainId = Number(chain?.id)
  const contracts = CONTRACTS[`chain${chainId}`]
  const candidates = forwarderCandidatesFor(contracts, contract)
  const targetAbi = contract === 'polls' ? pollsAbi : hupAbi
  const targetAddress = contracts?.[contract]
  const gasEntry = RELAY_GAS[functionName]
  const gas = typeof gasEntry === 'function' ? gasEntry(args) : gasEntry
  const bucket = gaslessBucketFor(functionName, args)

  if (!chainId || candidates.length === 0 || !targetAddress) throw unsupported('Relay is not configured for this network')
  if (!publicClient || !owner) throw unsupported('Relay needs a connected wallet')
  if (!gas || !bucket) throw unsupported(`${functionName} is not a sponsored action`)

  // Checked before the signature prompt: a chain whose contract has not been pointed at a
  // forwarder yet should not open the wallet
  const forwarder = await trustedForwarderFor(publicClient, chainId, targetAddress, candidates)
  if (!forwarder) throw unsupported('This network does not trust the relayer forwarder yet')
  const { address: forwarderAddress, name: forwarderName } = forwarder

  const data = new ethers.Interface(targetAbi).encodeFunctionData(functionName, args)

  let from = null
  let sign = null

  if (localSigner) {
    // A key held in this tab signs for itself, like the session key, with no wallet prompt
    from = localSigner.address
    sign = (domain, message) => localSigner.signTypedData(domain, FORWARD_REQUEST_TYPES, message)
  } else if (useSessionKey) {
    const burnerAddress = readBurner(BURNER_FIELDS.address)
    if (!burnerAddress || owner?.toLowerCase() !== burnerOwner()) throw unsupported('Session wallet changed')
    from = burnerAddress
    sign = async (domain, message) => {
      // Resolve only after the nonce lookup. Never restore a general-purpose
      // wallet from the browser's social signing preference.
      let burner
      try {
        burner = getBurnerSignerSilent(chain)
      } catch (err) {
        if (err.code !== 'VAULT_LOCKED' || !isSocialAction(contract, functionName)) throw unsupported(err.message)
        const session = { owner, chainId, burnerAddress }
        burner = await openSocialSigner(session, contract, functionName)
        if (!burner) {
          const live = await isSessionActive({ userAddress: owner, publicClient })
          if (!live.active || owner.toLowerCase() !== burnerOwner() || live.burnerAddress.toLowerCase() !== burnerAddress.toLowerCase()) {
            throw unsupported('Session wallet changed')
          }
          await ensureVaultUnlocked({
            reason: 'Signing this gasless action',
            socialSession: { ...session, expiresAt: live.expiresAt },
          })
          burner = getBurnerSignerSilent(chain)
        }
      }
      const isSameOwner = owner.toLowerCase() === burnerOwner()
      if (isSameOwner && readBurner(BURNER_FIELDS.address) !== burnerAddress) throw unsupported('Session wallet changed', 'RELAY_SIGNER_CHANGED')
      if (!isSameOwner || burner.address.toLowerCase() !== burnerAddress.toLowerCase()) throw unsupported('Unlock your in-app wallet to continue.')
      return burner.signTypedData(domain, FORWARD_REQUEST_TYPES, message)
    }
  } else {
    if (typeof signTypedDataAsync !== 'function') throw unsupported('No signer available for the relay')

    // Universal Profiles and other contract accounts cannot be `from`: the forwarder
    // ECDSA-recovers the signer, which never matches a contract address. They reach the
    // relay through the session-key path above instead. Nothing is signed or sent yet, so
    // callers may hand the action to the wallet as an ordinary transaction.
    const code = await publicClient.getCode({ address: owner }).catch(() => null)
    if (isContractAccountCode(code)) throw unsupported('Smart account wallets need an active session key for gasless actions', 'RELAY_NEEDS_SESSION')

    // Wallets refuse typed data whose domain chainId is not their active chain — MetaMask
    // answers with a bare -32603 "internal error" — so the wallet follows the request's chain
    // first. The session path signs locally and never needs this.
    if (getConnection(config).chainId !== chainId) await switchChain(config, { chainId })

    from = owner
    sign = (domain, message) =>
      signTypedDataAsync({
        domain,
        types: FORWARD_REQUEST_TYPES,
        primaryType: 'ForwardRequest',
        message,
      })
  }

  const nonce = nonceFor ? await nonceFor(from, forwarderAddress) : await readForwarderNonce(publicClient, forwarderAddress, from)

  const domain = {
    name: forwarderName,
    version: '1',
    chainId,
    verifyingContract: forwarderAddress,
  }

  const message = {
    from,
    to: targetAddress,
    value: 0n,
    gas,
    nonce: BigInt(nonce),
    deadline: deadline ?? Math.floor(Date.now() / 1000) + RELAY_DEADLINE_SECONDS,
    data,
  }

  const signature = await sign(domain, message)

  return { request: message, signature, forwarderAddress, forwarderName, chainId, from, bucket }
}

/**
 * Signs `functionName(...args)` against the chain's Hup contract as a ForwardRequest and
 * hands it to the relayer.
 *
 * @param {Object} params
 * @param {Object} params.chain Viem chain object for the target network (RPC + id).
 * @param {Object} params.publicClient Viem client on that same chain.
 * @param {string} params.owner Connected wallet — the account the action is attributed to.
 * @param {string} params.functionName Hup function to relay (create / update / deleteContent / batchLike / unlike).
 * @param {Array} params.args Arguments for that function, owner-first as Hup expects.
 * @param {Function} [params.signTypedDataAsync] wagmi signer, used when no session exists.
 * @param {boolean} [params.useSessionKey] Sign with the burner instead of the wallet.
 * @param {'hup'|'polls'} [params.contract] Which sponsored contract to target. Extensions ride
 *   the same forwarder and the same relay route; only the address and ABI differ.
 * @returns {Promise<string>} Relayed transaction hash.
 */
const submitRelayAction = async ({
  chain,
  publicClient,
  owner,
  functionName,
  args,
  signTypedDataAsync,
  useSessionKey = false,
  localSigner = null,
  contract = 'hup',
}) => {
  const chainId = Number(chain?.id)
  const rpcUrl = chain?.rpcUrls?.default?.http?.[0]
  const bucket = gaslessBucketFor(functionName, args)

  if (!chainId || !rpcUrl) throw unsupported('Relay is not configured for this network')
  if (!owner) throw unsupported('Relay needs a connected wallet')
  if (!bucket) throw unsupported(`${functionName} is not a sponsored action`)

  // Checked before the signature prompt: a too-early tap should not open the wallet
  const waiting = remainingCooldown(bucket, chainId, owner)
  if (waiting > 0) throw throttled(waiting)

  const { request: message, signature, forwarderAddress, forwarderName } = await signHupForwardRequest({
    chain,
    publicClient,
    owner,
    functionName,
    args,
    signTypedDataAsync,
    useSessionKey,
    localSigner,
    contract,
  })

  const res = await fetch('/api/v1/relay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request: message, signature, rpcUrl, forwarderAddress, chainId, forwarderName }, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value,
    ),
  })

  const payload = await res.json().catch(() => ({}))

  // The server is authoritative on throttling — mirror its answer so the next tap
  // short-circuits locally instead of making the round trip again
  if (res.status === 429) {
    const retryAfter = Number(payload?.retryAfter) || Math.ceil(gaslessPolicyFor(bucket).cooldownMs / 1000)
    holdUntil(bucket, chainId, owner, retryAfter * 1000)
    throw throttled(retryAfter)
  }

  if (!res.ok || !payload?.success) {
    const error = new Error(payload?.error || 'Relay failed')
    error.code = payload?.code || 'RELAY_UNAVAILABLE'
    throw error
  }

  holdUntil(bucket, chainId, owner, gaslessPolicyFor(bucket).cooldownMs)

  // Keep the signer locked until the forwarder nonce advances onchain.
  try {
    const receipt = await publicClient.waitForTransactionReceipt({ hash: payload.txHash })
    if (receipt.status !== 'success') throw new Error('Relayed transaction reverted')
  } catch (cause) {
    const error = new Error('Relay submitted the transaction but could not confirm success. Check its status before retrying.', { cause })
    error.code = 'RELAY_SUBMITTED'
    error.txHash = payload.txHash
    throw error
  }

  return payload.txHash
}

const enqueueRelaySubmission = createRelaySubmissionQueue()

/** Share a nonce queue across actions; Web Locks also coordinate same-origin tabs. */
export const relayHupAction = (params) => {
  // Queue by the public address. Resolve the signer only when the queue runs,
  // so forgetting this browser also applies to requests still waiting.
  const signer = params.localSigner?.address ?? (params.useSessionKey ? readBurner(BURNER_FIELDS.address) : params.owner)
  if (!signer) return Promise.reject(unsupported('No signer available for the relay'))
  const key = `hup-relay:${Number(params.chain?.id)}:${String(signer).toLowerCase()}`
  const sending = enqueueRelaySubmission(key, () => {
    // Keys held in this tab re-sign without a prompt, so a rejected nonce may be retried for them
    const send = () => retryRelayNonce(() => submitRelayAction(params), params.useSessionKey || Boolean(params.localSigner))
    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      return navigator.locks.request(key, send)
    }
    return send()
  })
  return sending.catch(async (error) => {
    if (error.code !== 'RELAY_SIGNER_CHANGED') throw error
    // The in-app wallet was replaced, from another tab, while its password was asked for. Nothing is
    // signed yet, so the new one takes over, in its own queue, if it may act on this network.
    const live = await isSessionActive({ userAddress: params.owner, publicClient: params.publicClient }).catch(() => null)
    if (!live?.active) throw error
    return relayHupAction(params)
  })
}
