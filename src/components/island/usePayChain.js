'use client'

/**
 * @file components/island/usePayChain.js
 * @description Which coin island purchases are paid in. Every price is in dollars; the buyer pays
 * that amount in the coin they pick, at its price of the moment (lib/islandShop's quote). Hup takes
 * each network it runs on that isn't a testnet (lib/onchainPayment's paymentChain).
 *
 * The pick is remembered in this browser and shared by every buy button on the island (PayWith
 * changes it). Until someone picks, it's LYX. Auto pays on the network the wallet is on, or LUKSO
 * when the wallet's network isn't one Hup takes payment on.
 */

import { useSyncExternalStore } from 'react'
import { useConnection } from 'wagmi'
import { appChains } from '@/config/contracts'

const KEY = 'hup:island-pay-chain'
const EVENT = 'hup:island-pay-chain'
const LUKSO_ID = 42
/** The remembered pick that follows the wallet's network. */
export const AUTO = 'auto'

/** The networks whose coin pays for island purchases, in the app's order. */
export const PAY_CHAINS = appChains.filter((chain) => !chain.testnet)
const FALLBACK = PAY_CHAINS.find((chain) => chain.id === LUKSO_ID) ?? PAY_CHAINS[0]

// The remembered pick: a chain id as text, AUTO, or null (never picked, so LYX)
const readChoice = () => {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null
  }
}

const subscribe = (onChange) => {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** Picks the coin to pay with: a chain id, or AUTO to follow the wallet's network. */
export const setPayChoice = (choice) => {
  try {
    window.localStorage.setItem(KEY, String(choice))
  } catch {
    // Private mode: the pick lasts until the page reloads, through the event below
  }
  window.dispatchEvent(new Event(EVENT))
}

/**
 * @returns {{ chain: object, choice: number|string, walletChain: object|null }} `chain` pays (a
 *   viem chain; its coin is `nativeCurrency.symbol`), `choice` is the pick (a chain id, or AUTO),
 *   and `walletChain` is the wallet's network when Hup takes payment on it.
 */
export default function usePayChain() {
  const { chain } = useConnection()
  const stored = useSyncExternalStore(subscribe, readChoice, () => null)
  const walletChain = PAY_CHAINS.find((item) => item.id === chain?.id) ?? null
  if (stored === AUTO) return { chain: walletChain ?? FALLBACK, choice: AUTO, walletChain }
  const picked = PAY_CHAINS.find((item) => item.id === Number(stored)) ?? FALLBACK
  return { chain: picked, choice: picked.id, walletChain }
}
