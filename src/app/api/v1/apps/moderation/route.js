import pool from '@/lib/db'
import { isEvmAddress } from '@/lib/address'
import { isHupLink, isReviewAction, reviewMessage } from '@/lib/apps'
import { applyReview, hupHosts, isAppReviewer, readApp, readId } from '@/lib/appsServer'
import { fail, failFrom, ok } from '@/lib/stocks/http'
import { verifyWalletSignature } from '@/lib/walletSignature'

export const runtime = 'nodejs'

/**
 * One decision by a reviewer: { id, action, wallet, nonce, signature, chainId }. Each is signed on
 * its own rather than with the week-long session, since approving an app lets it ask everyone who
 * opens it to sign.
 */
export async function POST(request) {
  const { id, action, wallet, nonce, signature, chainId } = (await request.json().catch(() => null)) ?? {}
  if (!readId(id) || !isReviewAction(action) || !isEvmAddress(wallet) || typeof nonce !== 'string' || typeof signature !== 'string') {
    return fail('That is not a review decision.')
  }

  try {
    if (!(await isAppReviewer(wallet))) return fail('This wallet does not review apps.', 403)

    const app = await readApp(readId(id))
    if (!app) return fail('This app is not listed any more.', 404)

    // Checked against the listing as it is now: a signature given for anything else fails here
    if (!(await verifyWalletSignature(wallet, reviewMessage({ action, app, nonce }), signature, { chainId }))) {
      return fail('This listing changed since you opened it. Reload the page and look again.', 409)
    }

    const [burn] = await pool.execute('DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [nonce, wallet.toLowerCase()])
    if (!burn.affectedRows) return fail('That signature has expired. Try again.', 401)

    if (action === 'approve' && (!app.url || isHupLink(app.url, hupHosts(request)))) return fail('This link can’t run inside Hup.', 409)

    await applyReview(action, app)
    return ok({ id: app.id, action })
  } catch (error) {
    return failFrom(error, 'app review')
  }
}
