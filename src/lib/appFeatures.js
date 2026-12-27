/**
 * @file lib/appFeatures.js
 * @description Selling spots in the Featured row of Apps (lib/spotShop.js). Server-only.
 *
 * `apps.featured_until` is what was bought. `apps.featured` is a reviewer's own pick, which costs
 * nothing and has no end.
 */

import { sameAddress } from '@/lib/address'
import { canFeature } from '@/lib/apps'
import { readId, readLiveApp } from '@/lib/appsServer'
import { PaymentError } from '@/lib/onchainPayment'
import { createSpotShop } from '@/lib/spotShop'

const shop = createSpotShop({
  purpose: 'apps',
  treasury: () => process.env.APPS_TREASURY_ADDRESS || process.env.DECORATIONS_TREASURY_ADDRESS,
  things: 'apps',
  orders: 'app_feature_orders',
  idColumn: 'app_id',
  find: async ({ appId, buyer }) => {
    const app = readId(appId) && (await readLiveApp(readId(appId)))
    if (!app) throw new PaymentError(404, 'This app is not listed any more.')
    if (!sameAddress(app.owner, buyer)) throw new PaymentError(403, 'Only the wallet that listed this app can feature it.')
    if (!canFeature(app)) throw new PaymentError(409, 'This app can be featured once a reviewer has looked at it.')
    return app
  },
})

export const readFeatureOffer = shop.readOffer

/** @param {{appId: number, buyer: string, chainId: number}} body */
export const quoteFeature = shop.quote

/**
 * @param {{orderId: string, txHash: string}} body
 * @returns {Promise<{appId: number, featuredUntil: number}>}
 */
export const confirmFeature = async (body) => {
  const { id, featuredUntil } = await shop.confirm(body)
  return { appId: id, featuredUntil }
}
