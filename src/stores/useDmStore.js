'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''

/**
 * What this device remembers about private conversations, per wallet: how far each one has been
 * read, and which peers have already been told a conversation exists. It stays on the device on
 * purpose: a read position sent to the server would say which conversations one browser follows.
 */
export const useDmStore = create(
  persist(
    (set) => ({
      // wallet → topic → newest message id read
      read: {},
      markRead: (wallet, topics, id) =>
        set((state) => {
          const mine = state.read[wallet] ?? {}
          if (!topics.some((topic) => id > (mine[topic] ?? 0))) return {}
          const next = { ...mine }
          for (const topic of topics) next[topic] = Math.max(next[topic] ?? 0, id)
          return { read: { ...state.read, [wallet]: next } }
        }),
      // wallet → topics whose peer has been sent a request
      announced: {},
      markAnnounced: (wallet, topic) =>
        set((state) => {
          const mine = state.announced[wallet] ?? []
          return mine.includes(topic) ? {} : { announced: { ...state.announced, [wallet]: [...mine, topic].slice(-500) } }
        }),
    }),
    { name: `${prefix}dm-state`, version: 1, storage: createJSONStorage(() => localStorage) }
  )
)
