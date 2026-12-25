import { describeWalletError } from '@/lib/walletErrors'

/**
 * What went wrong with an app, in words for the person who tried.
 * @param {Error} error From a wallet, or from Hup, whose own errors carry a `status` and already say it.
 * @param {string} [cancelled] What it means that they said no in their wallet.
 */
export const problemText = (error, cancelled = 'You cancelled the signature, so nothing was saved.') =>
  error?.status ? error.message : describeWalletError(error, { rejection: cancelled, fallback: 'Something went wrong. Try again.' })
