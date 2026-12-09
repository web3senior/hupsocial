import { ethers } from 'ethers'
import { NextResponse } from 'next/server'
import forwarderAbi from '../../../../abis/Forwarder.json'
import hupAbi from '../../../../abi/post.json'
import pollsAbi from '../../../../abis/HupPolls.json'
import { CONTRACTS } from '../../../../config/contracts'
import { GASLESS_BUCKETS, GASLESS_POLL_BUCKETS, formatWait, gaslessBucketFor, gaslessPolicyFor, isGaslessChainId } from '../../../../config/gasless'
import { forgetServerRpc, getServerProvider, isTransportError } from '../../../../lib/serverRpc'
import { enqueueRelayerSend, relayerFees, relayerWallet } from '../../../../lib/relayerSend'

// --- Relay policy ---
// The relayer's key pays for everything that lands here, so a request may only target one of
// the contracts we actually sponsor on that chain: Hup and HupPolls. Everything else
// in config/contracts.js (HupCommunity, HupTipper, the LSP26 registry, …) is refused outright
// — a forwarder executes against whatever target the request names, so this list is the whole
// defence. The Hup contract is narrowed further to the sponsored selectors in
// config/gasless.js — `create`, `update`, `deleteContent`, `batchLike`, `unlike` and the
// in-app wallet's `authorizeSession` / `revokeSession` only,
// since it also carries paid, owner-only and admin functions that must never run on our key.
// Unlike and delete each have their own small window, which is what caps toggle farming:
// every like→unlike→like and repost→un-repost→repost cycle spends one sponsored call from
// those buckets, so cycles stop at their max.
const hupInterface = new ethers.Interface(hupAbi)
const pollsInterface = new ethers.Interface(pollsAbi)

const SPONSORED_SELECTORS = new Map(
  Object.entries(GASLESS_BUCKETS).map(([name, bucket]) => [hupInterface.getFunction(name).selector, bucket]),
)

// The polls contract gets its own narrow list for the same reason Hup does: it also carries
// createPoll (which writes a CID to storage) and admin functions, and only the ballot is a tap
// the trial exists to make free.
const POLL_SELECTORS = new Map(
  Object.entries(GASLESS_POLL_BUCKETS).map(([name, bucket]) => [pollsInterface.getFunction(name).selector, bucket]),
)

// The relayer sends `execute` to whatever forwarder the caller names, so that address has to
// be one of ours too — otherwise a crafted request points us at an arbitrary contract and we
// pay the gas for whatever it does. A chain can have two: the shared `forwarder` and, where Hup
// was deployed against its own, `hupForwarder`.
const isConfiguredForwarder = (chainId, forwarderAddress) => {
  const contracts = CONTRACTS[`chain${chainId}`]
  if (!contracts || !forwarderAddress) return false

  const target = forwarderAddress.toLowerCase()
  return [contracts.forwarder, contracts.hupForwarder].filter(Boolean).some((address) => address.toLowerCase() === target)
}

// Returns the rate-limit bucket a request belongs to, or null when we will not pay for it.
const sponsoredBucket = (chainId, to, data) => {
  const contracts = CONTRACTS[`chain${chainId}`]
  if (!contracts || !to) return null

  const target = to.toLowerCase()
  const isTarget = (address) => Boolean(address) && target === address.toLowerCase()

  if (isTarget(contracts.hup)) {
    const bucket = SPONSORED_SELECTORS.get((data || '').slice(0, 10).toLowerCase()) ?? null
    if (bucket !== 'create') return bucket

    // A repost rides the create selector (ContentType.Repost, empty metadata), so the
    // bucket splits on the decoded type argument — same resolver the client uses.
    // Calldata that carries create's selector but will not decode is refused outright
    // rather than carried to simulation on our key.
    try {
      return gaslessBucketFor('create', hupInterface.decodeFunctionData('create', data))
    } catch {
      return null
    }
  }

  // Polls are narrowed the same way Hup is: only the ballot is a tap the trial makes free
  if (isTarget(contracts.polls)) {
    return POLL_SELECTORS.get((data || '').slice(0, 10).toLowerCase()) ?? null
  }

  return null
}

