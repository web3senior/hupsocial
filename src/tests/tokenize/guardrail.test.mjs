// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/tokenize/*.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkTokenizeText } from '@/lib/tokenize/guardrail'
import { TOKENIZE_TEMPLATES, templateAttributes, templateDescription } from '@/config/tokenize'

test('refuses wording that sells a security', () => {
  for (const text of [
    'Holders get 1% of my profits every month',
    'A revenue share in my coffee shop',
    'Quarterly dividends for every token',
    'Own equity in the startup',
    'Guaranteed returns of 8%',
    'Earn passive income',
    'A fraction of my house in Lisbon',
    'Great investment opportunity',
  ]) {
    assert.equal(checkTokenizeText(text).ok, false, text)
  }
})

test('lets ordinary things through', () => {
  for (const text of [
    'Hup Berlin meetup, 50 seats. Doors open at 18:30.',
    'Signed jersey, size L, ships worldwide',
    '10 points = a free coffee',
    'Backstage pass: private community and early songs',
    'Royalty-free preset pack for photographers',
    'A share of my time: one hour portfolio review',
  ]) {
    assert.equal(checkTokenizeText(text).ok, true, text)
  }
})

test('every template turns its details into attributes and a description', () => {
  for (const template of TOKENIZE_TEMPLATES) {
    const values = Object.fromEntries(template.fields.map((field) => [field.key, field.type === 'datetime-local' ? '2027-01-15T18:30' : `${field.label} value`]))
    const attributes = templateAttributes(template, values)
    assert.equal(attributes[0].value, template.label, `${template.id} kind`)
    assert.equal(attributes.length, template.fields.length + 1, `${template.id} one attribute per field`)
    assert.ok(templateDescription(template, values, 'Intro').startsWith('Intro'), `${template.id} description`)
    // The template's own example and pitch never trip the guardrail
    assert.equal(checkTokenizeText(template.pitch, template.example).ok, true, `${template.id} pitch`)
  }
})
