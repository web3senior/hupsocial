/**
 * @file lib/globeMetadata.js
 * @description LSP4 metadata for Hup Globes and Hup Globe Decor, served by the routes under
 * /api/v1/globes so wallets and marketplaces can name and picture every token. Each contract's
 * LSP4Metadata points at a collection document, and its LSP8TokenMetadataBaseURI at a prefix the
 * token id is appended to (a decimal number for both: LSP8 NUMBER ids). /admin/globes writes those
 * two values onchain. Server only: it reads the chain.
 */

import { GLOBE_DECOR, GLOBE_DECOR_ADDRESS, GLOBE_MAX_SUPPLY, GLOBES_ADDRESS, GLOBES_CHAIN_ID, decorByTypeId, globeTokenId, siteUrl } from '@/config/globes'
import { GLOBE_DECOR_ABI, GLOBE_STATUS, GLOBES_ABI } from '@/lib/globeContracts'
import { globeKey, rollGlobe } from '@/lib/globeSeed'
import { getServerPublicClient } from '@/lib/serverPublicClient'

const count = new Intl.NumberFormat('en')

const image = (url, size = 1024) => [{ width: size, height: size, url }]
const links = () => [{ title: 'Hup Globes', url: `${siteUrl()}/globes` }]
const attribute = (key, value, type = 'string') => ({ key, value: String(value), type })

/** A positive whole number from a route segment, or null. */
export const parseTokenNumber = (value) => {
  const text = String(value ?? '').trim()
  if (!/^\d{1,9}$/.test(text)) return null
  const number = Number(text)
  return number >= 1 ? number : null
}

// --- Chain reads ---

const client = () => getServerPublicClient(GLOBES_CHAIN_ID)

/** A globe's onchain state: null when it isn't minted (or the contract isn't deployed). */
export async function readGlobe(number) {
  if (!GLOBES_ADDRESS || number > GLOBE_MAX_SUPPLY) return null
  const publicClient = client()
  if (!publicClient) return null
  const tokenId = globeTokenId(number)
  const [status, record] = await Promise.all([
    publicClient.readContract({ address: GLOBES_ADDRESS, abi: GLOBES_ABI, functionName: 'statusOf', args: [tokenId] }),
    publicClient.readContract({ address: GLOBES_ADDRESS, abi: GLOBES_ABI, functionName: 'globes', args: [tokenId] }),
  ])
  if (Number(status) === GLOBE_STATUS.NONE) return null
  return { status: Number(status), seed: Number(status) === GLOBE_STATUS.REVEALED ? record[2] : null }
}

/** A decor token's item type and inscription: null when it doesn't exist. */
export async function readDecorToken(number) {
  if (!GLOBE_DECOR_ADDRESS) return null
  const publicClient = client()
  if (!publicClient) return null
  const tokenId = globeTokenId(number)
  const typeId = Number(await publicClient.readContract({ address: GLOBE_DECOR_ADDRESS, abi: GLOBE_DECOR_ABI, functionName: 'itemTypeOf', args: [tokenId] }))
  const item = decorByTypeId(typeId)
  if (!typeId || !item) return null
  const inscription = item.inscribable
    ? await publicClient.readContract({ address: GLOBE_DECOR_ADDRESS, abi: GLOBE_DECOR_ABI, functionName: 'inscriptionOf', args: [tokenId] })
    : ''
  return { item, inscription }
}

// --- Documents ---

export const globesCollectionDocument = () => ({
  LSP4Metadata: {
    name: 'Hup Globes',
    description: `${count.format(GLOBE_MAX_SUPPLY)} little worlds in glass globes. Each is rolled from the block after it's minted, so nobody can pick a Legendary, and its look and rarity stay with it when it's traded. Dress yours with Hup Globe Decor.`,
    links: links(),
    icons: image(`${siteUrl()}/api/v1/globes/image/collection`, 512),
    images: [image(`${siteUrl()}/api/v1/globes/image/collection`)],
    assets: [],
    attributes: [attribute('Supply', count.format(GLOBE_MAX_SUPPLY))],
  },
})

export const decorCollectionDocument = () => ({
  LSP4Metadata: {
    name: 'Hup Globe Decor',
    description: 'Limited-edition things to put in a Hup Globe: pieces for the sand, your own words in it, backdrops, glass and weather. Decor never changes a globe’s rarity.',
    links: links(),
    icons: image(`${siteUrl()}/api/v1/globes/decor/image/collection`, 512),
    images: [image(`${siteUrl()}/api/v1/globes/decor/image/collection`)],
    assets: [],
    attributes: [attribute('Items', GLOBE_DECOR.length, 'number')],
  },
})

/** One globe's document, from its onchain state. */
export function globeDocument(number, state) {
  const imageUrl = `${siteUrl()}/api/v1/globes/image/${number}`
  if (state.status !== GLOBE_STATUS.REVEALED) {
    return {
      LSP4Metadata: {
        name: `Hup Globe #${number}`,
        description: `Hup Globe #${number} of ${count.format(GLOBE_MAX_SUPPLY)}, still rolling: it shows what it is once revealed.`,
        links: [{ title: `Globe #${number}`, url: `${siteUrl()}/globes/${number}` }],
        icons: image(imageUrl, 512),
        images: [image(imageUrl)],
        assets: [],
        attributes: [attribute('Status', 'Rolling')],
      },
    }
  }
  const globe = rollGlobe(globeKey(number), { seed: state.seed })
  return {
    LSP4Metadata: {
      name: `Hup Globe #${number} · ${globe.biome.name}`,
      description: `A ${globe.rarity.tier.toLowerCase()} ${globe.biome.name} in a glass globe, #${number} of ${count.format(GLOBE_MAX_SUPPLY)} Hup Globes.`,
      links: [{ title: `Globe #${number}`, url: `${siteUrl()}/globes/${number}` }],
      icons: image(imageUrl, 512),
      images: [image(imageUrl)],
      assets: [],
      attributes: globe.traits.map((trait) => attribute(trait.trait_type, trait.value, typeof trait.value === 'number' ? 'number' : 'string')),
    },
  }
}

/** One decor token's document. */
export function decorDocument(number, { item, inscription }) {
  const imageUrl = `${siteUrl()}/api/v1/globes/decor/image/${item.typeId}`
  const category = { things: 'Thing', writing: 'Sand Writing', backdrop: 'Backdrop', glass: 'Glass', weather: 'Weather' }[item.category]
  return {
    LSP4Metadata: {
      name: `${item.name} #${number}`,
      description: `${item.blurb} One of ${item.supply} ${item.name} decor pieces for Hup Globes.`,
      links: links(),
      icons: image(imageUrl, 512),
      images: [image(imageUrl)],
      assets: [],
      attributes: [
        attribute('Item', item.name),
        attribute('Category', category),
        attribute('Edition', item.supply, 'number'),
        ...(item.inscribable && inscription ? [attribute('Words', inscription)] : []),
      ],
    },
  }
}

/** JSON with a short cache: a reveal or an inscription shows within a minute or two. */
export const metadataResponse = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': status === 200 ? 'public, max-age=60, s-maxage=120' : 'no-store', 'Access-Control-Allow-Origin': '*' },
  })
