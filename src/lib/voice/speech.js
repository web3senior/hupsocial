/**
 * @file lib/voice/speech.js
 * @description Listening and speaking for the voice assistant, on the browser's own engines: free,
 * no key. This is the only file that knows which engine is used; to move to Whisper or Piper on
 * our own server, keep these exports and change what is behind them.
 *
 * Chrome's recogniser sends the audio to Google; nothing reaches Hup but the finished text.
 */

import { isIosAppWebView } from '@/lib/inAppBrowser'
import { checkIsEnglish } from '@/lib/languageHelper'
import { splitSpeech } from './commands'

const LOCALES = {
  en: 'en-US',
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  fa: 'fa-IR',
  ar: 'ar-SA',
  es: 'es-ES',
  tr: 'tr-TR',
  ru: 'ru-RU',
}

/** The speech locale for an interface language, keeping the reader's region (en-GB) when it fits. */
export const speechLocale = (language) => {
  const own = (navigator.languages ?? []).find((tag) => tag.includes('-') && tag.split('-')[0] === language)
  return own ?? LOCALES[language] ?? 'en-US'
}

const SCRIPTS = [
  [/[\u3040-\u30ff]/, 'ja-JP'],
  [/\p{Script=Hangul}/u, 'ko-KR'],
  [/\p{Script=Han}/u, 'zh-CN'],
  [/[پچژگ]/, 'fa-IR'],
  [/\p{Script=Arabic}/u, 'ar-SA'],
  [/\p{Script=Cyrillic}/u, 'ru-RU'],
  [/\p{Script=Hebrew}/u, 'he-IL'],
  [/\p{Script=Devanagari}/u, 'hi-IN'],
  [/\p{Script=Thai}/u, 'th-TH'],
  [/\p{Script=Greek}/u, 'el-GR'],
]

/**
 * The speech locale for a text, judged by its script. Latin text that isn't English could be any of
 * dozens of languages, so it takes the reader's own.
 */
export const speechLocaleFor = (text, language) => {
  // Mostly-Latin text with one foreign word stays with a Latin voice
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0
  if (latin * 2 < letters) {
    // The reader's own Chinese (Traditional or Simplified) is the better guess for Han text
    const locale = SCRIPTS.find(([script]) => script.test(text))?.[1]
    return locale === 'zh-CN' && language === 'zh-TW' ? 'zh-TW' : (locale ?? speechLocale(language))
  }
  return speechLocale(checkIsEnglish(text) ? 'en' : language)
}

const recognitionClass = () => (typeof window === 'undefined' ? null : (window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null))

export const canListen = () => Boolean(recognitionClass())

const LISTEN_ERRORS = {
  'not-allowed': 'Microphone access is blocked. Allow it for this site, or type instead.',
  'audio-capture': 'No microphone was found. You can type instead.',
  network: 'Speech recognition could not be reached. You can type instead.',
  'language-not-supported': 'Speech recognition does not know this language yet. You can type instead.',
}

// On iPhone only Safari may use Apple's recogniser, and only with Siri or Dictation on. Other apps'
// browsers still expose the API, so canListen() passes there and starting it is what fails.
const serviceBlockedMessage = () =>
  isIosAppWebView()
    ? 'Voice doesn’t work inside this app. Open Hup in Safari, or type instead.'
    : 'Voice isn’t available in this browser. Try Chrome, or on iPhone, Safari with Dictation turned on. You can also type.'

/**
 * Listen for one sentence. Ends by itself at a pause, or on stop().
 * @param {Object} options
 * @param {string} options.locale
 * @param {(text: string) => void} options.onText What has been heard so far.
 * @param {(text: string) => void} options.onDone The full sentence; empty when nothing was heard.
 * @param {(message: string) => void} options.onError
 * @returns {{stop: Function, cancel: Function}} stop() keeps what was heard, cancel() drops it.
 */
export const listen = ({ locale, onText, onDone, onError }) => {
  const Recognition = recognitionClass()
  const recognition = new Recognition()
  recognition.lang = locale
  recognition.interimResults = true
  recognition.continuous = false

  let heard = ''
  let settled = false
  const settle = (callback, value) => {
    if (settled) return
    settled = true
    callback(value)
  }

  recognition.onresult = (event) => {
    if (settled) return
    heard = Array.from(event.results, (result) => result[0].transcript).join('').trim()
    onText(heard)
  }
  // "no-speech" and "aborted" are not failures: the end event reports them as an empty sentence
  recognition.onerror = (event) => {
    const message = event.error === 'service-not-allowed' ? serviceBlockedMessage() : LISTEN_ERRORS[event.error]
    if (message) settle(onError, message)
  }
  // Safari can end without ever marking a result final, so the last text heard is the answer
  recognition.onend = () => settle(onDone, heard)

  try {
    recognition.start()
  } catch {
    settle(onError, 'The microphone could not be started. You can type instead.')
  }

  return {
    stop: () => recognition.stop(),
    cancel: () => {
      settled = true
      recognition.abort()
    },
  }
}

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window

// Held here because Chrome drops an utterance nothing references, and its end event with it
let current = null
let unlocked = false

// Who is speaking, so a post's own control can show "Stop"
const listeners = new Set()
const setCurrent = (next) => {
  current = next
  listeners.forEach((listener) => listener())
}

export const subscribeSpeech = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const getSpeechOwner = () => current?.owner ?? null

export const isSpeaking = () => current !== null

/** Call from a tap: Safari only speaks later if something was spoken during a gesture. */
export const unlockSpeech = () => {
  if (unlocked || !canSpeak()) return
  unlocked = true
  const silent = new SpeechSynthesisUtterance(' ')
  silent.volume = 0
  window.speechSynthesis.speak(silent)
}

export const stopSpeaking = () => {
  if (canSpeak()) window.speechSynthesis.cancel()
  if (current) setCurrent(null)
}

/**
 * Read text aloud, a sentence or so at a time. `onEnd` runs once it finishes or fails, not when
 * stopSpeaking() or another speak() cut it off.
 */
export const speak = (text, { locale, owner = null, onEnd = () => {} }) => {
  stopSpeaking()
  const parts = splitSpeech(text)
  if (!canSpeak() || !parts.length) {
    onEnd()
    return
  }

  const session = { owner, utterances: [] }
  const finish = () => {
    if (current !== session) return
    setCurrent(null)
    onEnd()
  }
  session.utterances = parts.map((part, index) => {
    const utterance = new SpeechSynthesisUtterance(part)
    utterance.lang = locale
    utterance.onerror = finish
    if (index === parts.length - 1) utterance.onend = finish
    return utterance
  })
  setCurrent(session)
  session.utterances.forEach((utterance) => window.speechSynthesis.speak(utterance))
}
