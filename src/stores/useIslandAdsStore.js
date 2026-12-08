'use client'

/**
 * @file stores/useIslandAdsStore.js
 * @description Whether the beach billboard's card is open. The billboard lives in the 3D scene
 * (components/island/AdBoard) and its card in the page (components/island/IslandAds), so a tap on
 * one opens the other through here.
 */

import { create } from 'zustand'

export const useIslandAdsStore = create((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}))
