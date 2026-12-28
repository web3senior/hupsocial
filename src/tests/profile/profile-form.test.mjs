// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/profile/*.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { isAccentColor } from '@/lib/premium'
import { ACCENT_CHOICES, addTags, changedFields, checkProfile, fieldsFromChain, localToday, newLinkRow, profileForm, readLinkUrl } from '@/lib/profileForm'

const STORED = {
  name: 'Alice',
  description: 'Hello there',
  birthday: '05-04',
  origin: { code: 'NG', label: 'Nigeria' },
  links: '[{"name":"Site","url":"hup.social"},{"title":"X","url":"https://x.com/alice"}]',
  interests: '["music","art"]',
  tags: '["art","digital art"]',
  accent: '#126ce1',
  badge: { networkId: 42, contractAddress: '0xabc', communityId: 7, tag: 'HUP' },
  readableNumber: '+0 4242',
  tunnelAddress: null,
}

/** The stored profile with something changed in it, and what it was before. */
const edited = (change) => {
  const start = profileForm(STORED)
  return [{ ...start, ...change(start) }, start]
}

test('a profile nobody touched is not changed, and goes back as it came', () => {
  const start = profileForm(STORED)
  assert.deepEqual(changedFields(start, start), [])
  const { values, problems } = checkProfile(start)
  assert.equal(problems, null)
  // `hup.social` was stored without https:// and stays that way until somebody edits it
  assert.deepEqual(values.links, [
    { name: 'Site', url: 'hup.social' },
    { name: 'X', url: 'https://x.com/alice' },
  ])
  assert.deepEqual(values.tags, ['art', 'digital art'])
})

test('an account without a name of its own starts empty', () => {
  for (const name of ['new-user', 'hup-user', null, undefined]) assert.equal(profileForm({ name }).name, '')
  const { values, problems } = checkProfile(profileForm({}))
  assert.equal(problems, null)
  assert.deepEqual(values.links, [])
})

test('a change is seen, and undoing it is no change', () => {
  assert.deepEqual(changedFields(...edited(() => ({ name: 'Alice B' }))), ['name'])
  // Spaces around it are not saved, so they are no change either
  assert.deepEqual(changedFields(...edited(() => ({ name: ' Alice ' }))), [])
  const [form, start] = edited(({ links }) => ({ links: links.map((link) => ({ ...link, name: `${link.name}!` })) }))
  assert.deepEqual(changedFields(form, start), ['links'])
  assert.deepEqual(changedFields({ ...form, links: form.links.map((link) => ({ ...link, name: link.name.slice(0, -1) })) }, start), [])
})

test('an empty link row counts for nothing, and the order of links counts', () => {
  const [form, start] = edited(({ links }) => ({ links: [...links, newLinkRow()] }))
  assert.deepEqual(changedFields(form, start), [])
  assert.deepEqual(changedFields({ ...start, links: start.links.toReversed() }, start), ['links'])
})

test('the same community tag from another list is no change', () => {
  const [form, start] = edited(({ badge }) => ({ badge: { communityId: badge.communityId, logoUrl: 'x', contractAddress: badge.contractAddress, networkId: badge.networkId } }))
  assert.deepEqual(changedFields(form, start), [])
  assert.deepEqual(changedFields({ ...start, badge: null }, start), ['badge'])
})

test('a tag that was typed and not added is saved too', () => {
  const [form, start] = edited(() => ({ tag: ' #Music ' }))
  assert.deepEqual(changedFields(form, start), ['tags'])
  assert.deepEqual(checkProfile(form).values.tags, ['art', 'digital art', 'Music'])
})

test('tags are split, cleaned and never doubled', () => {
  assert.deepEqual(addTags([], '#art, music,, #art'), ['art', 'music'])
  assert.deepEqual(addTags(['Art'], 'art'), ['Art'])
  assert.deepEqual(addTags([], '#one #two words #three'), ['one', 'two words', 'three'])
  // The zero width non-joiner inside a Persian word is part of it
  assert.deepEqual(addTags([], 'موسیقی، می\u200cخوانم'), ['موسیقی', 'می\u200cخوانم'])
  assert.deepEqual(addTags(['a'], '  '), ['a'])
})

