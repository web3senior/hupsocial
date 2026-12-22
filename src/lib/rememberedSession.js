import { Wallet } from 'ethers'
import { sealToDevice, unsealFromDevice } from './deviceSeal'

export const SESSION_SECONDS = 365 * 24 * 60 * 60

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
const walletPrefix = (owner) => `${prefix}hup_social_session_v1:${owner.toLowerCase()}:`
const slot = ({ owner, chainId }) => walletPrefix(owner) + Number(chainId)

// Bind the ciphertext to the wallet, network, signing address and fixed deadline.
// Reading a record never renews it. The contract still enforces the live session.
const context = (session, until, expiry) =>
  new TextEncoder().encode(`${slot(session)}:${session.burnerAddress.toLowerCase()}:${until}:${expiry}`)

export const forgetSocialSession = (owner, chainId) => {
  if (!owner) return
  if (chainId) {
    localStorage.removeItem(slot({ owner, chainId }))
    return
  }
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(walletPrefix(owner))) localStorage.removeItem(key)
  }
}

export const rememberSocialSession = async (session, privateKey, stillCurrent) => {
  const { owner, chainId, burnerAddress, expiresAt } = session
  const expiry = Number(expiresAt)
  const until = Math.min(expiry * 1000, Date.now() + SESSION_SECONDS * 1000)
  if (
    !owner ||
    !Number(chainId) ||
    !Number.isSafeInteger(expiry) ||
    !Number.isSafeInteger(until) ||
    until <= Date.now() ||
    !privateKey ||
    new Wallet(privateKey).address.toLowerCase() !== burnerAddress?.toLowerCase()
  ) {
    throw new Error('Unlock an active session first.')
  }

  const sealed = await sealToDevice(privateKey, context(session, until, expiry))
  if (!stillCurrent() || until <= Date.now()) throw new Error('Session changed. Try again.')
  localStorage.setItem(slot(session), JSON.stringify({ until, expiry, sealed, burnerAddress }))
  return until
}

const readRecord = (session) => {
  if (!session.owner || !session.chainId) return null
  try {
    const record = JSON.parse(localStorage.getItem(slot(session)))
    if (!record) return null
    if (!Number.isSafeInteger(record.until) || record.until <= Date.now() || !record.sealed) {
      localStorage.removeItem(slot(session))
      return null
    }
    return record.burnerAddress.toLowerCase() === session.burnerAddress?.toLowerCase() ? record : null
  } catch {
    return null
  }
}

// A confirmed revocation or a new authorization (even for the same key)
// ends the original consent. Never clear it on a failed network read.
export const reconcileSocialSession = (session) => {
  const record = readRecord(session)
  if (record && (!session.active || record.expiry !== Number(session.expiresAt))) {
    forgetSocialSession(session.owner, session.chainId)
  }
}

export const rememberedUntil = (session) => readRecord(session)?.until ?? null

export const isSocialAction = (contract, functionName) => contract === 'polls'
  ? ['createPoll', 'vote'].includes(functionName)
  : contract === 'hup' && ['create', 'update', 'deleteContent', 'batchLike', 'unlike'].includes(functionName)

// Return a short-lived signer only to the social relay. Never populate the tab's
// general-purpose key cache from a remembered session.
export const openSocialSigner = async (session, contract, functionName) => {
  if (!isSocialAction(contract, functionName)) return null
  const record = readRecord(session)
  if (!record) return null
  try {
    const key = await unsealFromDevice(record.sealed, context(session, record.until, record.expiry))
    const signer = new Wallet(key)
    if (signer.address.toLowerCase() !== session.burnerAddress.toLowerCase()) return null
    return readRecord(session)?.sealed === record.sealed ? signer : null
  } catch {
    // The device key may have been cleared. Let the usual unlock path take over.
    if (readRecord(session)?.sealed === record.sealed) forgetSocialSession(session.owner, session.chainId)
    return null
  }
}
