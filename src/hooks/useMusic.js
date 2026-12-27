'use client'

/**
 * @file hooks/useMusic.js
 * @description Everything the browser reads and changes about music. Lists are read once and shared;
 * making and liking songs uses the sign-in that chat, Apps and Stocks have, so a wallet signs once.
 */

import { useCallback, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import useSWRInfinite, { unstable_serialize as nameOfLongList } from 'swr/infinite'
import { toast } from '@/components/NextToast'
import { useStocksSession } from '@/hooks/stocks/useStocksSession'
import { useClientMounted } from '@/hooks/useClientMount'
import { createSpots } from '@/hooks/useSpots'
import { clearChatToken } from '@/lib/chatApi'
import { createCoinOrders } from '@/lib/coinOrders'
import { sendUpload } from '@/lib/ipfs'
import { pause, playSongs, resume } from '@/lib/music/player'
import { isUserRejection } from '@/lib/walletErrors'
import { useAlbumState } from '@/stores/useMusicStore'

export const MUSIC_URL = '/api/v1/music'
/** Spots in the Featured row of Music (hooks/useSpots.js). */
export const MUSIC_SPOTS = createSpots({ url: `${MUSIC_URL}/feature`, storageKey: 'hup:music-feature-orders' })
/** Payments for songs made with AI. */
export const SONG_ORDERS_URL = `${MUSIC_URL}/orders`
export const SONG_ORDERS = createCoinOrders({ storageKey: 'hup:music-song-orders', confirmUrl: `${SONG_ORDERS_URL}/confirm` })
const QUIET = { revalidateOnFocus: false }
const NONE = []
// What this browser changed has to show at once, so for as long as an old answer may lie in its own
// cache (PUBLIC in lib/music/http.js) it asks past that
const STALE_MS = 90_000
let changedAt = -STALE_MS

const noAnswer = () => {
  throw new Error('Hup did not answer. Check your connection and try again')
}

/**
 * A request with JSON, or with a form that has a file in it, whose way to Hup `onProgress` hears, 0 to 1.
 * Throws with `status`, and `problems` when a form was filled in wrong.
 */
export const musicRequest = async (url, { session, method, body, onProgress } = {}) => {
  const asked = session && { Authorization: `Bearer ${session}` }
  const response = await (body instanceof FormData
    ? sendUpload({ method, url, body, headers: { ...asked }, onProgress })
    : fetch(url, {
        method,
        cache: performance.now() - changedAt < STALE_MS ? 'reload' : 'default',
        headers: { ...(body && { 'Content-Type': 'application/json' }), ...asked },
        body: body && JSON.stringify(body),
      })
  ).catch(noAnswer)
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) throw Object.assign(new Error(json?.error || 'Something went wrong. Try again in a moment'), { status: response.status, problems: json?.problems })
  return json.data
}

// --- Lists everyone sees ---

/**
 * Songs, a page at a time.
 * @param {{ sort?: 'new' | 'popular' | 'featured', search?: string, owner?: string }} [filter] Null reads nothing.
 */
export function useSongs(filter, initial) {
  const { data, error, isLoading, isValidating, size, setSize } = useSWRInfinite(
    (page, previous) => (filter && (page === 0 || previous?.hasMore) ? `${MUSIC_URL}?${new URLSearchParams({ sort: filter.sort ?? 'new', q: filter.search ?? '', ...(filter.owner && { owner: filter.owner }), page: page + 1 })}` : null),
    (url) => musicRequest(url),
    { ...QUIET, revalidateFirstPage: false, keepPreviousData: true, fallbackData: initial && [initial] },
  )
  return {
    songs: data ? data.flatMap(({ songs }) => songs) : NONE,
    hasMore: Boolean(data?.at(-1)?.hasMore),
    showMore: () => setSize(size + 1),
    isLoading,
    isLoadingMore: isValidating && Boolean(data) && data.length < size,
    error: data ? null : error,
  }
}

export function useArtists(search = '', initial) {
  const { data, error, isLoading } = useSWR(`${MUSIC_URL}/artists?${new URLSearchParams({ q: search })}`, (url) => musicRequest(url), { ...QUIET, keepPreviousData: true, fallbackData: initial })
  return { artists: data?.artists ?? NONE, hasMore: Boolean(data?.hasMore), error: data ? null : error, isLoading }
}

/** Albums that have a song out, or those a search leaves. */
export function useAlbums({ search = '', owner } = {}, initial) {
  const { data, isLoading } = useSWR(`${MUSIC_URL}/albums?${new URLSearchParams({ q: search, ...(owner && { owner: owner.toLowerCase() }) })}`, (url) => musicRequest(url), { ...QUIET, keepPreviousData: true, fallbackData: initial })
  return { albums: data?.albums ?? NONE, isLoading }
}

/** The songs of an album that are out, in their order. */
export const readAlbumSongs = async (id) => (await musicRequest(`${MUSIC_URL}/albums/${id}`)).songs

/** An album behind one button: what it is doing, and a press on it. Its songs are read with the press. */
export function useAlbumPlay(id) {
  const state = useAlbumState(id)
  const [isReading, setIsReading] = useState(false)

  const press = async () => {
    if (isReading) return
    if (state === 'playing' || state === 'loading') return pause()
    if (state !== 'idle') return resume()
    setIsReading(true)
    try {
      playSongs(await readAlbumSongs(id))
    } catch (error) {
      toastError(error)
    } finally {
      setIsReading(false)
    }
  }

  return { state: isReading ? 'loading' : state, press }
}

