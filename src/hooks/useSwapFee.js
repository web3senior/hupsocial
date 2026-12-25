'use client'

/**
 * @file hooks/useSwapFee.js
 * @description Hup's fee on swaps between ETH and LYX, as the admin has it set. One request shared by every swap
 * form on the page.
 */

import useSWR from 'swr'

const fetchSwapFee = async (url) => {
  const response = await fetch(url, { cache: 'no-store' })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) throw new Error('Hup is not answering right now. Try again in a moment.')
  return json.data
}

/**
 * @param {boolean} enabled
 * @returns {{fee: {bps: number, recipient: string|null}|null, error: Error|null}} `fee` is null until it is known.
 */
export default function useSwapFee(enabled) {
  const { data, error } = useSWR(enabled ? '/api/v1/swap/fee' : null, fetchSwapFee, {
    dedupingInterval: 60_000,
    revalidateOnFocus: false,
    errorRetryInterval: 5000,
  })
  return { fee: data ?? null, error: error ?? null }
}
