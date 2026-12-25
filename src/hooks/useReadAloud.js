'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { canSpeak, getSpeechOwner, speak, stopSpeaking, subscribeSpeech } from '@/lib/voice/speech'

const subscribeNever = () => () => {}

/**
 * Read one piece of the page aloud. Only one thing speaks at a time, so starting another stops this.
 * @param {string} key Identifies the piece, so its own control shows "Stop" while it is read.
 * @returns {{isSupported: boolean, isReading: boolean, read: (text: string, locale: string) => void, stop: Function}}
 */
export function useReadAloud(key) {
  const isSupported = useSyncExternalStore(subscribeNever, canSpeak, () => false)
  const isReading = useSyncExternalStore(subscribeSpeech, () => getSpeechOwner() === key, () => false)

  // Scrolled out of a feed or navigated away: nothing left on screen could stop it
  useEffect(
    () => () => {
      if (getSpeechOwner() === key) stopSpeaking()
    },
    [key],
  )

  return { isSupported, isReading, read: (text, locale) => speak(text, { locale, owner: key }), stop: stopSpeaking }
}

export default useReadAloud