/** The artists of one wallet that have a song out, and how many songs those are together. */
export function useArtistsOf(owner) {
  const { data } = useSWR(owner ? `${MUSIC_URL}/artists?${new URLSearchParams({ owner: owner.toLowerCase() })}` : null, (url) => musicRequest(url), QUIET)
  const artists = data?.artists ?? NONE
  return { artists, isLoaded: Boolean(data), songs: artists.reduce((sum, { songs }) => sum + songs, 0) }
}

/** One song with its words. Without an id, nothing is read. */
export function useSong(id, initial) {
  return useSWR(id ? `${MUSIC_URL}/songs/${id}` : null, (url) => musicRequest(url), {
    ...QUIET,
    fallbackData: initial,
    // A song that is not there does not come back by asking again
    shouldRetryOnError: (error) => !(error?.status >= 400 && error.status < 500),
    errorRetryCount: 2,
  })
}

// --- Your own ---

/** The wallet that is connected, and requests in its name. */
export function useMusicSession() {
  const { wallet, session, signingIn, signIn } = useStocksSession('music')
  const mounted = useClientMounted()

  /** Signs in first when needed. Gives null when there is no wallet to sign in with: the window to connect one is open. */
  const request = useCallback(
    async (url, init) => {
      const token = session ?? (await signIn())
      if (!token) return null
      try {
        return await musicRequest(url, { ...init, session: token })
      } catch (error) {
        if (error.status !== 401) throw error
        // The session has run out
        clearChatToken(wallet)
        const fresh = await signIn()
        return fresh ? musicRequest(url, { ...init, session: fresh }) : null
      }
    },
    [session, signIn, wallet],
  )

  return { wallet: mounted ? wallet : null, session: mounted ? session : null, isReady: mounted, signingIn, signIn, request }
}

/** What the signed-in wallet has made, and whether it may make more. */
export function useMine() {
  const { session, wallet } = useMusicSession()
  const { data, error, isLoading, mutate } = useSWR(session ? [`${MUSIC_URL}/mine`, wallet] : null, ([url]) => musicRequest(url, { session }), {
    // While a song is made, somebody waits for it
    refreshInterval: (latest) => (latest?.songs.some(({ status }) => status === 'making') ? 4000 : 0),
  })
  return { artists: data?.artists ?? NONE, songs: data?.songs ?? NONE, albums: data?.albums ?? NONE, allowance: data?.allowance ?? null, isLoading, error: data ? null : error, refresh: mutate }
}

const LONG_LIST = nameOfLongList(() => MUSIC_URL)

/** Reads every loaded list again; call it after changing a song, an album or an artist. */
export function useMusicRefresh() {
  const { cache, mutate } = useSWRConfig()
  return useCallback(async () => {
    changedAt = performance.now()
    // A list that comes in pages reads only those again that are gone. Until then it shows what it has
    await mutate((key) => typeof key === 'string' && key.startsWith(`${MUSIC_URL}?`), undefined, { revalidate: false })
    const longLists = [...cache.keys()].filter((key) => key.startsWith(LONG_LIST))
    await Promise.all([mutate((key) => `${Array.isArray(key) ? key[0] : key}`.includes(MUSIC_URL)), ...longLists.map((key) => mutate(key))])
  }, [cache, mutate])
}

// --- Likes ---

const likedKey = (wallet) => (wallet ? `${MUSIC_URL}/liked?wallet=${wallet}` : null)

export function useLikedSongs() {
  const { wallet, isReady } = useMusicSession()
  const { data, error, isLoading } = useSWR(likedKey(wallet), (url) => musicRequest(url), QUIET)
  return { wallet, songs: data?.songs ?? NONE, isLoading: isLoading || !isReady, error: data ? null : error }
}

/** Says what went wrong, unless the person themself said no to their wallet. */
export const toastError = (error) => {
  if (!isUserRejection(error)) toast(error.message, 'error')
}

/** Whether the connected wallet likes a song, how many do, and a press on its heart. */
export function useSongLike(song) {
  const { wallet, request } = useMusicSession()
  const { mutate } = useSWRConfig()
  const { data } = useSWR(likedKey(wallet), (url) => musicRequest(url), QUIET)
  // The count of every place this song is shown at
  const { data: likes = song.likes, mutate: setLikes } = useSWR(`music-likes-${song.id}`, null)
  const liked = Boolean(data?.songs.some(({ id }) => id === song.id))

  const toggle = async () => {
    const show = (isLiked) => {
      setLikes(Math.max(0, likes + (isLiked === liked ? 0 : isLiked ? 1 : -1)), { revalidate: false })
      mutate(likedKey(wallet), (now) => ({ songs: [...(isLiked ? [song] : []), ...(now?.songs ?? []).filter(({ id }) => id !== song.id)] }), { revalidate: false })
    }
    // At once; the answer only corrects it
    if (wallet) show(!liked)
    try {
      const answer = await request(`${MUSIC_URL}/songs/${song.id}/like`, { method: liked ? 'DELETE' : 'PUT' })
      if (answer) setLikes(answer.likes, { revalidate: false })
    } catch (error) {
      if (wallet) show(liked)
      toastError(error)
    }
  }

  return { liked, likes, toggle }
}