// --- Throttle ---
// In-memory and per-instance on purpose: a spend brake for the gasless trial, not a security
// boundary. Serverless instances each keep their own window. Limits live in config/gasless.js
// so the client can pre-check against the same numbers.
const relayHits = new Map()

/* Ceiling on the gas a caller may ask the relayer to put up. The biggest sponsored call is a full
   batchLike, sized in lib/relayGasless.js as 150k + 45k per liked post. */
const MAX_RELAY_GAS = 3_000_000n

const throttleKey = (bucket, chainId, from) => `${bucket}:${chainId}:${from.toLowerCase()}`

// Live hits for a key, pruned to the policy window.
const recentHits = (bucket, chainId, from) => {
  const { windowMs } = gaslessPolicyFor(bucket)
  const key = throttleKey(bucket, chainId, from)
  const now = Date.now()

  // Cheap sweep so a long-lived instance never grows the map without bound
  if (relayHits.size > 5000) {
    for (const [entryKey, stamps] of relayHits) {
      if (stamps.every((stamp) => now - stamp >= windowMs)) relayHits.delete(entryKey)
    }
  }

  const hits = (relayHits.get(key) ?? []).filter((stamp) => now - stamp < windowMs)
  relayHits.set(key, hits)
  return hits
}

// Authoritative check: a cooldown between consecutive calls, plus a ceiling per window.
// Returns how long the caller must wait rather than a bare boolean, so the UI can say it.
const peekThrottle = (bucket, chainId, from) => {
  const { cooldownMs, max } = gaslessPolicyFor(bucket)
  const hits = recentHits(bucket, chainId, from)
  const now = Date.now()

  const last = hits[hits.length - 1]
  if (cooldownMs > 0 && last !== undefined && now - last < cooldownMs) {
    return { allowed: false, retryAfter: Math.ceil((cooldownMs - (now - last)) / 1000) }
  }

  if (hits.length >= max) {
    const { windowMs } = gaslessPolicyFor(bucket)
    return { allowed: false, retryAfter: Math.ceil((windowMs - (now - hits[0])) / 1000) }
  }

  return { allowed: true }
}

// Counted only once the request is actually going out, so a rejected signature or a failed
// simulation never starts someone's cooldown — the clock tracks what we spend, not what we saw.
const recordThrottleHit = (bucket, chainId, from) => {
  recentHits(bucket, chainId, from).push(Date.now())
}

// The EIP-712 name a forwarder was actually deployed with, read from the contract itself.
// Returns null when the call fails, leaving the caller's own error to surface.
const readForwarderDomainName = async (provider, forwarderAddress) => {
  try {
    const iface = new ethers.Interface(['function eip712Domain() view returns (bytes1,string,string,uint256,address,bytes32,uint256[])'])
    const raw = await provider.call({ to: forwarderAddress, data: iface.encodeFunctionData('eip712Domain') })
    const [, name] = iface.decodeFunctionResult('eip712Domain', raw)
    return name || null
  } catch (err) {
    console.warn('RELAY_DOMAIN_READ_FAILED:', err.message)
    return null
  }
}

// Must match the types used in signMetaTransactionSessionMode on the client.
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

// --- LSP25 (agents posting as their owner's Universal Profile) ---
// An agent that is an LSP6 controller of a profile (lib/lsp6.js) signs an executeRelayCall for the
// profile's Key Manager, and we send it. The same policy as the forwarder path applies to what
// the profile ends up calling: LUKSO only, `UP.execute(CALL, Hup, 0, data)` only, and `data` one of
// the sponsored selectors. The Key Manager is read from the profile and must point back at it.
const upExecuteInterface = new ethers.Interface(['function execute(uint256 operationType, address target, uint256 value, bytes data) payable returns (bytes)'])
const keyManagerInterface = new ethers.Interface([
  'function target() view returns (address)',
  'function executeRelayCall(bytes signature, uint256 nonce, uint256 validityTimestamps, bytes payload) payable returns (bytes)',
])
// A sponsored Hup call plus the Key Manager's permission checks and the profile's execute hop
const LSP25_GAS = 900_000n

