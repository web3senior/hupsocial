'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { RADIO_FREQ_MAX, RADIO_FREQ_MIN } from '@/config/radio'

/**
 * Hup Radio's player state, shared by the /radio page, the docked radio (RadioDock) and the engine in
 * ClientLayout that owns the one <audio> element. Only the dial position, volume and where the
 * docked radio was dragged persist:
 * power always starts off, because browsers refuse audio that starts without a click.
 */
export const useRadioStore = create(
  persist(
    (set) => ({
      freq: 999,
      volume: 0.8,
      powered: false,
      // What the engine is doing right now: 'off' | 'tuning' | 'locked' | 'static' | 'offair'
      signal: 'off',
      nowPlaying: null,
      // Bumped after a purchase, upload or tip so every view refetches the dial and station
      revision: 0,
      // Where the listener dragged the docked radio, in viewport px; null is its place on top of "+"
      dockPosition: null,

      setFreq: (freq) => set({ freq: Math.min(RADIO_FREQ_MAX, Math.max(RADIO_FREQ_MIN, Math.round(freq))) }),
      setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),
      setPowered: (powered) => set({ powered, ...(powered ? {} : { signal: 'off', nowPlaying: null }) }),
      togglePower: () => set((state) => ({ powered: !state.powered, ...(state.powered ? { signal: 'off', nowPlaying: null } : {}) })),
      setSignal: (signal, nowPlaying = null) => set({ signal, nowPlaying }),
      bumpRevision: () => set((state) => ({ revision: state.revision + 1 })),
      setDockPosition: (dockPosition) => set({ dockPosition }),
    }),
    {
      name: `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''}radio`,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ freq: state.freq, volume: state.volume, dockPosition: state.dockPosition }),
    },
  ),
)
