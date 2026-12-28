/**
 * @file lib/voice/commands.js
 * @description Turns a spoken sentence into an app action without asking a model, so the common
 * commands are instant and free. Anything it does not recognise returns null and goes to Hupi.
 * Pure: no DOM, no server imports.
 */

import { ASSISTANT_SPOKEN_NAMES } from '../../config/hupi.js'
import { VOICE_ACTIONS } from '../../config/voiceCommands.js'
import { VOICE_PAGES } from '../../config/voicePages.js'
import { readSwapIntent } from '../swapIntent.js'

const MAX_QUERY_CHARS = 200
const MAX_DRAFT_CHARS = 2000

// Its name, Updraft, as recognisers spell it
const NAME = 'up ?dra(?:ft|ught)'
const POLITE_START = new RegExp(`^(?:(?:hey|hi|ok|okay)\\s+)?(?:${ASSISTANT_SPOKEN_NAMES.join('|')}|${NAME})[\\s,.!]+|^(?:please|can you|could you|would you)\\s+`, 'i')
const POLITE_END = /[\s,]+(?:please|for me|thanks|thank you)$/i

const OPEN = /^(?:open|go to|go|show me|show|take me to|bring me to|navigate to|visit)\s+(?:up\s+)?(.+)$/i
const SEARCH = /^(?:search|look|find)\s+(?:for\s+|up\s+)?(.+)$/i
const DRAFT = /^(?:write|draft|create|make|compose|start|new)\s+(?:(?:a|an|the)\s+)?(?:new\s+)?post(?:\s+(?:saying|that says|with the text)\s*[:,]?\s*(.+))?$/i
const SWAP = /^(?:swap|exchange|convert|trade)\s+(?:(\d[\d.,]*)\s+)?(?:my\s+)?(\$?[a-z]+)\s+(?:to|for|into)\s+(\$?[a-z]+)$/i
const POST_THIS = /^post\s*[:,]\s*(.+)$/i

const whole = (pattern) => new RegExp(`^(?:${pattern})$`, 'i')
const POST = '(?:this|that|it|(?:this|that) one|(?:this|that|the) post)'

// Whole sentences only: "I like this post about…" must never count as a like
const FIXED = [
  [whole(`like|(?:like|love|heart) ${POST}|give ${POST} a (?:like|heart)`), VOICE_ACTIONS.like],
  [whole(`unlike(?: ${POST})?|(?:undo|remove|take back) (?:the|my|that) like`), VOICE_ACTIONS.unlike],
  [whole(`read ${POST}(?: (?:to me|aloud|out loud))*`), VOICE_ACTIONS.read],
  [whole(`reply|comment|(?:reply to|comment on|answer) (?:${POST}|them)`), VOICE_ACTIONS.reply],
  [whole('(?:play|start|turn on|switch on) (?:the |some )?(?:radio|music)|turn (?:the )?(?:radio|music) on'), VOICE_ACTIONS.radio_on],
  [whole('(?:stop|pause|turn off|switch off) (?:the )?(?:radio|music)|turn (?:the )?(?:radio|music) off'), VOICE_ACTIONS.radio_off],
  [whole('turn (?:it|the volume) up|volume up|louder'), VOICE_ACTIONS.volume_up],
  [whole('turn (?:it|the volume) down|volume down|quieter'), VOICE_ACTIONS.volume_down],
  [whole('(?:scroll|page|go) down'), VOICE_ACTIONS.scroll_down],
  [whole('(?:scroll|page|go) up'), VOICE_ACTIONS.scroll_up],
  [whole('(?:scroll to |go to |back to )(?:the )?top'), VOICE_ACTIONS.scroll_top],
  [whole('(?:go )?back'), VOICE_ACTIONS.back],
  // "Open help" is still the page; on its own the word asks for this
  [whole('what can (?:i|you) (?:say|do|ask)|help(?: me)?|(?:show )?(?:me )?(?:the )?(?:voice )?commands'), VOICE_ACTIONS.guide],
  [whole(`(?:(?:hey|hi|open|show me|what is|what[’']s) )?${NAME}`), VOICE_ACTIONS.guide],
  [whole('stop(?: reading| talking)?|cancel|never ?mind|close|be quiet|shut up'), { type: 'dismiss' }],
]

