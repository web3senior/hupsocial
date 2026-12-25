'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

/**
 * Where the voice assistant's sphere was left (components/voice/VoiceSphere), as its distance from
 * the two nearest edges: { h: 'left'|'right', dx, v: 'top'|'bottom', dy }. Null is its own corner.
 */
export const useVoiceStore = create(
  persist(
    (set) => ({
      position: null,
      setPosition: (position) => set({ position }),
    }),
    {
      name: `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''}voice-place`,
      storage: createJSONStorage(() => localStorage),
    },
  ),
)
