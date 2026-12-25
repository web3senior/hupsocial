'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''

/** @typedef {'minimized'|'open'|'expanded'} ChatDockMode */
/** @typedef {{status: true, sender: string, body: string}} StatusQuote A Hup status being answered: whose it is and what it says. */

/**
 * The chat dock's mode (a pill, a card, or a taller card) and the newest room message the
 * reader has seen. Persisted so the dock comes back the way it was left, the unread badge counts
 * from the right place, and the room reopens at the line the reader left on.
 */
export const useChatDockStore = create(
  persist(
    (set) => ({
      mode: 'minimized',
      // The size the card had when it was last minimized, which is the size it opens at again
      openMode: 'open',
      lastSeenId: 0,
      // Where the open card was dragged to, as a shift from its corner seat
      offset: { x: 0, y: 0 },
      setOffset: (offset) => set({ offset }),
      // The wallet last seen connected, so a reload can wait for it before painting the room
      lastAddress: null,
      setLastAddress: (lastAddress) => set({ lastAddress }),
      setMode: (mode) => set({ mode }),
      minimize: () => set((state) => (state.mode === 'minimized' ? {} : { mode: 'minimized', openMode: state.mode })),
      open: () => set((state) => (state.mode === 'minimized' ? { mode: state.openMode } : {})),
      toggleExpanded: () => set((state) => ({ mode: state.mode === 'expanded' ? 'open' : 'expanded' })),
      markSeen: (id) => set((state) => (id > state.lastSeenId ? { lastSeenId: id } : {})),
      // The pill's unread count, mirrored for the mobile tab bar's Chat tab. Not persisted
      unread: 0,
      setUnread: (unread) => set({ unread }),
      // Which side of the card is up: the public room, or private messages
      tab: 'room',
      setTab: (tab) => set({ tab }),
      // The wallet whose private conversation is open, null for the list. Not persisted
      dmPeer: null,
      setDmPeer: (dmPeer) => set({ dmPeer, dmQuote: null }),
      // The status of theirs the next message there answers (StatusQuote). It waits here because
      // messages may have to be unlocked first, and goes when the conversation is left. Not persisted
      dmQuote: null,
      setDmQuote: (dmQuote) => set({ dmQuote }),
      // Opens the card on a private conversation, from a profile's Message button or a status's Reply
      openDm: (wallet, dmQuote = null) => set((state) => ({ tab: 'dm', dmPeer: wallet, dmQuote, mode: state.mode === 'minimized' ? state.openMode : state.mode })),
      // Unread private messages, counted by the Messages tab. Not persisted
      dmUnread: 0,
      setDmUnread: (dmUnread) => set({ dmUnread }),
      // Whether the Messages tab holds an open key, and for which wallet; null until the tab says.
      // Not persisted: the key itself lives in sessionStorage (lib/dm/dmIdentity.js)
      dmKeyState: null,
      setDmKeyState: (dmKeyState) => set({ dmKeyState }),
    }),
    {
      name: `${prefix}chat-dock`,
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ mode: state.mode, openMode: state.openMode, lastSeenId: state.lastSeenId, offset: state.offset, lastAddress: state.lastAddress, tab: state.tab }),
      migrate: (persisted) => ({
        tab: persisted?.tab === 'dm' ? 'dm' : 'room',
        mode: persisted?.mode ?? (persisted?.isOpen ? 'open' : 'minimized'),
        openMode: persisted?.openMode ?? 'open',
        lastSeenId: persisted?.lastSeenId ?? 0,
        offset: persisted?.offset ?? { x: 0, y: 0 },
        lastAddress: persisted?.lastAddress ?? null,
      }),
    }
  )
)
