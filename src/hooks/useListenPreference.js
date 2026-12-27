'use client'

import { useSyncExternalStore } from 'react'

const STORAGE_KEY = `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX}listen-to-posts`

// Every post on the page reads this, so it is a module store kept in step across tabs: the same
// shape as useAutoplayPreference
const listeners = new Set()
let enabled

const notify = () => listeners.forEach((listener) => listener())

// Off unless the reader turned it on
const readPreference = () => localStorage.getItem(STORAGE_KEY) === 'true'

const handleStorage = (event) => {
  if (event.key && event.key !== STORAGE_KEY) return
  enabled = readPreference()
  notify()
}

const subscribe = (listener) => {
  listeners.add(listener)
  window.addEventListener('storage', handleStorage)

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('storage', handleStorage)
  }
}

const getSnapshot = () => {
  if (enabled === undefined) enabled = readPreference()
  return enabled
}

const getServerSnapshot = () => false

/**
 * Persist whether posts offer a Listen button, and update every post on the page.
 * @param {boolean} value
 */
export const setListenPreference = (value) => {
  localStorage.setItem(STORAGE_KEY, String(value))
  enabled = value
  notify()
}

/**
 * Whether posts offer a Listen button.
 * @returns {boolean}
 */
export const useListenPreference = () => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
