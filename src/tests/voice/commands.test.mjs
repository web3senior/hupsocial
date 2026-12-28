// pnpm voice:test
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { VOICE_ACTIONS, VOICE_GUIDE } from '../../config/voiceCommands.js'
import { VOICE_PAGES } from '../../config/voicePages.js'
import { readVoiceAction } from '../../lib/voice/actionTool.js'
import { parseVoiceCommand, splitSpeech, toSpeakable } from '../../lib/voice/commands.js'

const cases = [
  ['Open notifications.', { type: 'open', page: 'notifications' }],
  ['Hey Hoot, can you take me to the leaderboard please?', { type: 'open', page: 'leaderboard' }],
  // The assistant's earlier name still works
  ['Hupi, open settings', { type: 'open', page: 'settings' }],
  ['open hoot', { type: 'open', page: 'hupi' }],
  ['go to my profile', { type: 'open', page: 'profile' }],
  ['go home', { type: 'open', page: 'foryou' }],
  ['Settings', { type: 'open', page: 'settings' }],
  ['go back', { type: 'back' }],
  ['go to the top', { type: 'scroll', to: 'top' }],
  ['search for lukso artists', { type: 'search', query: 'lukso artists' }],
  ['write a post saying Good morning, Hup', { type: 'draft', text: 'Good morning, Hup' }],
  ['new post', { type: 'draft', text: '' }],
  ['like this', { type: 'like' }],
  ['Heart this one!', { type: 'like' }],
  ['please give this post a like', { type: 'like' }],
  ['unlike this', { type: 'unlike' }],
  ['take back my like', { type: 'unlike' }],
  ['What can I say?', { type: 'guide' }],
  ['help', { type: 'guide' }],
  ['open help', { type: 'open', page: 'help' }],
  ['Read this post.', { type: 'read' }],
  ['read it to me', { type: 'read' }],
  ['stop reading', { type: 'dismiss' }],
  ['reply to this', { type: 'reply' }],
  ['play the radio', { type: 'radio', on: true }],
  ['turn the radio off', { type: 'radio', on: false }],
  ['never mind', { type: 'dismiss' }],
]

for (const [spoken, action] of cases) {
  test(`"${spoken}"`, () => assert.deepEqual(parseVoiceCommand(spoken), action))
}

test('questions and loose mentions go to the assistant', () => {
  for (const spoken of ['', 'What did I miss?', "What's trending right now?", 'I like this post about cats', 'like the newest post', 'like this and the next one', 'open the pod bay doors', 'who should I follow']) {
    assert.equal(parseVoiceCommand(spoken), null, spoken)
  }
})

test('every example in the guide works as written', () => {
  for (const { asksHupi, commands } of VOICE_GUIDE) {
    for (const { say } of commands) assert.equal(parseVoiceCommand(say) === null, Boolean(asksHupi), say)
  }
})

test('sidebar labels in the reader’s language open pages', () => {
  assert.deepEqual(parseVoiceCommand('Ayarlar.', { settings: 'Ayarlar' }), { type: 'open', page: 'settings' })
  assert.deepEqual(parseVoiceCommand('通知。', { notifications: '通知' }), { type: 'open', page: 'notifications' })
})

test('spoken names are unique and every page exists', () => {
  const names = VOICE_PAGES.flatMap((page) => page.names)
  assert.equal(new Set(names).size, names.length)
  for (const { path } of VOICE_PAGES) {
    if (path) assert.ok(existsSync(new URL(`../../app${path === '/' ? '' : path}/page.jsx`, import.meta.url)), path)
  }
})

test('model actions are checked', () => {
  assert.deepEqual(readVoiceAction('{"action":"open","page":"predict"}'), { type: 'open', page: 'predict' })
  assert.deepEqual(readVoiceAction('{"action":"draft","text":" gm "}'), { type: 'draft', text: 'gm' })
  for (const [name, action] of Object.entries(VOICE_ACTIONS)) assert.deepEqual(readVoiceAction(JSON.stringify({ action: name })), action)
  for (const bad of ['', 'null', '{"action":"open","page":"https://evil.example"}', '{"action":"search"}', '{"action":"publish"}', '{"action":"toString"}']) {
    assert.equal(readVoiceAction(bad), null, bad)
  }
})

test('long text is split without losing words', () => {
  const text = `${'One short sentence. '.repeat(30)}\n${'word '.repeat(100)}\n${'字'.repeat(400)}\n🎉`
  const parts = splitSpeech(text)
  assert.ok(parts.every((part) => part.length <= 180))
  assert.equal(parts.join('').replace(/\s/g, ''), text.replace(/[\s🎉]/gu, ''))
})

test('replies are read without Markdown', () => {
  assert.equal(toSpeakable('**8 people** liked [your post](/networks/1/42).\n- Top: [Ana](/@ana)'), '8 people liked your post.\nTop: Ana')
})

test('answers to its name', () => {
  for (const said of ['Hey Updraft, like this', 'updraft like this', 'Up draft, can you like this post', 'okay updraught like this']) {
    assert.deepEqual(parseVoiceCommand(said), VOICE_ACTIONS.like, said)
  }
  for (const said of ['Updraft', 'Hey Updraft.', 'What is Updraft?', 'what’s updraft', 'open updraft']) {
    assert.deepEqual(parseVoiceCommand(said), VOICE_ACTIONS.guide, said)
  }
  assert.equal(parseVoiceCommand('what do people say about updraft'), null)
})
