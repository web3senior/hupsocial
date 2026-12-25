import { isWalletAddress } from '@/lib/address'
import { isAppReviewer, readOwnedApps, readReviewQueue } from '@/lib/appsServer'
import { fail, failFrom, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

/**
 * What a wallet has listed, and the review queue when it reviews apps. Open to read: every listing
 * is public, and being hidden only takes one out of the directory. Changing anything needs a
 * signature.
 */
export async function GET(request) {
  const wallet = new URL(request.url).searchParams.get('wallet')
  if (!isWalletAddress(wallet)) return fail('Name a wallet.')

  try {
    const [apps, canReview] = await Promise.all([readOwnedApps(wallet), isAppReviewer(wallet)])
    return ok({ apps, canReview, review: canReview ? await readReviewQueue() : null })
  } catch (error) {
    return failFrom(error, 'own apps')
  }
}
