/**
 * @file config/islandShowcase.js
 * @description The NFT showcase on Hup Island: a frame on an easel that an island owner stands on
 * their island to show one NFT they hold. Shared by the decorator, the island's drawing, and the
 * server (lib/islandLayout's checks, lib/islandShowcase's ownership reads). Pure.
 *
 * A frame is a layout object like any other, `{ item: 'nft-frame', x, z, rotation, scale }`, plus
 * `nft: { collection, tokenId }`: an LSP8 on LUKSO, the one chain where Hup can list what a wallet
 * holds. Both are lowercase hex (the token id as bytes32), so the signed layout digest reads the
 * same in the browser and on the server.
 */

/** The frame, as the decorator and footprint checks see it. */
export const SHOWCASE_FRAME = { id: 'nft-frame', name: 'NFT frame', emoji: '🖼️', footprint: 0.8 }

/** The most frames one island holds. */
export const MAX_SHOWCASE = 6

/** Where showcased NFTs live: LUKSO mainnet. */
export const SHOWCASE_CHAIN_ID = 42

const ADDRESS_RE = /^0x[0-9a-f]{40}$/
const TOKEN_ID_RE = /^0x[0-9a-f]{64}$/

/** The frame by id, or null (the same shape as findStarter and findTreasure). */
export const findShowcase = (id) => (id === SHOWCASE_FRAME.id ? SHOWCASE_FRAME : null)

/** Whether a layout object is an NFT frame. */
export const isShowcase = (object) => object?.item === SHOWCASE_FRAME.id

/**
 * A frame's NFT, tidied to `{ collection, tokenId }` in lowercase hex, or null when it isn't a
 * valid LSP8 reference.
 */
export function normalizeShowcaseNft(nft) {
  const collection = String(nft?.collection ?? '').toLowerCase()
  const tokenId = String(nft?.tokenId ?? '').toLowerCase()
  if (!ADDRESS_RE.test(collection) || !TOKEN_ID_RE.test(tokenId)) return null
  return { collection, tokenId }
}

/** One key per NFT, for spotting the same NFT twice. */
export const showcaseKey = (nft) => `${String(nft.collection).toLowerCase()}:${String(nft.tokenId).toLowerCase()}`

/**
 * The NFT's artwork from this site: the token image route resolves the token's metadata and serves
 * the picture from this origin (`sameOrigin`), which a WebGL texture needs, as a still frame.
 */
export function showcaseImageUrl(nft, width = 512) {
  const params = new URLSearchParams({
    chainId: String(SHOWCASE_CHAIN_ID),
    collection: String(nft.collection).toLowerCase(),
    tokenId: String(nft.tokenId).toLowerCase(),
    isLsp8: '1',
    w: String(width),
    still: '1',
    sameOrigin: '1',
  })
  return `/api/nft/image?${params.toString()}`
}
