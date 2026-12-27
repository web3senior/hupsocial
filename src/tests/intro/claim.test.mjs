// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/intro/*.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { ACCENT_LIGHT, DEVICE_VOICE, INTRO_BASES } from '@/config/intro'
import { introLocale, readIntroClaim } from '@/lib/intro/claim'

const claimIn = (locale) => ({
  address: `0x${'a'.repeat(40)}`,
  intro: { text: 'Hi', voice: DEVICE_VOICE, light: ACCENT_LIGHT, base: INTRO_BASES[0].id, locale },
  signature: '0x1',
  nonce: 'a'.repeat(32),
  issuedAt: Date.now(),
})

test('every language tag a browser gives makes an intro that can be saved', () => {
  const tags = {
    'en-US': 'en-US',
    en: 'en',
    'en-us': 'en-US',
    'en-001': 'en',
    'en-US-u-hc-h12': 'en-US',
    'es-419': 'es',
    'zh-Hant-TW': 'zh-TW',
    'en-US@posix': 'en-US',
  }
  for (const [tag, kept] of Object.entries(tags)) {
    assert.equal(introLocale(tag), kept, tag)
    assert.equal(readIntroClaim(claimIn(introLocale(tag))).intro.locale, kept)
  }
})

test('the server still turns away a tag in another shape', () => {
  assert.throws(() => readIntroClaim(claimIn('en-001')), /A language is required/)
})
