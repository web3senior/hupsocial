/**
 * @file lib/islandShowcase.js
 * @description Who holds the NFTs in Hup Island's showcase frames (config/islandShowcase). Server-only.
 *
 * Saving a layout checks onchain, there and then, that the island's owner holds every NFT it frames
 * (`assertShowcaseHeld`). After that an NFT can be sold, or the island can change hands furnished,
 * so the island reads each frame's holder again when it's shown (`markShowcaseHeld`): from a
 * memory cache that's refreshed in the background once it's old, so a busy island costs a handful
 * of reads every few minutes, never one per visitor. A frame whose NFT has left its island's owner
 * is marked `held: false`, and the island draws it empty.
 */

import { ethers } from 'ethers'
import { sameAddress } from '@/lib/address'
import { mapWithConcurrency } from '@/lib/concurrency'
import { LayoutError } from '@/lib/islandLayout'
import { isTransportError, withServerProvider } from '@/lib/serverRpc'
import { SHOWCASE_CHAIN_ID, isShowcase, showcaseKey } from '@/config/islandShowcase'

const LSP8_ABI = ['function tokenOwnerOf(bytes32 tokenId) view returns (address)']
// A holder read this recently is trusted as it stands
const HOLDER_TTL_MS = 10 * 60_000
// How long the island waits for holders it has never read before answering with what it knows
const FIRST_READ_BUDGET_MS = 1500
const READ_CONCURRENCY = 8

/** `${collection}:${tokenId}` → { owner: string|null, at: ms }; owner null when the token doesn't exist. */
const holders = new Map()
let refreshing = null

/**
 * Each NFT's holder right now, read onchain: `owner` null for a token that doesn't exist. Throws
 * when LUKSO can't be reached at all.
 * @param {Array<{ collection: string, tokenId: string }>} nfts
 * @returns {Promise<Map<string, string|null>>}
 */
async function readHolders(nfts) {
  return withServerProvider(SHOWCASE_CHAIN_ID, async (provider) => {
    const owners = await mapWithConcurrency(nfts, READ_CONCURRENCY, async (nft) => {
      try {
        return await new ethers.Contract(nft.collection, LSP8_ABI, provider).tokenOwnerOf(nft.tokenId)
      } catch (error) {
        // A revert is an answer (no such token, or not an LSP8); a dead endpoint is not
        if (isTransportError(error)) throw error
        return null
      }
    })
    const read = new Map()
    nfts.forEach((nft, index) => read.set(showcaseKey(nft), owners[index]))
    return read
  })
}

const remember = (read) => {
  const at = Date.now()
  for (const [key, owner] of read) holders.set(key, { owner, at })
}

/**
 * Refuses a layout that frames an NFT `owner` doesn't hold. Reads onchain every time: a save is
 * rare, and it's the moment that decides what the island shows.
 * @param {Array<object>} objects a normalised layout
 * @param {string} owner the island's owner
 */
export async function assertShowcaseHeld(objects, owner) {
  const frames = objects.filter(isShowcase)
  if (!frames.length) return
  let read
  try {
    read = await readHolders(frames.map((frame) => frame.nft))
  } catch {
    throw new LayoutError('Could not check your NFTs on LUKSO right now, try again shortly', 503)
  }
  remember(read)
  frames.forEach((frame) => {
    if (!sameAddress(read.get(showcaseKey(frame.nft)), owner)) {
      throw new LayoutError(`Frame ${objects.indexOf(frame) + 1} shows an NFT your wallet doesn't hold on LUKSO. Remove it and save again.`, 403)
    }
  })
}

/** Reads the holders that are missing or old, one refresh at a time; failures keep what was known. */
function refreshHolders(nfts) {
  const stale = nfts.filter((nft) => {
    const known = holders.get(showcaseKey(nft))
    return !known || Date.now() - known.at > HOLDER_TTL_MS
  })
  if (!stale.length) return Promise.resolve()
  refreshing ??= readHolders(stale)
    .then(remember)
    .catch((error) => console.warn('[ISLAND_SHOWCASE_HOLDERS]:', error?.message))
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

/**
 * Marks each frame on the island's plots with `nft.held`: whether its island's owner still holds
 * it, as last read. A frame never read yet counts as held (its save checked that) until the first
 * read lands; that first read gets a moment to finish before the island answers.
 * @param {Array<{ owner: string, objects: object[] }>} plots readIslandWorld's plots, changed in place
 */
export async function markShowcaseHeld(plots) {
  const frames = plots.flatMap((plot) => plot.objects.filter(isShowcase).map((object) => ({ plot, object })))
  if (!frames.length) return
  const unique = [...new Map(frames.map(({ object }) => [showcaseKey(object.nft), object.nft])).values()]
  const refresh = refreshHolders(unique)
  if (unique.some((nft) => !holders.has(showcaseKey(nft)))) {
    await Promise.race([refresh, new Promise((resolve) => setTimeout(resolve, FIRST_READ_BUDGET_MS))])
  }
  for (const { plot, object } of frames) {
    const known = holders.get(showcaseKey(object.nft))
    object.nft = { ...object.nft, held: known ? sameAddress(known.owner, plot.owner) : true }
  }
}
