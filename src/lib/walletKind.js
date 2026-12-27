/**
 * @file lib/walletKind.js
 * @description What kind of account an address is, read onchain, so that money is only sent to it where
 * its owner can use it. Server-only.
 *
 *  - `wallet`: an ordinary wallet. Its key works on every network.
 *  - `profile`: a Universal Profile. It is a contract on LUKSO, and the same address on another network
 *    belongs to nobody.
 *  - `contract`: another smart account, which is its owner's only where it stands.
 *  - `token`: a coin or a collection, which people paste by mistake. What is sent to it is lost.
 */

import { ethers } from 'ethers'
import { appChains } from '@/config/contracts'
import { normalizeAddress } from '@/lib/address'
import { INTERFACEID_LSP0 } from '@/lib/drops'
import { PaymentError } from '@/lib/onchainPayment'
import { withServerProvider } from '@/lib/serverRpc'

const LUKSO = appChains.find(({ id }) => id === 42)
const OTHERS = appChains.filter((chain) => !chain.testnet && chain !== LUKSO)
const LONGEST_READ_MS = 5000
const KEPT_MS = 60 * 60_000
// When a network did not answer, somebody who wants to use it should not have to wait an hour
const KEPT_IN_PART_MS = 60_000
const KEPT_MAX = 5000

const abi = ['function supportsInterface(bytes4) view returns (bool)', 'function totalSupply() view returns (uint256)']
// A wallet that lends itself code (EIP-7702) is still a wallet, with a key that works everywhere
const isContract = (code) => code !== '0x' && !code.toLowerCase().startsWith('0xef0100')

const kept = globalThis.__hupWalletKinds ?? new Map()
globalThis.__hupWalletKinds = kept

/** What `read` finds on a network, or an error when that takes too long. */
const readOn = (chain, read) => {
  let timer
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${chain.name} took too long`)), LONGEST_READ_MS)
  })
  return Promise.race([withServerProvider(chain.id, read), late]).finally(() => clearTimeout(timer))
}

/** What a contract answers, or null when it does not know the question. A node that did not answer throws. */
const ask = (chain, address, question, ...values) =>
  readOn(chain, (provider) =>
    new ethers.Contract(address, abi, provider)[question](...values).catch((error) => {
      if (error?.code === 'CALL_EXCEPTION' || error?.code === 'BAD_DATA') return null
      throw error
    }),
  )

const isProfile = (address) => ask(LUKSO, address, 'supportsInterface', INTERFACEID_LSP0)
// Coins and collections know how many there are of them. No account does
const isToken = async (chain, address) => (await ask(chain, address, 'totalSupply')) !== null

const readKind = async (address) => {
  const hasCode = async (chain) => isContract(await readOn(chain, (provider) => provider.getCode(address)))

  // Without LUKSO's answer a profile would look like an ordinary wallet, and money sent to it elsewhere is lost
  const onLukso = await hasCode(LUKSO)
  if (onLukso && (await isProfile(address))) return { kind: 'profile', networks: [LUKSO.id], isWhole: true }

  const others = await Promise.all(OTHERS.map((chain) => hasCode(chain).catch(() => null)))
  const isWhole = !others.includes(null)
  const standsOn = [...(onLukso ? [LUKSO] : []), ...OTHERS.filter((_, index) => others[index])]
  if (standsOn.length) {
    if (await isToken(standsOn[0], address)) return { kind: 'token', networks: [], isWhole: true }
    return { kind: 'contract', networks: standsOn.map(({ id }) => id), isWhole }
  }
  return { kind: 'wallet', networks: [LUKSO, ...OTHERS.filter((_, index) => others[index] === false)].map(({ id }) => id), isWhole }
}

/**
 * @param {string} address An EVM address.
 * @returns {Promise<{ kind: 'wallet'|'profile'|'contract'|'token', networks: number[] }>} `networks` are those where
 *   its owner can use what is sent to it. One that did not answer just now is left out.
 */
export async function readWalletKind(address) {
  const wallet = normalizeAddress(address)
  const known = kept.get(wallet)
  if (known?.until > Date.now()) return known.answer

  const { isWhole, ...answer } = await readKind(wallet).catch((error) => {
    console.error('[WALLET_KIND]:', error.shortMessage || error.message)
    throw new PaymentError(503, 'Hup could not look this address up right now. Try again in a moment')
  })
  if (kept.size >= KEPT_MAX) kept.clear()
  kept.set(wallet, { answer, until: Date.now() + (isWhole ? KEPT_MS : KEPT_IN_PART_MS) })
  return answer
}
