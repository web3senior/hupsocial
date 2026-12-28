import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { PFPS } from '../../config/pfps.js'
import { defaultPfp, isDefaultPfp, pfpSrc } from '../../lib/pfp.js'

const addressOf = (n) => `0x${n.toString(16).padStart(40, '0')}`

test('every ready-made picture has its file', () => {
  assert.equal(new Set(PFPS.map(({ id }) => id)).size, PFPS.length)
  for (const { id } of PFPS) assert.ok(existsSync(new URL(`../../../public${pfpSrc(id)}`, import.meta.url)), id)
})

test('an address always gets the same picture, in any letter case', () => {
  const address = '0xAbCdEf0123456789aBcDeF0123456789abCDef01'
  assert.equal(defaultPfp(address), defaultPfp(address.toLowerCase()))
  assert.ok(isDefaultPfp(defaultPfp(address)))
  assert.ok(isDefaultPfp(defaultPfp(undefined)))
})

test('the pictures are handed out about evenly', () => {
  const counts = new Map()
  for (let n = 0; n < 24_000; n++) counts.set(defaultPfp(addressOf(n)), (counts.get(defaultPfp(addressOf(n))) ?? 0) + 1)
  assert.equal(counts.size, PFPS.length)
  for (const [src, count] of counts) assert.ok(count > 700 && count < 1300, `${src}: ${count}`)
})

test('a picture of their own is not a handed-out one', () => {
  for (const src of [null, undefined, '', '/api/ipfs/file?cid=abc&w=384', 'https://example.com/pfp/ivy.png']) assert.equal(isDefaultPfp(src), false)
})
