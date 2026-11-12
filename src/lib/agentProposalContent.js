import { z } from 'zod'
import { AGENT_POST_MAX } from './hostedAgentMessages.js'
import { isOwnImageUrl } from './launchpad/images.js'

export const PROPOSAL_FILE_MAX = 8
export const PROPOSAL_FILE_MAX_BYTES = 10 * 1024 * 1024
export const EDITABLE_PROPOSAL_KINDS = new Set(['post', 'edit', 'reply'])

export const proposalAttachmentsSchema = z.array(z.object({
  cid: z.string().regex(/^ipfs:\/\/[a-zA-Z0-9]+(?:\/[^\s?#]*)?$/).max(500),
  type: z.enum(['image', 'video', 'audio', 'file']),
  name: z.string().trim().min(1).max(255),
  mimeType: z.string().max(150),
  size: z.number().int().positive().max(PROPOSAL_FILE_MAX_BYTES),
  storage: z.literal('IPFS'),
})).max(PROPOSAL_FILE_MAX)

export const proposalContentSchema = z.object({
  text: z.string().trim().min(1).max(AGENT_POST_MAX),
  attachments: proposalAttachmentsSchema.default([]),
})

/**
 * A trade card's details, stored in the proposal's text as JSON: which side, and the coin's name
 * and ticker as they were when it was drafted. The coin's address, the amount in and the network
 * sit in the proposal's own recipient, amount and networkId.
 * @returns {{side: 'buy'|'sell', symbol: string, name: string}|null} Null when unreadable.
 */
export const readTrade = (text) => {
  try {
    const trade = JSON.parse(text)
    if (trade?.side !== 'buy' && trade?.side !== 'sell') return null
    return { side: trade.side, symbol: String(trade.symbol ?? ''), name: String(trade.name ?? '') }
  } catch {
    return null
  }
}

/**
 * A bridge card's details, stored in the proposal's text as JSON: the coin's name and ticker, the
 * network the coins go to and whether the move is fast. The coin's address, the amount and the
 * network they leave sit in the proposal's own recipient, amount and networkId.
 * @returns {{symbol: string, name: string, to: number, fast: boolean}|null} Null when unreadable.
 */
export const readBridge = (text) => {
  try {
    const bridge = JSON.parse(text)
    const to = Number(bridge?.to)
    if (!Number.isInteger(to) || to <= 0) return null
    return { symbol: String(bridge.symbol ?? ''), name: String(bridge.name ?? ''), to, fast: Boolean(bridge.fast) }
  } catch {
    return null
  }
}

/**
 * A launch card's details, stored in the proposal's text as JSON: the factory's params exactly as
 * drafted (JSON-safe, as protocol.js serializeParams writes them), the coin's description, where
 * the creator's fee share goes (null for the agent's own wallet) and each chain's opening buy in
 * its gas coin's base units, by chain key. The address the coin will have sits in the proposal's
 * recipient.
 * `imageUrl` is the coin's picture on Hup's IPFS gateway, or null for none. It is checked against
 * the gateway again wherever it is used; a launch never carries any other host.
 * @returns {{params: object, description: string, feeRecipient: string|null, buys: Object<string, string>, imageUrl: string|null}|null}
 *   Null when unreadable.
 */
export const readLaunch = (text) => {
  try {
    const launch = JSON.parse(text)
    const params = launch?.params
    if (typeof params?.name !== 'string' || typeof params.symbol !== 'string') return null
    if (!['chainSelectors', 'quotes', 'openingValues', 'shareBps'].every((field) => Array.isArray(params[field]) && params[field].length === params.chainSelectors.length)) return null
    if (params.chainSelectors.length === 0) return null
    const buys = Object.fromEntries(
      Object.entries(launch.buys ?? {})
        .filter(([, value]) => /^\d{1,40}$/.test(String(value)))
        .map(([key, value]) => [key, String(value)]),
    )
    return {
      params,
      description: String(launch.description ?? ''),
      feeRecipient: /^0x[0-9a-fA-F]{40}$/.test(launch.feeRecipient ?? '') ? launch.feeRecipient : null,
      buys,
      imageUrl: isOwnImageUrl(launch.imageUrl) ? launch.imageUrl : null,
    }
  } catch {
    return null
  }
}

/**
 * A launch card's text with its picture set, replaced or (with null) removed, and nothing else
 * changed. Null when the text is not a launch or the picture is not on Hup's gateway.
 * @param {string} text The card's stored text.
 * @param {string|null} imageUrl
 */
export const withLaunchImage = (text, imageUrl) => {
  if (imageUrl !== null && !isOwnImageUrl(imageUrl)) return null
  if (!readLaunch(text)) return null
  const launch = JSON.parse(text)
  if (imageUrl) launch.imageUrl = imageUrl
  else delete launch.imageUrl
  return JSON.stringify(launch)
}

export const proposalFileType =(file) => {
  const type = file.type.split('/')[0]
  return ['image', 'video', 'audio'].includes(type) ? type : 'file'
}

/** Keep the post's published content in the format used by Hup's feed. */
export const proposalElements = (proposal) => {
  const { text, attachments } = proposalContentSchema.parse(proposal)
  return [
    { type: 'text', data: { text } },
    { type: 'media', data: { items: attachments } },
  ]
}