async function relayLsp25(body) {
  const chainId = Number(body.chainId)
  const contracts = CONTRACTS[`chain${chainId}`]
  if (chainId !== 42 || !contracts?.hup || !isGaslessChainId(chainId)) {
    return NextResponse.json({ error: 'The relayer does not sponsor this network.' }, { status: 403 })
  }

  const { profile, signature, payload } = body
  if (!ethers.isAddress(profile) || !ethers.isHexString(signature) || !ethers.isHexString(payload)) {
    return NextResponse.json({ error: 'Malformed relay call.' }, { status: 400 })
  }

  let nonce
  let validityTimestamps
  let call
  try {
    nonce = BigInt(body.nonce)
    validityTimestamps = BigInt(body.validityTimestamps ?? 0)
    call = upExecuteInterface.decodeFunctionData('execute', payload)
  } catch {
    return NextResponse.json({ error: 'Malformed relay call.' }, { status: 400 })
  }

  const [operationType, target, value, data] = call
  const bucket = operationType === 0n && value === 0n ? sponsoredBucket(chainId, target, data) : null
  // An agent never rotates its owner's session key on our gas: that is the owner's own setup step
  if (!bucket || bucket === 'session' || target.toLowerCase() !== contracts.hup.toLowerCase()) {
    console.error('RELAY_LSP25_REJECTED:', { profile, target, selector: (data || '').slice(0, 10) })
    return NextResponse.json({ error: 'This call is not sponsored by the relayer.' }, { status: 403 })
  }

  const throttle = peekThrottle(bucket, chainId, profile)
  if (!throttle.allowed) {
    return NextResponse.json(
      { error: `Slow down — you can do that again in ${formatWait(throttle.retryAfter)}.`, retryAfter: throttle.retryAfter },
      { status: 429, headers: { 'Retry-After': String(throttle.retryAfter) } },
    )
  }

  const provider = await getServerProvider(chainId)
  if (!provider) return NextResponse.json({ error: 'Could not reach this network right now. Please try again shortly.' }, { status: 503 })

  try {
    const owner = new ethers.Contract(profile, ['function owner() view returns (address)'], provider)
    const keyManagerAddress = await owner.owner()
    const relayer = relayerWallet(provider)
    const keyManager = new ethers.Contract(keyManagerAddress, keyManagerInterface, relayer)

    // A profile names its own Key Manager; one that controls some other account is not this profile's
    if ((await keyManager.target()).toLowerCase() !== profile.toLowerCase()) {
      return NextResponse.json({ error: 'That profile is not controlled by an LSP6 Key Manager.' }, { status: 400 })
    }

    // The Key Manager checks the signature, the nonce and the agent's permissions; a no here costs nothing
    try {
      await keyManager.executeRelayCall.staticCall(signature, nonce, validityTimestamps, payload, { gasLimit: LSP25_GAS })
    } catch (simErr) {
      let reason = simErr.shortMessage || simErr.message || 'unknown revert'
      try {
        reason = hupInterface.parseError(simErr.data)?.name ?? reason
      } catch {}
      console.error('RELAY_LSP25_SIM_FAIL:', reason)
      return NextResponse.json({ error: `Simulation failed: ${reason}` }, { status: 400 })
    }

    const { maxPriorityFeePerGas, maxFeePerGas } = await relayerFees(provider)
    const tx = await enqueueRelayerSend(chainId, async () => {
      const balance = await provider.getBalance(relayer.address, 'pending')
      if (balance < LSP25_GAS * maxFeePerGas) {
        throw Object.assign(new Error('The relayer has insufficient funds for this transaction.'), { code: 'INSUFFICIENT_FUNDS' })
      }
      recordThrottleHit(bucket, chainId, profile)
      return keyManager.executeRelayCall(signature, nonce, validityTimestamps, payload, { gasLimit: LSP25_GAS, maxPriorityFeePerGas, maxFeePerGas })
    })

    return NextResponse.json({ success: true, txHash: tx.hash })
  } catch (error) {
    if (isTransportError(error)) forgetServerRpc(chainId)
    console.error('RELAY_LSP25_ERROR:', error.shortMessage || error.message, error.code)
    const insufficientFunds = error.code === 'INSUFFICIENT_FUNDS'
    return NextResponse.json(
      { error: error.shortMessage || error.message, code: insufficientFunds ? 'RELAY_INSUFFICIENT_FUNDS' : 'RELAY_UNAVAILABLE' },
      { status: insufficientFunds ? 503 : 500 },
    )
  }
}

