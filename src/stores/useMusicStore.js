'use client'

import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { currentSong, EMPTY_QUEUE } from '@/lib/music/queue'

/**
 * What the music player is doing, for the bar, the big player and every song on a page. Only
 * lib/music/player.js changes it, because that is where the sound is. The browser remembers how a
 * person likes to listen, not what they listened to.
 */
export const useMusicStore = create(
  persist(
    () => ({
      queue: EMPTY_QUEUE,
      // 'loading' | 'playing' | 'paused' | 'failed'
      state: 'paused',
      // Seconds into the song
      time: 0,
      // Whether the big player is open, and what it shows beside the record: 'words' | 'next'
      isOpen: false,
      view: 'words',
      volume: 1,
      muted: false,
      shuffle: false,
      // 'off' | 'all' | 'one'
      repeat: 'off',
    }),
    {
      name: `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''}music`,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ volume, shuffle, repeat }) => ({ volume, shuffle, repeat }),
    },
  ),
)

/** The song in the player, or null. */
export const useCurrentSong = () => useMusicStore(({ queue }) => currentSong(queue))

/** What one song on a page is doing: 'idle' while another one, or none, is in the player. */
export const useSongState = (id) => useMusicStore(({ queue, state }) => (currentSong(queue)?.id === id ? state : 'idle'))

/** The same with where it is: the seconds played, and those as a share of the song. */
export const useSongProgress = (song) => {
  const state = useSongState(song.id)
  const time = useMusicStore((now) => (state === 'idle' ? 0 : now.time))
  return { state, time, progress: Math.min(1, time / song.seconds) }
}

/** The same for an album, while one of its songs is in the player. */
export const useAlbumState = (id) => useMusicStore(({ queue, state }) => (currentSong(queue)?.album?.id === id ? state : 'idle'))

/** For a list of songs behind one button: which of them is in the player, and what it is doing. */
export const useListState = (songs) => {
  const playing = useMusicStore(({ queue }) => songs.find(({ id }) => id === currentSong(queue)?.id))
  const state = useMusicStore((now) => (playing ? now.state : 'idle'))
  return { playing, state }
}
