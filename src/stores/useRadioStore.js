'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { RADIO_FREQ_MAX, RADIO_FREQ_MIN } from '@/config/radio'

// The docked radio's default spot: the top-right corner, 12px in from both edges (RadioDock's EDGE)
export const DOCK_TOP_RIGHT = { h: 'right', dx: 12, v: 'top', dy: 12, corner: 'top-right' }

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
      // True while the tuned track's file is starting or the stream waits for more of it
      buffering: false,
      // Bumped after a purchase, upload or tip so every view refetches the dial and station
      revision: 0,
      // Where the docked radio sits, anchored to its nearest edges; null is its place on top of "+"
      dockPosition: DOCK_TOP_RIGHT,

      setFreq: (freq) => set({ freq: Math.min(RADIO_FREQ_MAX, Math.max(RADIO_FREQ_MIN, Math.round(freq))) }),
      setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),
      setPowered: (powered) => set({ powered, ...(powered ? {} : { signal: 'off', nowPlaying: null, buffering: false }) }),
      togglePower: () =>
        set((state) => ({ powered: !state.powered, ...(state.powered ? { signal: 'off', nowPlaying: null, buffering: false } : {}) })),
      setSignal: (signal, nowPlaying = null) => set({ signal, nowPlaying }),
      setBuffering: (buffering) => set({ buffering }),
      bumpRevision: () => set((state) => ({ revision: state.revision + 1 })),
      setDockPosition: (dockPosition) => set({ dockPosition }),
    }),
    {
      name: `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''}radio`,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ freq: state.freq, volume: state.volume, dockPosition: state.dockPosition }),
      // v1: the default moved from on top of "+" to the top-right, so a save still on the old default follows it
      version: 1,
      migrate: (saved, version) => (version < 1 && saved && !saved.dockPosition ? { ...saved, dockPosition: DOCK_TOP_RIGHT } : saved),
    },
  ),
)
