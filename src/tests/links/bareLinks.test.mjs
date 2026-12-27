// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/links/*.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { linksIn, previewableLink } from '@/lib/linkPreview'
import { renderMarkdown } from '@/lib/markdown'

const hrefs = (text) => [...renderMarkdown(text).matchAll(/href="([^"]*)"/g)].map((match) => match[1])

test('addresses without a protocol become links', () => {
  assert.deepEqual(hrefs('see google.com, ok'), ['https://google.com'])
  assert.deepEqual(hrefs('(bbc.co.uk/news?a=1&b=2)'), ['https://bbc.co.uk/news?a=1&amp;b=2'])
  assert.deepEqual(hrefs('**hup.social/apps** and t.me/hup_chat_x.'), ['https://hup.social/apps', 'https://t.me/hup_chat_x'])
  assert.deepEqual(hrefs('- example.org/@alice/$HUP'), ['https://example.org/@alice/$HUP'])
  assert.deepEqual(hrefs('[Hup](hup.social)'), ['https://hup.social'])
  assert.match(renderMarkdown('google.com'), /target="_blank">google\.com<\/a>/)
  assert.doesNotMatch(renderMarkdown('hup.social/apps'), /target=/)
})

test('ordinary text stays text', () => {
  for (const text of ['node.js', 'readme.md', '$0.025', 'v1.2.3', 'e.g. this', 'ok.so what', 'google.com.evil', '`google.com`', 'ipfs://abc.com', 'نه.com']) {
    assert.deepEqual(hrefs(text), [], text)
  }
  assert.deepEqual(hrefs('me@foo.com'), ['mailto:me@foo.com'])
})

test('full links are untouched and never nested', () => {
  assert.deepEqual(hrefs('https://a.com/b.com'), ['https://a.com/b.com'])
  assert.deepEqual(hrefs('[a.com](https://b.com)'), ['https://b.com'])
  assert.deepEqual(hrefs('[x](/apps)'), ['/apps'])
})

test('bare links earn a preview card', () => {
  assert.equal(previewableLink('watch youtu.be/dQw4w9WgXcQ')?.kind, 'youtube')
  assert.equal(previewableLink('mail me@foo.com'), null)
  assert.deepEqual(linksIn('[a.com](https://b.com) www.c.com https://d.com/x_(y).'), ['https://b.com', 'https://www.c.com', 'https://d.com/x_(y)'])
})

test('a long run of dotted words stays fast', () => {
  const started = Date.now()
  linksIn('a.'.repeat(20000))
  linksIn('a-'.repeat(20000))
  assert.ok(Date.now() - started < 1000)
})
