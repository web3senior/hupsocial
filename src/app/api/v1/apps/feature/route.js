import { quoteFeature, readFeatureOffer } from '@/lib/appFeatures'
import { failFrom, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

/** Whether featured spots are on sale, and what each coin that pays for one is worth. */
export async function GET() {
  try {
    return ok(await readFeatureOffer())
  } catch (error) {
    return failFrom(error, 'app feature offer')
  }
}

/**
 * Opens an order: { appId, buyer, chainId }. Unsigned, because a quote moves nothing. The transfer
 * that pays it is what proves who bought.
 */
export async function POST(request) {
  try {
    return ok(await quoteFeature(await request.json().catch(() => null)))
  } catch (error) {
    return failFrom(error, 'app feature quote')
  }
}
