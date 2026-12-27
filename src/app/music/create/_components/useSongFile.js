'use client'

import { useEffect, useRef, useState } from 'react'
import { prepareSong } from '@/lib/music/songFile'

const EMPTY = { name: '', isReading: false, share: null, file: null, seconds: 0, trouble: '' }

/**
 * The file somebody picked, on its way to being an MP3 that can be sent. It is made ready right away, so that
 * nobody waits for that later.
 * @returns {{ name: string, isReading: boolean, share: number|null, file: Blob|null, seconds: number, trouble: string, pick: (picked: File) => void }}
 *   `share` is how much of it is an MP3 by now, 0 to 1, or null when it needs no making.
 */
export default function useSongFile() {
  const [state, setState] = useState(EMPTY)
  const work = useRef(null)

  useEffect(() => () => work.current?.abort(), [])

  const pick = async (picked) => {
    work.current?.abort()
    const { signal } = (work.current = new AbortController())
    setState({ ...EMPTY, name: picked.name, isReading: true })
    try {
      const ready = await prepareSong(picked, { signal, onProgress: (share) => setState((now) => ({ ...now, share: Math.floor(share * 100) / 100 })) })
      if (!signal.aborted) setState({ ...EMPTY, name: picked.name, ...ready })
    } catch (error) {
      // Another file was picked in the meantime
      if (!signal.aborted) setState({ ...EMPTY, trouble: error.message })
    }
  }

  return { ...state, pick }
}
