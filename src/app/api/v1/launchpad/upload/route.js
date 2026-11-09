/**
 * @file api/v1/launchpad/upload/route.js
 * @description POST a coin picture (multipart `file`): pinned to IPFS (lib/launchpad/images.js), answered with
 * its gateway URL for the launch to carry. Raster images only: an SVG can carry script.
 */

import { IMAGE_TYPES, ipfsUrl, MAX_IMAGE_BYTES, uploadFileToIPFS, uploadsEnabled } from '@/lib/launchpad/images'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    if (!uploadsEnabled()) throw new VerifyError('Picture uploads are switched off on this server', 503)
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!file || typeof file === 'string') throw new VerifyError('Expected an image file')
    if (!IMAGE_TYPES.includes(file.type)) throw new VerifyError('Use a PNG, JPEG, WebP or GIF')
    if (file.size > MAX_IMAGE_BYTES) throw new VerifyError('The picture must be under 5 MB')

    const cid = await uploadFileToIPFS(file)
    return ok({ cid, url: ipfsUrl(cid) })
  } catch (error) {
    return fail(error)
  }
}

/** Whether uploads are on, so the form can say so before anyone picks a file. */
export async function GET() {
  return ok({ enabled: uploadsEnabled() })
}