export async function POST(request) {
  let fullRequest = null
  let provider = null
  let forwarderAddress = null
  // Kept out here so the catch can tell the resolver which chain went bad
  let relayChainId = null

  // Decode a revert error into a human-readable string.
  // Checks forwarder custom errors, then Hup custom errors, then falls back
  // to the ethers short message.  If the error is FailedCall it also simulates the
  // inner EIP-2771 call (appending `from`) to recover the target contract's reason.
  const decodeRevert = async (err) => {
    let msg = err.shortMessage || err.message
    if (err.data) {
      try {
        const decoded = new ethers.Interface(forwarderAbi).parseError(err.data)
        if (decoded) { msg = decoded.name; console.error('RELAY_FWD_REVERT:', decoded.name, decoded.args) }
      } catch {}
      try {
        const decoded = new ethers.Interface(hupAbi).parseError(err.data)
        if (decoded) { msg = decoded.name; console.error('RELAY_INNER_REVERT:', decoded.name, decoded.args) }
      } catch {}
    }
    if (fullRequest && provider && forwarderAddress && (msg === 'FailedCall' || (err.data && err.data !== '0x'))) {
      try {
        const innerData = ethers.concat([ethers.getBytes(fullRequest.data), ethers.getBytes(fullRequest.from)])
        await provider.call({ to: fullRequest.to, from: forwarderAddress, data: innerData })
      } catch (simErr) {
        if (simErr.data) {
          try {
            const decoded = new ethers.Interface(hupAbi).parseError(simErr.data)
            if (decoded) { msg = decoded.name; console.error('RELAY_INNER_REVERT_DECODED:', decoded.name, decoded.args) }
          } catch {}
        }
        if (msg === 'FailedCall') msg = simErr.shortMessage || simErr.message || 'FailedCall'
      }
    }
    return msg
  }

  try {
    const body = await request.json()
    if (body?.kind === 'lsp25') return relayLsp25(body)
    const { request: forwardRequest, signature, forwarderAddress: fwdAddr, chainId: bodyChainId, forwarderName } = body
    forwarderAddress = fwdAddr

    // The chain id now has to come from the body: the endpoint is resolved from it, so there
    // is no provider to ask first. All three call sites already send it.
    const chainId = Number(bodyChainId)
    if (!Number.isInteger(chainId) || chainId <= 0) {
      return NextResponse.json({ error: 'Missing chain id.' }, { status: 400 })
    }

    fullRequest = {
      from: forwardRequest.from,
      to: forwardRequest.to,
      value: BigInt(forwardRequest.value || 0),
      gas: BigInt(forwardRequest.gas),
      nonce: BigInt(forwardRequest.nonce),
      deadline: Number(forwardRequest.deadline),
      data: forwardRequest.data,
      signature: signature,
    }

    /* `gas` and `value` ride in from the caller and both end up on the relayer's own transaction —
       gas as its limit, value as coin it would have to front. The sponsored calls are all small
       writes (lib/relayGasless.js sizes the largest, a full batchLike, well under this ceiling), so
       anything above it is not a Hup action and anything with value attached is not sponsored. */
    if (fullRequest.value !== 0n) {
      return NextResponse.json({ error: 'Sponsored calls cannot carry value.' }, { status: 400 })
    }
    if (!(fullRequest.gas > 0n) || fullRequest.gas > MAX_RELAY_GAS) {
      return NextResponse.json({ error: 'Requested gas is outside the sponsored range.' }, { status: 400 })
    }

    // Spend gates — all of them local, and all of them ahead of any RPC work that could cost
    // us gas.
    const bucket = sponsoredBucket(chainId, fullRequest.to, fullRequest.data)

    if (!bucket) {
      console.error('RELAY_TARGET_REJECTED:', { chainId, to: fullRequest.to, selector: (fullRequest.data || '').slice(0, 10) })
      return NextResponse.json({ error: 'This call is not sponsored by the relayer.' }, { status: 403 })
    }

    // The gasless trial is per-chain, and the client cannot be the one enforcing that — a
    // crafted request would otherwise spend our key on a chain we never opted into (an L1
    // post being the expensive case).
    if (!isGaslessChainId(chainId)) {
      console.error('RELAY_CHAIN_REJECTED:', chainId)
      return NextResponse.json({ error: 'The relayer does not sponsor this network.' }, { status: 403 })
    }

    if (!isConfiguredForwarder(chainId, forwarderAddress)) {
      console.error('RELAY_FORWARDER_REJECTED:', { chainId, forwarderAddress })
      return NextResponse.json({ error: 'Unknown forwarder for this network.' }, { status: 403 })
    }

    const throttle = peekThrottle(bucket, chainId, fullRequest.from)

    if (!throttle.allowed) {
      console.warn('RELAY_THROTTLED:', bucket, fullRequest.from, `${throttle.retryAfter}s`)
      return NextResponse.json(
        { error: `Slow down — you can do that again in ${formatWait(throttle.retryAfter)}.`, retryAfter: throttle.retryAfter },
        { status: 429, headers: { 'Retry-After': String(throttle.retryAfter) } },
      )
    }

    // The endpoint used to come from the request body, and the relayer's provider was built
    // from it — which let a crafted request point our key at a node of the caller's choosing.
    // That node answers getFeeData(), so it would have set the gas price on a transaction we
    // sign and pay for. Resolved from the chain id here instead; body.rpcUrl is ignored.
    relayChainId = chainId
    provider = await getServerProvider(chainId)

    if (!provider) {
      console.error('RELAY_RPC_UNREACHABLE:', chainId)
      return NextResponse.json({ error: 'Could not reach this network right now. Please try again shortly.' }, { status: 503 })
    }

    const relayer = relayerWallet(provider)
    const forwarder = new ethers.Contract(forwarderAddress, forwarderAbi, relayer)

    const message = {
      from: fullRequest.from,
      to: fullRequest.to,
      value: fullRequest.value,
      gas: fullRequest.gas,
      nonce: fullRequest.nonce,
      deadline: fullRequest.deadline,
      data: fullRequest.data,
    }

    // Runs all three signature checks against one candidate signing domain. The digest is
    // computed once per candidate and reused by every step.
    const verifyWithDomainName = async (name) => {
      const candidate = { name, version: '1', chainId, verifyingContract: forwarderAddress }
      const digest = ethers.TypedDataEncoder.hash(candidate, FORWARD_REQUEST_TYPES, message)
      let sigValid = false
      let sigStep = null

      // Step 1 — raw ECDSA of EIP-712 digest (regular EOAs via eth_signTypedData_v4).
      try {
        const recovered = ethers.recoverAddress(digest, signature)
        if (recovered.toLowerCase() === fullRequest.from.toLowerCase()) { sigValid = true; sigStep = 'ecdsa' }
      } catch (e1) { console.warn('RELAY_SIG_S1:', e1.message) }

      // Step 2 — personal_sign / eth_sign of EIP-712 digest (LUKSO controller EOAs or wallets
      //           that don't support typed-data signing; eth_sign adds the Ethereum prefix).
      if (!sigValid) {
        try {
          const recovered = ethers.verifyMessage(ethers.getBytes(digest), signature)
          if (recovered.toLowerCase() === fullRequest.from.toLowerCase()) { sigValid = true; sigStep = 'personal_eoa' }
        } catch (e2) { console.warn('RELAY_SIG_S2:', e2.message) }
      }

      // Step 3 — ERC-1271 for smart-contract wallets (LUKSO Universal Profiles).
      //           personal_sign produces a sig over personal_hash(digest). LUKSO UP's
      //           isValidSignature does ECDSA.recover(dataHash, sig) directly, so we must
      //           pass the already-prefixed personal hash — same pattern as the notifications API.
      if (!sigValid) {
        try {
          const code = await provider.getCode(fullRequest.from)
          console.log('RELAY_ERC1271: from', fullRequest.from, 'codeLen', code?.length)
          if (code && code !== '0x') {
            const personalHash = ethers.hashMessage(ethers.getBytes(digest))
            const iface = new ethers.Interface(['function isValidSignature(bytes32,bytes) view returns (bytes4)'])
            const raw = await provider.call({ to: fullRequest.from, data: iface.encodeFunctionData('isValidSignature', [personalHash, signature]) })
            console.log('RELAY_ERC1271: raw', raw)
            if (raw && raw.length >= 10 && raw.slice(0, 10).toLowerCase() === '0x1626ba7e') { sigValid = true; sigStep = 'erc1271' }
          }
        } catch (e3) { console.error('RELAY_SIG_S3:', e3.message) }
      }

      return { domain: candidate, digest, sigValid, sigStep }
    }

    // The signing domain name differs per deployment (HupForwarder / HupChatForwarder), so
    // callers send their own. When that name doesn't verify, ask the forwarder which name it
    // actually uses and try once more — a mismatch here is a config drift, not a bad signer.
    let verification = await verifyWithDomainName(forwarderName || 'HupChatForwarder')

    if (!verification.sigValid) {
      const onChainName = await readForwarderDomainName(provider, forwarderAddress)
      if (onChainName && onChainName !== verification.domain.name) {
        console.warn('RELAY_DOMAIN_RETRY: forwarder reports', onChainName)
        verification = await verifyWithDomainName(onChainName)
      }
    }

    const domain = verification.domain

    if (!verification.sigValid) {
      console.error('RELAY_SIG_MISMATCH:', { from: fullRequest.from, chainId: domain.chainId, digest: verification.digest })
      return NextResponse.json({ error: 'Invalid Signature' }, { status: 400 })
    }
    console.log('RELAY_SIG_OK via', verification.sigStep)

    // The request's nonce has to be exactly the forwarder's: anything lower is a replay, anything
    // higher cannot be simulated and so cannot be paid for.
    const onChainNonce = BigInt(await forwarder.nonces(fullRequest.from))
    if (fullRequest.nonce < onChainNonce) {
      console.error('RELAY_NONCE_REPLAY:', { requested: fullRequest.nonce.toString(), onChain: onChainNonce.toString() })
      return NextResponse.json({ error: 'Nonce already used (replay).', code: 'RELAY_NONCE_CONFLICT' }, { status: 409 })
    }

    /* A nonce ahead of confirmed state used to skip simulation, on the theory that a pending tx sat
       in front of it. No honest client produces one: lib/relayGasless.js reads `nonces(from)` fresh
       immediately before signing, so it re-uses the confirmed nonce rather than incrementing past
       it. The branch was only reachable by a crafted request, and everything that took it was sent
       unsimulated — a guaranteed revert billed to the relayer. Refused instead, with the nonce the
       client should re-sign against. */
    if (fullRequest.nonce > onChainNonce) {
      console.error('RELAY_NONCE_AHEAD:', { requested: fullRequest.nonce.toString(), onChain: onChainNonce.toString() })
      return NextResponse.json(
        { error: 'Nonce is ahead of the forwarder — re-sign at the current nonce.', code: 'RELAY_NONCE_CONFLICT', nonce: onChainNonce.toString() },
        { status: 409 },
      )
    }

    // Pre-flight simulation: catch reverts before spending gas and return a
    // human-readable reason instead of a silent on-chain failure.
    {
      try {
        await forwarder.execute.staticCall(fullRequest, {
          gasLimit: BigInt(fullRequest.gas) + 100000n,
        })
      } catch (simErr) {
        let reason = simErr.shortMessage || simErr.message || 'unknown revert'
        if (simErr.data) {
          try { reason = new ethers.Interface(forwarderAbi).parseError(simErr.data)?.name ?? reason } catch {}
        }

        // The forwarder swallows the target's revert and reports a bare FailedCall. Replaying the
        // inner call as the forwarder (ERC-2771: sender appended to calldata) recovers the
        // target's own custom error, which is the one worth showing.
        if (reason === 'FailedCall') {
          try {
            await provider.call({
              from: forwarderAddress,
              to: fullRequest.to,
              data: ethers.concat([fullRequest.data, fullRequest.from]),
              gasLimit: BigInt(fullRequest.gas),
            })
          } catch (innerErr) {
            const innerData = innerErr.data ?? innerErr.info?.error?.data
            for (const iface of [hupInterface, pollsInterface]) {
              try {
                const name = iface.parseError(innerData)?.name
                if (name) {
                  reason = name
                  break
                }
              } catch {}
            }
          }
        }

        // For InvalidSigner: read the forwarder's actual EIP-712 domain to surface mismatches.
        if (reason === 'ERC2771ForwarderInvalidSigner') {
          // Another device may have confirmed a request after the nonce check above.
          const currentNonce = BigInt(await forwarder.nonces(fullRequest.from))
          if (currentNonce !== fullRequest.nonce) {
            return NextResponse.json({
              error: 'Forwarder nonce changed before simulation. Re-sign the request.',
              code: 'RELAY_NONCE_CONFLICT',
            }, { status: 409 })
          }
          try {
            const eip712Iface = new ethers.Interface(['function eip712Domain() view returns (bytes1,string,string,uint256,address,bytes32,uint256[])'])
            const raw = await provider.call({ to: forwarderAddress, data: eip712Iface.encodeFunctionData('eip712Domain') })
            const [, fwdName, fwdVer, fwdChainId] = eip712Iface.decodeFunctionResult('eip712Domain', raw)
            if (fwdName !== domain.name) {
              reason = `ERC2771ForwarderInvalidSigner — domain name mismatch: forwarder="${fwdName}" but signed with "${domain.name}"`
            } else if (fwdChainId.toString() !== domain.chainId.toString()) {
              reason = `ERC2771ForwarderInvalidSigner — chainId mismatch: forwarder=${fwdChainId} but signed with ${domain.chainId}`
            } else if (fwdVer !== domain.version) {
              reason = `ERC2771ForwarderInvalidSigner — version mismatch: forwarder="${fwdVer}" but signed with "${domain.version}"`
            } else {
              reason = `ERC2771ForwarderInvalidSigner — domain matches (name="${fwdName}" chainId=${fwdChainId}), nonce or deadline mismatch`
            }
          } catch (diagErr) {
            reason = `ERC2771ForwarderInvalidSigner (domain read failed: ${diagErr.message})`
          }
        }

        console.error('RELAY_SIM_FAIL:', reason)
        return NextResponse.json({ error: `Simulation failed: ${reason}` }, { status: 400 })
      }
    }

    // eth_estimateGas on LUKSO returns no revert data and is unreliable.
    // Skip auto-estimation by providing an explicit gasLimit (inner gas + forwarder overhead).
    const { maxPriorityFeePerGas, maxFeePerGas } = await relayerFees(provider)
    const tx = await enqueueRelayerSend(chainId, async () => {
      const gasLimit = BigInt(fullRequest.gas) + 100000n
      const balance = await provider.getBalance(relayer.address, 'pending')
      if (balance < gasLimit * maxFeePerGas) {
        const error = new Error('The relayer has insufficient funds for this transaction.')
        error.code = 'INSUFFICIENT_FUNDS'
        throw error
      }
      recordThrottleHit(bucket, chainId, fullRequest.from)
      return forwarder.execute(fullRequest, {
        gasLimit,
        maxPriorityFeePerGas,
        maxFeePerGas,
      })
    })

    return NextResponse.json({
      success: true,
      txHash: tx.hash,
    })
  } catch (error) {
    // The endpoint, not the request, is what failed — drop it so the next attempt starts
    // further down the list instead of re-picking the same bad host for the rest of the TTL.
    // A revert is left alone: it arrived intact, and the answer was simply no.
    if (relayChainId !== null && isTransportError(error)) forgetServerRpc(relayChainId)

    const errorMessage = await decodeRevert(error).catch(() => error.message)
    console.error('RELAY_ERROR:', errorMessage, error.code)
    const insufficientFunds = error.code === 'INSUFFICIENT_FUNDS' || error.info?.error?.code === 'INSUFFICIENT_FUNDS'
    return NextResponse.json({
      error: errorMessage,
      code: insufficientFunds ? 'RELAY_INSUFFICIENT_FUNDS' : 'RELAY_UNAVAILABLE',
    }, { status: insufficientFunds ? 503 : 500 })
  }
}
