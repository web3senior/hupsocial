// Hup Island NFT showcase: the layout rules for frames, the signed digest, and the onchain holder
// checks (lib/islandShowcase.js) against a fake LUKSO node.
// Run: node --import ./src/tests/achievements/loader.mjs --test src/tests/island-showcase.test.mjs
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { keccak256, stringToBytes } from 'viem'

// The fake node: tokenId (lowercase bytes32) → holder address; a missing token reverts
const chain = { holders: new Map(), reads: 0, down: false }
globalThis.__showcaseTestChain = chain

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@/lib/serverRpc') return { url: 'showcase-test:serverRpc', shortCircuit: true }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'showcase-test:serverRpc') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          const chain = globalThis.__showcaseTestChain
          export const isTransportError = (error) => error?.code === 'NETWORK_ERROR'
          export const withServerProvider = async (chainId, run) => {
            if (chain.down) throw Object.assign(new Error('fetch failed'), { code: 'NETWORK_ERROR' })
            // An ethers runner: tokenOwnerOf(bytes32) answers from the holders map
            const runner = {
              provider: null,
              call: async (tx) => {
                chain.reads += 1
                const tokenId = '0x' + tx.data.slice(10).toLowerCase()
                const holder = chain.holders.get(tokenId)
                if (!holder) throw Object.assign(new Error('execution reverted'), { code: 'CALL_EXCEPTION', data: '0x' })
                return '0x' + '0'.repeat(24) + holder.slice(2).toLowerCase()
              },
            }
            return run(runner)
          }
        `,
      }
    }
    return next(url, context)
  },
})

const { normalizeLayout, layoutDigest, LayoutError } = await import('@/lib/islandLayout')
const { MAX_SHOWCASE, SHOWCASE_FRAME, showcaseImageUrl } = await import('@/config/islandShowcase')
const { assertShowcaseHeld, markShowcaseHeld } = await import('@/lib/islandShowcase')

const COLLECTION = '0xAbCdEf0123456789abcdef0123456789ABCDEF01'
const token = (n) => `0x${n.toString(16).padStart(64, '0')}`
const OWNER = '0x1111111111111111111111111111111111111111'
const BUYER = '0x2222222222222222222222222222222222222222'
const frame = (n, extra = {}) => ({ item: SHOWCASE_FRAME.id, x: 0, z: 0, rotation: 0, scale: 1, nft: { collection: COLLECTION, tokenId: token(n) }, ...extra })

test('a frame keeps its NFT, tidied to lowercase', () => {
  const [object] = normalizeLayout([frame(7)])
  assert.deepEqual(object.nft, { collection: COLLECTION.toLowerCase(), tokenId: token(7) })
})

test('nothing but a frame carries an NFT', () => {
  const [palm] = normalizeLayout([{ item: 'palm', x: 1, z: 1, rotation: 0, scale: 1, nft: { collection: COLLECTION, tokenId: token(1) } }])
  assert.equal('nft' in palm, false)
})

test('a frame needs a valid NFT', () => {
  assert.throws(() => normalizeLayout([{ item: SHOWCASE_FRAME.id, x: 0, z: 0 }]), LayoutError)
  assert.throws(() => normalizeLayout([frame(1, { nft: { collection: '0x123', tokenId: token(1) } })]), LayoutError)
  assert.throws(() => normalizeLayout([frame(1, { nft: { collection: COLLECTION, tokenId: '42' } })]), LayoutError)
})

test('one frame per NFT, and at most MAX_SHOWCASE frames', () => {
  assert.throws(() => normalizeLayout([frame(1), frame(1, { x: 3 })]), /one frame per island/)
  const many = Array.from({ length: MAX_SHOWCASE + 1 }, (_, i) => frame(i + 1, { x: (i % 3) - 1, z: Math.floor(i / 3) - 1 }))
  assert.throws(() => normalizeLayout(many), new RegExp(`at most ${MAX_SHOWCASE} NFTs`))
  assert.equal(normalizeLayout(many.slice(0, MAX_SHOWCASE)).length, MAX_SHOWCASE)
})

test('layouts without frames digest exactly as before', () => {
  const objects = normalizeLayout([{ item: 'palm', x: 1.23456, z: -2, rotation: 1, scale: 1.5 }])
  const before = keccak256(stringToBytes(JSON.stringify(objects.map(({ item, x, z, rotation, scale }) => [item, x, z, rotation, scale]))))
  assert.equal(layoutDigest(objects), before)
})

test('the digest names what each frame shows', () => {
  assert.notEqual(layoutDigest(normalizeLayout([frame(1)])), layoutDigest(normalizeLayout([frame(2)])))
})

test('the artwork comes from this site, as a still', () => {
  const url = new URL(showcaseImageUrl({ collection: COLLECTION, tokenId: token(3) }), 'https://hup.test')
  assert.equal(url.pathname, '/api/nft/image')
  assert.equal(url.searchParams.get('collection'), COLLECTION.toLowerCase())
  assert.equal(url.searchParams.get('sameOrigin'), '1')
  assert.equal(url.searchParams.get('still'), '1')
})

test('saving refuses an NFT the owner does not hold', async () => {
  chain.holders = new Map([[token(1), OWNER], [token(2), BUYER]])
  await assertShowcaseHeld(normalizeLayout([frame(1)]), OWNER)
  await assert.rejects(assertShowcaseHeld(normalizeLayout([frame(1), frame(2, { x: 3 })]), OWNER), /Frame 2 shows an NFT/)
  await assert.rejects(assertShowcaseHeld(normalizeLayout([frame(9)]), OWNER), /Frame 1 shows an NFT/)
})

test('saving says so plainly when LUKSO cannot be reached', async () => {
  chain.down = true
  try {
    await assert.rejects(assertShowcaseHeld(normalizeLayout([frame(1)]), OWNER), (error) => error.status === 503)
  } finally {
    chain.down = false
  }
})

test('the island marks frames whose NFT left their island owner, from cache', async () => {
  chain.holders = new Map([[token(1), OWNER], [token(2), BUYER], [token(3), OWNER]])
  const plots = [
    { owner: OWNER, objects: normalizeLayout([frame(1), frame(2, { x: 3 }), { item: 'palm', x: -3, z: 0 }]) },
    // Island 2 changed hands furnished: its frame still shows the old owner's NFT
    { owner: BUYER, objects: normalizeLayout([frame(3)]) },
  ]
  await markShowcaseHeld(plots)
  assert.equal(plots[0].objects[0].nft.held, true)
  assert.equal(plots[0].objects[1].nft.held, false)
  assert.equal('nft' in plots[0].objects[2], false)
  assert.equal(plots[1].objects[0].nft.held, false)

  // A second look inside the cache window reads nothing new
  const reads = chain.reads
  const again = [{ owner: OWNER, objects: normalizeLayout([frame(1)]) }]
  await markShowcaseHeld(again)
  assert.equal(chain.reads, reads)
  assert.equal(again[0].objects[0].nft.held, true)
})
