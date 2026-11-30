/**
 * @file api/v1/globes/collection/route.js
 * @description The Hup Globes collection's LSP4Metadata document. Its bytes are hashed into the
 * contract's VerifiableURI, so the body must stay byte-for-byte stable between requests.
 */

import { globesCollectionDocument, metadataResponse } from '@/lib/globeMetadata'

export const runtime = 'nodejs'

export function GET() {
  return metadataResponse(globesCollectionDocument())
}
