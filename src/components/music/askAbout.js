/**
 * @file components/music/askAbout.js
 * @description What a menu does about a song, an album or an artist from anywhere: copy its link, or
 * open a window to post about it, to tip its artist, to feature it, to edit it or to report it. MusicHost
 * shows those, so that a list of songs does not carry a window in every row.
 */

import { create } from 'zustand'
import { toast } from '@/components/NextToast'

export const useAsked = create(() => ({ asked: null }))

export const postAbout = (song) => useAsked.setState({ asked: { what: 'post', song } })

/**
 * @param {{ id: number, name: string, picture: string | null }} artist
 * @param {Object | null} [song] The song it is for.
 */
export const tipArtist = (artist, song = null) => useAsked.setState({ asked: { what: 'tip', artist, song } })

/** Only for the one who made it, as are the next three. */
export const showTips = (artist) => useAsked.setState({ asked: { what: 'tips', artist } })

/** @param {Object | null} [song] Without one, they choose from the songs they have out. */
export const featureSong = (song = null) => useAsked.setState({ asked: { what: 'feature', song } })

export const editSong = (song) => useAsked.setState({ asked: { what: 'song', song } })

/** @param {Object | null} [album] Without one, a new one is made. */
export const editAlbum = (album = null) => useAsked.setState({ asked: { what: 'album', album } })

/** @param {{ kind: 'song' | 'album' | 'artist', subject: number, title: string }} about As ReportSheet takes it. */
export const reportAbout = (about) => useAsked.setState({ asked: { what: 'report', about } })

export const shutAsked = () => useAsked.setState({ asked: null })

/**
 * @param {string} path From the root of the site.
 * @param {string} done What to say about it.
 */
export const copyLink = async (path, done) => {
  try {
    await navigator.clipboard.writeText(new URL(path, window.location.origin).href)
    toast(done, 'success')
  } catch {
    toast('The link could not be copied.', 'error')
  }
}