test('web addresses are completed', () => {
  assert.equal(readLinkUrl(' hup.social '), 'https://hup.social')
  assert.equal(readLinkUrl('hup.social:3000/a'), 'https://hup.social:3000/a')
  assert.equal(readLinkUrl('//hup.social'), 'https://hup.social')
  assert.equal(readLinkUrl('http://hup.social/@alice?x=1#y'), 'http://hup.social/@alice?x=1#y')
  assert.equal(readLinkUrl('نه.com/می\u200cخوانم'), 'https://نه.com/می\u200cخوانم')
  assert.equal(readLinkUrl('mailto:me@site.com'), 'mailto:me@site.com')
  assert.equal(readLinkUrl('ipfs://bafy'), 'ipfs://bafy')
})

test('what is no web address is refused', () => {
  for (const text of ['', '   ', 'alice', '@alice', 'my site', 'me@site.com', 'https://', 'https://localhost', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', '\u0001javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///c:/x', 'blob:https://hup.social/1']) {
    assert.equal(readLinkUrl(text), null, JSON.stringify(text))
  }
})

test('a link says what is wrong with it, and gets a name when it has none', () => {
  const row = (change) => ({ ...newLinkRow(), ...change })
  const { problems, values } = checkProfile({ ...profileForm({}), links: [row({ id: 'a', name: 'Site' }), row({ id: 'b', url: 'nothing' }), row({ id: 'c', url: 'www.hup.social/apps' })] })
  assert.deepEqual(Object.keys(problems), ['link-a', 'link-b'])
  assert.notEqual(problems['link-a'], problems['link-b'])
  assert.deepEqual(values.links.at(-1), { name: 'hup.social', url: 'https://www.hup.social/apps' })
  // A broken row is still a change, so closing the window asks first
  assert.deepEqual(changedFields({ ...profileForm({}), links: [row({ name: 'Site' })] }, profileForm({})), ['links'])
})

test('a new date replaces the birthday, and only removing it is a removal', () => {
  assert.deepEqual(changedFields(...edited(() => ({ birthday: '1990-05-04' }))), ['birthday'])
  assert.deepEqual(changedFields(...edited(() => ({ removeBirthday: true }))), ['removeBirthday'])
  assert.deepEqual(changedFields(...edited(() => ({ removeBirthday: true, birthday: '1990-05-04' }))), ['birthday'])
})

test('birthdays have been, and not in another age', () => {
  const problemWith = (birthday) => checkProfile({ ...profileForm({}), birthday }).problems?.birthday
  assert.equal(problemWith(''), undefined)
  assert.equal(problemWith('1990-05-04'), undefined)
  assert.equal(problemWith(localToday()), undefined)
  assert.ok(problemWith('2999-01-01'))
  assert.ok(problemWith('0090-05-04'))
  assert.equal(localToday(new Date(2026, 0, 9, 23, 59)), '2026-01-09')
})

test('a Tunnel address is an address, a number or an invite', () => {
  const problemWith = (tunnelAddress) => checkProfile({ ...profileForm({}), tunnelAddress }).problems?.tunnelAddress
  for (const fine of ['', '0x1111111111111111111111111111111111111111', '+0 4242', 'https://www.tunnelapp.chat/chat?add=%2B04242']) assert.equal(problemWith(fine), undefined, fine)
  for (const wrong of ['0x123', 'https://hup.social/x']) assert.ok(problemWith(wrong), wrong)
})

test('the chain only fills what is empty', () => {
  const doc = { name: 'Onchain', description: 'Bio onchain', tags: ['lukso', 7], links: [{ title: 'Site', url: 'https://hup.social' }] }
  const empty = profileForm({ name: 'new-user' })
  const filled = fieldsFromChain(doc, empty, empty)
  assert.equal(filled.name, 'Onchain')
  assert.deepEqual(filled.tags, ['lukso'])
  assert.equal(filled.links[0].name, 'Site')

  // Typed in the meantime
  assert.equal(fieldsFromChain(doc, { ...empty, name: 'Me' }, empty).name, undefined)
  // Emptied on purpose
  const stored = profileForm(STORED)
  assert.equal(fieldsFromChain(doc, { ...stored, name: '', tags: [], links: [] }, stored), null)
  assert.equal(fieldsFromChain({}, empty, empty), null)
})

test('accents can be saved, and read in both themes', () => {
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (one, other) => {
    const [high, low] = [light(one), light(other)].sort((a, b) => b - a)
    return (high + 0.05) / (low + 0.05)
  }
  for (const { name, value } of ACCENT_CHOICES) {
    assert.ok(isAccentColor(value) && value === value.toLowerCase(), name)
    assert.ok(contrast(value, '#ffffff') >= 4.5, `${name} under white text`)
    assert.ok(contrast(value, '#131418') >= 3, `${name} on a dark card`)
  }
})
