/**
 * @file lib/islandTipClient.js
 * @description A tip on Hup Island once its transfer is sent (lib/directTip.js). The report to Hup is what
 * checks the transfer onchain and tells the islander who tipped them.
 */

import { lukso } from 'wagmi/chains'
import { trackDirectTip } from '@/lib/directTip'

/**
 * @param {{ hash: string, from: string, to: string, amountLabel: string, onConfirmed?: () => void }} tip
 */
export const trackIslandTip = ({ hash, from, to, amountLabel, onConfirmed }) =>
  trackDirectTip({ hash, chainId: lukso.id, amountLabel, onConfirmed, record: { url: '/api/v1/islands/tips', body: { from, to } } })
