/**
 * @file config/islandTv.js
 * @description Island TVs: an island owner buys one for their island and plays a playlist of
 * YouTube videos on it, in step for everyone watching (lib/islandTv.js). Pure, shared by the
 * browser and the server.
 */

/**
 * What a TV costs (USD, paid in a network's coin like an island level).
 */
export const TV_PRICE_USD = 10

/** The most videos a TV's playlist holds. */
export const TV_PLAYLIST_MAX = 25

/** How far a viewer's player may drift from the island's clock before it's put back, in seconds. */
export const TV_DRIFT_SECONDS = 4

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/

/**
 * A YouTube video's id from a link someone pasted (watch, youtu.be, shorts, embed, live or music
 * links) or a bare id, or null when it isn't one.
 * @param {string} text
 */
export function youtubeId(text) {
  const value = String(text ?? '').trim()
  if (YOUTUBE_ID_RE.test(value)) return value
  let url
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '')
  let id = null
  if (host === 'youtu.be') id = url.pathname.split('/')[1]
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] ?? null
  }
  return id && YOUTUBE_ID_RE.test(id) ? id : null
}

/** A video's still, from YouTube's image host. */
export const youtubeThumb = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`

/**
 * Where a TV's playback is at `nowMs`: which video and how many seconds in. A playing TV moves on
 * through its playlist (round to the start again) by the lengths it knows; a video whose length
 * isn't known yet holds the screen until the owner skips it or a player reports its length.
 * @param {{ playlist: Array<{ id: string, title: string, seconds?: number|null }>, idx: number, startedMs: number, pausedAt: number|null }} tv
 * @param {number} nowMs
 * @returns {{ index: number, video: object, offset: number, playing: boolean }|null}
 */
export function tvNow(tv, nowMs) {
  const list = tv?.playlist ?? []
  if (!list.length) return null
  let index = Math.min(Math.max(0, Number(tv.idx) || 0), list.length - 1)
  if (tv.pausedAt != null) return { index, video: list[index], offset: Math.max(0, Number(tv.pausedAt)), playing: false }
  let offset = Math.max(0, (nowMs - Number(tv.startedMs)) / 1000)
  // Whole rounds of the playlist, when every length is known, are skipped in one step
  const round = list.every((video) => video.seconds > 0) ? list.reduce((total, video) => total + video.seconds, 0) : 0
  if (round) offset %= round
  for (let steps = 0; steps < list.length; steps++) {
    const length = Number(list[index].seconds) || 0
    if (!length || offset < length) break
    offset -= length
    index = (index + 1) % list.length
  }
  return { index, video: list[index], offset, playing: true }
}