const tidy = (text) => String(text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim()

// Recognisers add their own closing punctuation, in several scripts
const withoutEnding = (text) => text.replace(/[\s.,!?…。！？؟،]+$/u, '')

const pageKey = (text) =>
  withoutEnding(tidy(text))
    .toLowerCase()
    .replace(/^(?:the|my)\s+/, '')
    .replace(/\s+(?:page|tab|screen|section)$/, '')

const findPage = (spoken, labels) => {
  const key = pageKey(spoken)
  if (!key) return null
  return VOICE_PAGES.find((page) => page.names.includes(key) || (labels[page.id] && pageKey(labels[page.id]) === key)) ?? null
}

/**
 * @param {string} text What was heard or typed.
 * @param {Object<string, string>} [labels] Page id to its label in the reader's language.
 * @returns {{type: string}|null}
 */
export const parseVoiceCommand = (text, labels = {}) => {
  let spoken = withoutEnding(tidy(text))
  // "Hey Hoot, can you…" carries two openers
  spoken = spoken.replace(POLITE_START, '').replace(POLITE_START, '').replace(POLITE_END, '').trim()
  if (!spoken) return null

  for (const [pattern, action] of FIXED) if (pattern.test(spoken)) return { ...action }

  const draft = spoken.match(DRAFT) ?? spoken.match(POST_THIS)
  if (draft) return { type: 'draft', text: (draft[1] ?? '').slice(0, MAX_DRAFT_CHARS) }

  const page = findPage(spoken.match(OPEN)?.[1] ?? spoken, labels)
  if (page) return { type: 'open', page: page.id }

  const swap = spoken.match(SWAP)
  if (swap) {
    const [, amount, from, to] = swap
    const intent = readSwapIntent({ from, to, amount })
    // A coin it does not know is a question for Hupi, not a dead end
    if (!intent.error) return { type: 'swap', ...intent }
  }

  const search = spoken.match(SEARCH)
  if (search) return { type: 'search', query: search[1].slice(0, MAX_QUERY_CHARS) }

  return null
}

/** Markdown as it should be read aloud, one line per paragraph: link labels without their paths, no symbols. */
export const toSpeakable = (markdown) =>
  String(markdown ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*(?:[-*+]|\d+\.|#+|>)\s+/gm, '')
    .replace(/[*`~]|__/g, '')
    .split('\n')
    .map(tidy)
    .filter(Boolean)
    .join('\n')

// Chrome goes silent partway through one long utterance, so each piece stays well short of that
const MAX_SPEECH_CHARS = 180

/** Break text into pieces a speech engine can finish: by line, then sentence, then word. */
export const splitSpeech = (text) => {
  const parts = []
  for (const line of String(text ?? '').split('\n')) {
    let part = ''
    const push = () => {
      if (/[\p{L}\p{N}]/u.test(part)) parts.push(part.trim())
      part = ''
    }
    for (const sentence of line.match(/[^.!?…。！？؟]+[.!?…。！？؟]*\s*|[.!?…。！？؟]+\s*/gu) ?? []) {
      if (part.length + sentence.length > MAX_SPEECH_CHARS) push()
      // One endless sentence: break at spaces, or anywhere in scripts that have none
      let rest = sentence
      while (rest.length > MAX_SPEECH_CHARS) {
        const space = rest.lastIndexOf(' ', MAX_SPEECH_CHARS)
        part = rest.slice(0, space > 0 ? space : MAX_SPEECH_CHARS)
        rest = rest.slice(part.length)
        push()
      }
      part += rest
    }
    push()
  }
  return parts
}
