// node --test src/tests/search/text.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { firstMatch, markPattern, searchWords, textFromMatch } from '../../lib/searchText.js'

const marks = (text, query) => [...text.matchAll(markPattern(query))].map(([match]) => match)

test('a query is its words, whatever is between them', () => {
  assert.deepEqual(searchWords('  hup   island\n'), ['hup', 'island'])
  assert.deepEqual(searchWords('Hup hup HUP'), ['Hup'])
  assert.deepEqual(searchWords(''), [])
  assert.deepEqual(searchWords(null), [])
})

test('quotes keep words together, however the keyboard writes them', () => {
  assert.deepEqual(searchWords('pets "hup island"'), ['pets', 'hup island'])
  assert.deepEqual(searchWords('“hup island” pets'), ['hup island', 'pets'])
  assert.deepEqual(searchWords('"hup island'), ['hup', 'island'], 'a quote left open')
  assert.deepEqual(searchWords('""'), [])
})

test('punctuation after a word is not asked for, but names keep theirs', () => {
  assert.deepEqual(searchWords('what is hup?'), ['what', 'is', 'hup'])
  assert.deepEqual(searchWords('gm!'), ['gm'])
  assert.deepEqual(searchWords('$HUP #gm @vit hup.social 50%'), ['$HUP', '#gm', '@vit', 'hup.social', '50%'])
  assert.deepEqual(searchWords('?!'), ['?!'])
})

test('words in any script stay whole', () => {
  assert.deepEqual(searchWords('جزیره می‌سازم'), ['جزیره', 'می‌سازم'])
  assert.deepEqual(searchWords('島 とても'), ['島', 'とても'])
})

test('no query asks for more than eight words', () => {
  assert.equal(searchWords('a b c d e f g h i j').length, 8)
})

test('every place is marked, as one mark where the words stand together', () => {
  assert.deepEqual(marks('Hup Island is on hup. My island!', 'hup island'), ['Hup Island', 'hup', 'island'])
  assert.deepEqual(marks('hupsocial and hup', 'hup hupsocial'), ['hupsocial', 'hup'], 'the longer word first')
})

test('one letter alone marks nothing', () => {
  assert.equal(markPattern('a'), null)
  assert.deepEqual(marks('a cat', 'a cat'), ['cat'])
})

test('characters with a meaning in patterns are only themselves', () => {
  assert.deepEqual(marks('costs $5.00 (or more) 50%', '$5.00'), ['$5.00'])
  assert.deepEqual(marks('a.b axb', 'a.b'), ['a.b'])
  assert.deepEqual(marks('c++ [x]', '[x]'), ['[x]'])
})

test('a preview starts at the whole query, or else at its first word', () => {
  assert.equal(firstMatch('the best part of the island', 'the island').index, 17)
  assert.equal(firstMatch('an island for hup', 'hup island').index, 3)
  assert.equal(firstMatch('nothing here', 'hup'), null)
  // "İ" gets longer in lower case, which would shift everything after it
  assert.equal(firstMatch('İİ hup', 'hup').index, 3)
})

test('a long text is cut to open with a whole word just before its match', () => {
  const text = 'We went from an empty form to a live mint on LUKSO in one evening'
  assert.equal(textFromMatch(text, 'lukso'), '…form to a live mint on LUKSO in one evening')
  assert.equal(textFromMatch('the first drop on Hup', 'drop'), 'the first drop on Hup', 'a match near the start needs no cut')
  assert.equal(textFromMatch(text, 'monad'), text, 'nor does a text without one')
  assert.equal(textFromMatch(`${'島'.repeat(60)}灯台`, '灯台'), '…灯台', 'with no space to cut at, it opens with the match')
  assert.equal(textFromMatch(`${'🚀'.repeat(30)} hup`, 'hup'), '…hup', 'an emoji is never cut in half')
})
