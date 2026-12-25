// node --test src/tests/search/pages.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { matchPages } from '../../lib/searchPages.js'

const pages = [
  { id: 'foryou', label: 'Home', names: ['Home', 'feed'] },
  { id: 'bazaar', label: 'Marketplace', names: ['Marketplace', 'nfts'] },
  { id: 'islands', label: 'Island', names: ['Island', 'hup island'] },
  { id: 'articles', label: 'Articles', names: ['Articles'] },
  { id: 'gas', label: 'Gas tank', names: ['Gas tank', 'gas'] },
  { id: 'token', label: '$HUP', names: ['$HUP'] },
  { id: 'patrons', label: 'Hup Patrons', names: ['Hup Patrons', 'patrons'] },
]

const ids = (query, list = pages) => matchPages(list, query).map(({ id }) => id)
const topIsExact = (query, list = pages) => Boolean(matchPages(list, query)[0]?.isExact)

test('a page name in full is exact, whichever of its names it is', () => {
  for (const [query, id] of [['gas', 'gas'], ['Gas tank', 'gas'], ['NFTS', 'bazaar'], ['  home ', 'foryou'], ['$hup', 'token']]) {
    assert.equal(ids(query)[0], id, query)
    assert.equal(topIsExact(query), true, query)
  }
})

test('part of a name finds the page without claiming Enter', () => {
  assert.deepEqual(ids('art'), ['articles'])
  assert.equal(topIsExact('art'), false)
  assert.deepEqual(ids('tank'), ['gas'])
  // The most likely search on Hup must stay a search: "$HUP" is not "hup"
  assert.equal(topIsExact('hup'), false)
  assert.equal(ids('hup').includes('token'), false)
})

test('closest first: exact, then the label, then a later word, then another name', () => {
  const list = [
    { id: 'other', label: 'Zed', names: ['live streams'] },
    { id: 'word', label: 'Go live', names: [] },
    { id: 'label', label: 'Liverpool', names: [] },
    { id: 'exact', label: 'Live', names: [] },
  ]
  assert.deepEqual(matchPages(list, 'live', 4).map(({ id }) => id), ['exact', 'label', 'word', 'other'])
  assert.equal(matchPages(list, 'live', 2).length, 2)
})

test('translated labels match however they are typed, and English still works', () => {
  const page = (label, name) => [{ id: 'page', label, names: [name] }]
  assert.equal(topIsExact('icgoruler', page('İçgörüler', 'Insights')), true)
  assert.equal(topIsExact('insights', page('İçgörüler', 'Insights')), true)
  // Persian: the label carries a zero-width non-joiner, the typed text does not
  assert.equal(topIsExact('پستها', page('پست\u200cها', 'Posts')), true)
  assert.equal(topIsExact('首页', page('首页', 'Home')), true)
})

test('nothing typed, nothing matched', () => {
  assert.deepEqual(ids(''), [])
  assert.deepEqual(ids('   '), [])
  assert.deepEqual(ids('zzz'), [])
})
