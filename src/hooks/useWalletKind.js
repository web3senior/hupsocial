'use client'

import useSWR from 'swr'
import { isEvmAddress } from '@/lib/address'

const READ = '/api/v1/wallets/kind?address='

const readKind = async (url) => {
  const response = await fetch(url)
  const json = await response.json().catch(() => null)
  if (!json?.success) throw new Error(json?.error || 'Hup could not look this address up right now. Try again in a moment')
  return json.data
}

/**
 * What kind of account an address is, and on which networks its owner can use what is sent to it
 * (lib/walletKind.js).
 * @returns {Promise<{ kind: 'wallet'|'profile'|'contract'|'token', networks: number[] }>}
 */
export const readWalletKind = (address) => readKind(READ + address.toLowerCase())

/** The same for a component. Undefined while it is not known. */
export function useWalletKind(address) {
  const { data } = useSWR(isEvmAddress(address) ? READ + address.toLowerCase() : null, readKind, { revalidateOnFocus: false, revalidateOnReconnect: false, errorRetryCount: 1 })
  return data
}
