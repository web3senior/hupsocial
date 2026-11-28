import en from './en'
import zhCN from './zh-CN'
import zhTW from './zh-TW'
import fa from './fa'
import ar from './ar'
import es from './es'
import tr from './tr'
import ru from './ru'

// ■■■ Interface Language Catalogue ■■■

// The language Hup's own chrome (sidebar, More menu) is shown in. Separate from the post
// translation target in languageHelper.js: a reader can keep an English interface while
// translating posts into Persian, the same split X makes between display and content language.
//
// The UP browser extension keeps its language choice to itself — neither the provider nor
// LSP3 metadata exposes it — so the browser's language is the closest signal Hup can read.
export const DEFAULT_UI_LANGUAGE = 'en'

// Stored instead of a code when the reader has not picked: follow the browser
export const AUTO_UI_LANGUAGE = 'auto'

export const UI_LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '中文（简体）' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', nativeName: '中文（繁體）' },
  { code: 'fa', name: 'Persian', nativeName: 'فارسی' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
]

export const UI_LANGUAGE_CODES = UI_LANGUAGES.map((language) => language.code)

const TABLES = { en, 'zh-CN': zhCN, 'zh-TW': zhTW, fa, ar, es, tr, ru }

// Traditional script is what Taiwan, Hong Kong and Macau read; every other Chinese tag
// (zh, zh-Hans, zh-SG…) gets Simplified
const TRADITIONAL_CHINESE = /^zh-(hant|tw|hk|mo)\b/i

const matchTag = (tag) => {
  if (!tag) return null
  if (/^zh\b/i.test(tag)) return TRADITIONAL_CHINESE.test(tag) ? 'zh-TW' : 'zh-CN'

  const base = tag.split('-')[0].toLowerCase()
  return UI_LANGUAGE_CODES.includes(base) ? base : null
}

/**
 * The first supported language in the reader's browser preference list.
 * @param {readonly string[]} tags BCP 47 tags, most preferred first (navigator.languages).
 * @returns {string} a code from UI_LANGUAGE_CODES
 */
export const detectUiLanguage = (tags) => {
  for (const tag of tags) {
    const match = matchTag(tag)
    if (match) return match
  }
  return DEFAULT_UI_LANGUAGE
}

/**
 * Look a string up in one language, falling back to English, then to `fallback`.
 * `{name}` placeholders are filled from `vars`.
 * @param {string} language
 * @param {string} key
 * @param {Record<string, string | number>} [vars]
 * @param {string} [fallback] Shown when no table has the key, e.g. a brand name.
 * @returns {string}
 */
export const translateUi = (language, key, vars, fallback) => {
  const template = TABLES[language]?.[key] ?? en[key] ?? fallback ?? key
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match))
}
