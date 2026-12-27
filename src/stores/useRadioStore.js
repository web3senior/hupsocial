'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { RADIO_FREQ_MAX, RADIO_FREQ_MIN } from '@/config/radio'

// Top gap for the radio's top-right spot: clears the 70px header (--header-height) and the antenna
export const DOCK_TOP_CLEARANCE = 96
// The docked radio's default spot: top-right, 12px in from the side (RadioDock's EDGE), below the header
export const DOCK_TOP_RIGHT = { h: 'right', dx: 12, v: 'top', dy: DOCK_TOP_CLEARANCE, corner: 'top-right' }

/**
 * Hup Radio's player state, shared by the /radio page, the docked radio (RadioDock) and the engine in
 * ClientLayout that owns the one <audio> element. Only the dial position, volume, where the
 * docked radio was dragged and its size (full or mini) persist:
 * power always starts off, because browsers refuse audio that starts without a click.
 */
export const useRadioStore = create(
  persist(
    (set) => ({
      freq: 999,
      volume: 0.8,
      powered: false,
      // Silent for a moment, with the power still on, while something short plays (a talking intro)
      held: false,
      // What the engine is doing right now: 'off' | 'tuning' | 'locked' | 'static' | 'offair'
      signal: 'off',
      nowPlaying: null,
      // True while the tuned track's file is starting or the stream waits for more of it
      buffering: false,
      // Bumped after a purchase, upload or tip so every view refetches the dial and station
      revision: 0,
      // Where the docked radio sits, anchored to its nearest edges; null is its place on top of "+"
      dockPosition: DOCK_TOP_RIGHT,
      // The docked radio's size: 'full' (the tabletop set) or 'mini' (one small row)
      dockStyle: 'full',

      setFreq: (freq) => set({ freq: Math.min(RADIO_FREQ_MAX, Math.max(RADIO_FREQ_MIN, Math.round(freq))) }),
      setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),
      setPowered: (powered) => set({ powered, held: false, ...(powered ? {} : { signal: 'off', nowPlaying: null, buffering: false }) }),
      togglePower: () =>
        set((state) => ({ powered: !state.powered, held: false, ...(state.powered ? { signal: 'off', nowPlaying: null, buffering: false } : {}) })),
      setHeld: (held) => set({ held }),
      setSignal: (signal, nowPlaying = null) => set({ signal, nowPlaying }),
      setBuffering: (buffering) => set({ buffering }),
      bumpRevision: () => set((state) => ({ revision: state.revision + 1 })),
      setDockPosition: (dockPosition) => set({ dockPosition }),
      setDockStyle: (dockStyle) => set({ dockStyle: dockStyle === 'mini' ? 'mini' : 'full' }),
    }),
    {
      name: `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''}radio`,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ freq: state.freq, volume: state.volume, dockPosition: state.dockPosition, dockStyle: state.dockStyle }),
      // v1: the default moved from on top of "+" to the top-right, so a save still on the old default follows it
      // v2: the top-right spot moved below the header, so a save still on the old top-right corner follows it
      version: 2,
      migrate: (saved, version) => {
        if (!saved) return saved
        if (version < 1 && !saved.dockPosition) return { ...saved, dockPosition: DOCK_TOP_RIGHT }
        if (version < 2 && saved.dockPosition?.corner === 'top-right') return { ...saved, dockPosition: DOCK_TOP_RIGHT }
        return saved
      },
    },
  ),
)
