/**
 * @file api/v1/globes/metadata/[id]/route.js
 * @description One Hup Globe's LSP4Metadata, at LSP8TokenMetadataBaseURI + its token number. A
 * revealed globe is rolled from its onchain seed; one still rolling says so.
 */

import { globeDocument, metadataResponse, parseTokenNumber, readGlobe } from '@/lib/globeMetadata'

export const runtime = 'nodejs'

export async function GET(_request, context) {
  const { id } = await context.params
  const number = parseTokenNumber(id)
  if (!number) return metadataResponse({ error: 'Not a globe number' }, 400)
  try {
    const state = await readGlobe(number)
    if (!state) return metadataResponse({ error: 'No such globe' }, 404)
    return metadataResponse(globeDocument(number, state))
  } catch (error) {
    console.error('Globe metadata failed', error)
    return metadataResponse({ error: 'Could not read this globe' }, 502)
  }
}
