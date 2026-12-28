// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/links/*.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { chatParagraphs } from '@/lib/chatText'

const words = (text) => chatParagraphs(text).map((parts) => parts.map((part) => part.label ?? part.value).join('|'))

test('a blank line starts a paragraph, however many there are', () => {
  assert.deepEqual(words('one\n\ntwo'), ['one', 'two'])
  assert.deepEqual(words('one\n\n\n\ntwo'), ['one', 'two'])
  assert.deepEqual(words('one \n \t\n  two'), ['one', '  two'])
  assert.deepEqual(words('one\r\n\r\ntwo'), ['one', 'two'])
})

test('a single line break stays inside its paragraph', () => {
  assert.deepEqual(words('one\ntwo'), ['one\ntwo'])
  assert.deepEqual(words('one\ntwo\n\nthree'), ['one\ntwo', 'three'])
})

test('empty lines around the words are dropped', () => {
  assert.deepEqual(words('\n\none\n\n'), ['one'])
  assert.deepEqual(words(''), [])
  assert.deepEqual(words(null), [])
})

test('links and mentions keep their place', () => {
  const bob = '[@Bob](/0x00000000000000000000000000000000000000b0)'
  assert.deepEqual(words(`hi\n\n${bob} see https://hup.social/apps.\n\nbye`), ['hi', 'Bob| see |https://hup.social/apps|.', 'bye'])
  assert.deepEqual(words(`${bob}\n\n${bob}`), ['Bob', 'Bob'])
})
