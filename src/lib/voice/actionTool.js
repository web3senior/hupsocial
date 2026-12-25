/**
 * @file lib/voice/actionTool.js
 * @description The one tool that lets the model act in voice mode, and the check on what it asks for.
 *
 * The route offers it only in a turn's first round, before any tool result (text other members
 * wrote) has reached the model, so nothing a post says can set it off. What it can name is what the
 * member can say outright (config/voiceCommands), and the most any of it does is like the post on
 * their screen. Publishing, tipping, following and settings are not on the list.
 */

import { VOICE_ACTIONS } from '../../config/voiceCommands.js'
import { VOICE_PAGES, voicePage } from '../../config/voicePages.js'

export const VOICE_ACTION_TOOL_NAME = 'do_in_app'

export const VOICE_ACTION_TOOL = {
  type: 'function',
  function: {
    name: VOICE_ACTION_TOOL_NAME,
    description:
      'Do something in the app for the member, only when they ask for it. "open" goes to a page. "search" searches people and posts. "draft" opens the composer with text they can edit; it never publishes. "like", "unlike", "read" (aloud) and "reply" act on the one post on their screen right now ("this post"), so never use them for a post the member names or describes. "guide" shows what they can say. The rest work the radio, scroll the page or go back.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['open', 'search', 'draft', ...Object.keys(VOICE_ACTIONS)] },
        page: { type: 'string', enum: VOICE_PAGES.map((page) => page.id), description: 'For "open": the page.' },
        text: { type: 'string', description: 'For "search": the search words. For "draft": the post text, in the member\'s language.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
}

/**
 * @param {string} rawArgs The model's JSON argument string.
 * @returns {{type: string}|null} The same shape parseVoiceCommand returns, or null when invalid.
 */
export const readVoiceAction = (rawArgs) => {
  let args
  try {
    args = JSON.parse(rawArgs)
  } catch {
    return null
  }

  if (Object.hasOwn(VOICE_ACTIONS, args?.action)) return { ...VOICE_ACTIONS[args.action] }

  const text = typeof args?.text === 'string' ? args.text.trim() : ''
  if (args?.action === 'open') return voicePage(args.page) ? { type: 'open', page: args.page } : null
  if (args?.action === 'search') return text ? { type: 'search', query: text.slice(0, 200) } : null
  if (args?.action === 'draft') return { type: 'draft', text: text.slice(0, 2000) }
  return null
}
