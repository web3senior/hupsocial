import { confirmFeature } from '@/lib/appFeatures'
import { failFrom, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

/** Adds the days once the transfer paying an order checks out: { orderId, txHash }. Safe to repeat. */
export async function POST(request) {
  try {
    return ok(await confirmFeature(await request.json().catch(() => null)))
  } catch (error) {
    return failFrom(error, 'app feature payment')
  }
}
