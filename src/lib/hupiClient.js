/**
 * @file lib/hupiClient.js
 * @description The browser's side of a turn with Hupi, shared by its page and the voice assistant.
 */

import { ASSISTANT_NAME } from '@/config/hupi'

const ENDPOINT = '/api/v1/hupi'
// The server keeps only this tail of a conversation, so sending more is wasted bytes
const HISTORY_SENT = 12

/**
 * Ask Hupi and read the answer as it streams: NDJSON lines of status, delta, cards, followups, action,
 * done or error (see api/v1/hupi). A refusal before streaming (auth, quota) is a JSON error
 * with a status. `page` is the path the member has open, so "this post" can mean something.
 * `voice` asks for a short reply to read aloud, and lets Hupi send an app action to `onAction`.
 */
export const streamHupi = async (token, messages, page, { onStatus, onDelta, onCards, onFollowUps, onAction, voice = false, signal }) => {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ messages: messages.slice(-HISTORY_SENT).map(({ role, content }) => ({ role, content })), page, voice }),
    signal,
  })

  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => ({}))
    const error = new Error(data?.error || `${ASSISTANT_NAME} could not answer right now`)
    error.status = response.status
    throw error
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let finished = false

  for (;;) {
    const { value, done } = await reader.read()
    if (done) break

    buffer += value
    const lines = buffer.split('\n')
    // The last piece may be half a line; it waits for the next chunk
    buffer = lines.pop()

    for (const line of lines) {
      if (!line.trim()) continue
      const event = JSON.parse(line)
      if (event.type === 'delta') onDelta?.(event.text)
      else if (event.type === 'status') onStatus?.(event.text)
      else if (event.type === 'cards') onCards?.(event.cards)
      else if (event.type === 'followups') onFollowUps?.(event.items)
      else if (event.type === 'action') onAction?.(event.action)
      else if (event.type === 'done') finished = true
      else if (event.type === 'error') throw new Error(event.error)
    }
  }

  if (!finished) throw new Error(`${ASSISTANT_NAME} was cut off, try asking again`)
}
