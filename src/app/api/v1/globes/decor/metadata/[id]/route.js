/**
 * @file api/v1/globes/decor/metadata/[id]/route.js
 * @description One Hup Globe Decor token's LSP4Metadata, at LSP8TokenMetadataBaseURI + its token
 * number: which item it is, its edition size, and Sand Writing's words.
 */

import { decorDocument, metadataResponse, parseTokenNumber, readDecorToken } from '@/lib/globeMetadata'

export const runtime = 'nodejs'

export async function GET(_request, context) {
  const { id } = await context.params
  const number = parseTokenNumber(id)
  if (!number) return metadataResponse({ error: 'Not a token number' }, 400)
  try {
    const token = await readDecorToken(number)
    if (!token) return metadataResponse({ error: 'No such decor token' }, 404)
    return metadataResponse(decorDocument(number, token))
  } catch (error) {
    console.error('Decor metadata failed', error)
    return metadataResponse({ error: 'Could not read this token' }, 502)
  }
}
