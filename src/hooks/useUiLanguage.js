'use client'

import { useCallback, useSyncExternalStore } from 'react'
import { AUTO_UI_LANGUAGE, DEFAULT_UI_LANGUAGE, UI_LANGUAGE_CODES, detectUiLanguage, translateUi } from '@/lib/uiStrings'

const STORAGE_KEY = `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX}ui-language`

// The sidebar and the Settings picker both read this, so it lives in a module store — the
// same shape usePreferredLanguage uses, which also gets cross-tab sync from the storage event.
const listeners = new Set()
let snapshot

// Storage throws in a locked-down browser rather than returning null; the reader still gets
// their browser's language, it just cannot be overridden for longer than the session
const readStored = () => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored && UI_LANGUAGE_CODES.includes(stored) ? stored : AUTO_UI_LANGUAGE
  } catch {
    return AUTO_UI_LANGUAGE
  }
}

// One object per change, so useSyncExternalStore sees a stable reference between changes.
// `choice` is what Settings shows ('auto' or a code); `language` is what actually renders.
const resolve = (choice) => ({
  choice,
  language: choice === AUTO_UI_LANGUAGE ? detectUiLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]) : choice,
})

const notify = () => listeners.forEach((listener) => listener())

const refresh = (choice = readStored()) => {
  snapshot = resolve(choice)
  notify()
}

const handleStorage = (event) => {
  if (event.key && event.key !== STORAGE_KEY) return
  refresh()
}

// A reader on 'auto' who changes their browser language sees the sidebar follow at once
const handleLanguageChange = () => refresh()

const subscribe = (listener) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('storage', handleStorage)
    window.addEventListener('languagechange', handleLanguageChange)
  }

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener('languagechange', handleLanguageChange)
    }
  }
}

const getSnapshot = () => {
  if (snapshot === undefined) snapshot = resolve(readStored())
  return snapshot
}

// The server cannot see the browser, so it renders English and React swaps the reader's
// language in after hydration
const SERVER_SNAPSHOT = { choice: AUTO_UI_LANGUAGE, language: DEFAULT_UI_LANGUAGE }
const getServerSnapshot = () => SERVER_SNAPSHOT

/**
 * Persist the interface language. Pass AUTO_UI_LANGUAGE to follow the browser again.
 * @param {string} choice
 */
export const setUiLanguage = (choice) => {
  try {
    if (choice === AUTO_UI_LANGUAGE) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // The choice still applies for this session
  }
  refresh(UI_LANGUAGE_CODES.includes(choice) ? choice : AUTO_UI_LANGUAGE)
}

/**
 * The language Hup's interface is shown in, and a lookup bound to it.
 * @returns {{ choice: string, language: string, t: (key: string, vars?: object, fallback?: string) => string }}
 */
export const useUiLanguage = () => {
  const { choice, language } = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const t = useCallback((key, vars, fallback) => translateUi(language, key, vars, fallback), [language])

  return { choice, language, t }
}
