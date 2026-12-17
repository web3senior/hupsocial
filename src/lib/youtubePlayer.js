/**
 * @file lib/youtubePlayer.js
 * @description YouTube's IFrame Player API, loaded once on first use (browser only). Resolves with
 * `window.YT` once its players can be made.
 */

const API_URL = 'https://www.youtube.com/iframe_api'

let loading = null

/** @returns {Promise<any>} window.YT */
export function loadYouTube() {
  if (typeof window === 'undefined') return Promise.reject(new Error('YouTube plays in the browser only'))
  if (window.YT?.Player) return Promise.resolve(window.YT)
  loading ??= new Promise((resolve, reject) => {
    // Something else on the page may be waiting on the same API: keep its callback going
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      resolve(window.YT)
    }
    const script = document.createElement('script')
    script.src = API_URL
    script.async = true
    script.onerror = () => {
      loading = null
      script.remove()
      reject(new Error('YouTube could not be reached'))
    }
    document.head.appendChild(script)
  })
  return loading
}

/** The player states YouTube reports. */
export const YT_STATE = { unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 }
