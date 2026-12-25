// The rules the listing form and the API share. Pure functions, no database.
//   pnpm apps:test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changesReview, checkListing, cleanText, isHupLink, isSameLink, miniAppUrl, readAppUrl, readTags, reviewMessage, reviewState } from '@/lib/apps'

const context = { categories: [1, 6], networks: [42, 8453], hosts: ['hup.social'] }
const filled = { name: 'Phlame', url: 'https://phlame.xyz', description: 'A game.', categoryId: 1, networkId: 42, aspectRatio: '1:1' }
const listed = {
  id: 9,
  name: 'Phlame',
  url: 'https://phlame.xyz',
  logo: 'https://phlame.xyz/icon.png',
  aspectRatio: '2:3',
  category: { id: 99 },
  network: { id: 10143, name: 'Monad Testnet' },
  updatedAt: 1798204812,
}

test('a post reference is looked up by listing id, and by chain and contract id for older posts', () => {
  assert.equal(miniAppUrl({ appId: 12 }), '/api/v1/apps/12')
  assert.equal(miniAppUrl({ appId: '4', chainId: 42 }), '/api/v1/apps/42/4')
  for (const reference of [null, {}, { appId: 0 }, { appId: 'x' }, { appId: 4, chainId: 'x' }]) assert.equal(miniAppUrl(reference), null)
})

test('links are spelled one way, and only public web pages pass', () => {
  assert.equal(readAppUrl(' phlame.xyz/play '), 'https://phlame.xyz/play')
  assert.equal(readAppUrl('HTTPS://Phlame.XYZ'), 'https://phlame.xyz/')
  for (const bad of ['', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://phlame.xyz', 'https://hup.social@evil.xyz/', 'https://10.0.0.1/', 'https://[::1]/', 'https://intranet/', `https://a.xyz/${'x'.repeat(600)}`]) {
    assert.equal(readAppUrl(bad), null, bad)
  }
})

test('two spellings of one link are the same app, and different pages are not', () => {
  assert.ok(isSameLink('https://www.phlame.xyz/', 'http://phlame.xyz'))
  assert.ok(!isSameLink('https://phlame.xyz/a', 'https://phlame.xyz/b'))
  assert.ok(!isSameLink('nonsense', 'nonsense'))
})

test('Hup itself is never an app, with or without www, and an unreadable link is refused', () => {
  assert.ok(isHupLink('https://www.hup.social/apps', ['hup.social']))
  assert.ok(isHupLink('http://hup.social/', [null, 'www.hup.social']))
  assert.ok(isHupLink('nonsense', []))
  assert.ok(!isHupLink('https://nothup.social/', ['hup.social']))
})

test('text loses hidden and reordering characters but keeps the joiners Persian and emoji need', () => {
  assert.equal(cleanText('  Safe\u202Eelif\u0000  name\n'), 'Safe elif name')
  assert.equal(cleanText('برنامه\u200Cها'), 'برنامه\u200Cها')
  assert.equal(cleanText('👩\u200D🚀'), '👩\u200D🚀')
  assert.equal(cleanText('one\r\n\r\n\r\n\r\ntwo', { multiline: true }), 'one\n\ntwo')
})

test('tags are split, trimmed and kept once', () => {
  assert.deepEqual(readTags('#Game, game,  LYX ,?,,'), ['Game', 'LYX'])
  assert.deepEqual(readTags(['a,b', 'c']), ['a b', 'c'])
})

test('a complete form passes and an empty one names every missing field', () => {
  assert.equal(checkListing(filled, context).problems, null)
  assert.deepEqual(Object.keys(checkListing({}, context).problems).sort(), ['aspectRatio', 'categoryId', 'description', 'name', 'networkId', 'url'])
  assert.deepEqual(Object.keys(checkListing({ ...filled, url: 'https://hup.social/apps', repo: 'nope nope', logo: 'https://swap.me/x.png', categoryId: 99, networkId: 5 }, context).problems).sort(), [
    'categoryId',
    'logo',
    'networkId',
    'repo',
    'url',
  ])
})

test('an edit may keep what the listing already has, and only a real change goes back to review', () => {
  const same = checkListing({ ...filled, logo: listed.logo, aspectRatio: '2:3', categoryId: 99, networkId: 10143 }, { ...context, current: listed })
  assert.equal(same.problems, null)
  assert.equal(same.values.url, listed.url)
  assert.ok(!changesReview(listed, same.values))
  assert.ok(!changesReview(listed, { ...same.values, description: 'New words', tags: ['x'], categoryId: 1 }))
  for (const change of [{ name: 'Phlarne' }, { url: 'https://phlame.xyz/v2' }, { logo: null }, { networkId: 42 }]) assert.ok(changesReview(listed, { ...same.values, ...change }))
})

test('the signed message changes with the listing it is about', () => {
  const message = reviewMessage({ action: 'approve', app: listed, nonce: 'n' })
  assert.match(message, /^Let this app run inside Hup\.\n\nApp: Phlame\nLink: https:\/\/phlame\.xyz\n/)
  for (const change of [{ name: 'x' }, { url: 'https://x.xyz' }, { updatedAt: listed.updatedAt + 1 }]) {
    assert.notEqual(reviewMessage({ action: 'approve', app: { ...listed, ...change }, nonce: 'n' }), message)
  }
  assert.notEqual(reviewMessage({ action: 'hide', app: listed, nonce: 'n' }), message)
})

test('review states', () => {
  assert.equal(reviewState({ hidden: true, embeddable: true }), 'hidden')
  assert.equal(reviewState({ embeddable: true }), 'runs')
  assert.equal(reviewState({ reviewedAt: 5 }), 'link')
  assert.equal(reviewState({}), 'waiting')
})
