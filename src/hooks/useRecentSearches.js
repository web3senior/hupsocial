'use client'

import { useMemo, useSyncExternalStore } from 'react'

const STORAGE_KEY = 'hup:recent-searches'
const LIMIT = 8

// Recent searches are a per-browser convenience; storage can be missing or throw (private
// windows, blocked site data), and search works the same without it. Read through
// useSyncExternalStore so the server render and hydration agree on an empty list.
const listeners = new Set()

const subscribe = (listener) => {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

// The raw string, so the snapshot stays referentially stable between reads
const getSnapshot = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) || '[]'
  } catch {
    return '[]'
  }
}

const getServerSnapshot = () => '[]'

const parse = (raw) => {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []
  } catch {
    return []
  }
}

const write = (list) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((listener) => listener())
}

export const pushRecentSearch = (query) => {
  const previous = parse(getSnapshot())
  write([query, ...previous.filter((item) => item.toLowerCase() !== query.toLowerCase())].slice(0, LIMIT))
}

export const removeRecentSearch = (query) => write(parse(getSnapshot()).filter((item) => item !== query))

export const clearRecentSearches = () => write([])

/**
 * What this browser searched for, newest first. Shared by the search popup and the results page.
 * @returns {string[]}
 */
export default function useRecentSearches() {
  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  return useMemo(() => parse(raw), [raw])
}
