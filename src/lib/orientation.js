'use client'

/**
 * @file lib/orientation.js
 * @description The reader's screen orientation choice (auto, portrait or landscape) and the
 * Screen Orientation API calls that hold it.
 *
 * The web lets a page lock rotation only in narrow cases: Chromium on Android allows it while the
 * page is fullscreen or running as the installed app, and iOS never allows it for any browser. So
 * the choice is saved here as a wish and applied wherever the device lets us. Settings explains
 * the rest (see `orientationSupport`).
 */

import { useSyncExternalStore } from 'react'

const STORAGE_KEY = `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX}screen-orientation`

/** @typedef {'auto' | 'portrait' | 'landscape'} OrientationChoice */

/** @type {OrientationChoice[]} */
export const ORIENTATION_CHOICES = ['auto', 'portrait', 'landscape']

// One module store so Settings and the keeper in ClientLayout see the same value, plus
// cross-tab sync through the storage event: the same shape as useAutoplayPreference
const listeners = new Set()
let choice

const notify = () => listeners.forEach((listener) => listener())

const readChoice = () => {
  const stored = localStorage.getItem(STORAGE_KEY)
  return ORIENTATION_CHOICES.includes(stored) ? stored : 'auto'
}

const handleStorage = (event) => {
  if (event.key && event.key !== STORAGE_KEY) return
  choice = readChoice()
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
  if (choice === undefined) choice = readChoice()
  return choice
}

const getServerSnapshot = () => 'auto'

/**
 * Save the orientation choice and tell every reader of it.
 * @param {OrientationChoice} value
 */
export const setOrientationPreference = (value) => {
  if (!ORIENTATION_CHOICES.includes(value)) return
  localStorage.setItem(STORAGE_KEY, value)
  choice = value
  notify()
}

/**
 * The saved orientation choice; 'auto' until the reader picks one.
 * @returns {OrientationChoice}
 */
export const useOrientationPreference = () => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const isTouchDevice = () => window.matchMedia('(pointer: coarse)').matches

const isInstalled = () =>
  ['standalone', 'fullscreen', 'minimal-ui'].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches)

/**
 * Why a lock can or can't hold here, so Settings can say what to do instead.
 * @returns {'ok' | 'ios' | 'desktop' | 'install' | 'unsupported'}
 */
export const orientationSupport = () => {
  if (isIos()) return 'ios'
  if (!isTouchDevice()) return 'desktop'
  if (typeof screen.orientation?.lock !== 'function') return 'unsupported'
  if (!isInstalled() && !document.fullscreenElement) return 'install'
  return 'ok'
}

/**
 * Lock the screen to the choice, or release it for 'auto'. Never throws: a browser that refuses
 * just keeps turning with the device.
 * @param {OrientationChoice} value
 * @returns {Promise<boolean>} whether the lock now holds (always true for 'auto')
 */
export const applyOrientation = async (value) => {
  const orientation = typeof screen !== 'undefined' ? screen.orientation : undefined
  if (!orientation) return value === 'auto'

  if (value === 'auto') {
    try {
      orientation.unlock?.()
    } catch {
      // Nothing was locked
    }
    return true
  }

  try {
    await orientation.lock(value)
    return true
  } catch {
    return false
  }
}

/**
 * Whether the Island can offer "Play in landscape": a touch screen whose browser does
 * fullscreen and orientation locks (Android Chromium; never iOS).
 * @returns {boolean}
 */
export const canPlayLandscape = () =>
  typeof document !== 'undefined' &&
  Boolean(document.fullscreenEnabled) &&
  typeof screen.orientation?.lock === 'function' &&
  !isIos() &&
  isTouchDevice()

/**
 * Go fullscreen and turn to landscape. Call it from a tap: fullscreen needs a user gesture.
 * @returns {Promise<boolean>} whether the page went fullscreen
 */
export const enterLandscapePlay = async () => {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
  } catch {
    return false
  }
  await applyOrientation('landscape')
  return true
}

/** Leave fullscreen. The keeper puts the saved choice back once fullscreen ends. */
export const exitLandscapePlay = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
  } catch {
    // Already out
  }
}
