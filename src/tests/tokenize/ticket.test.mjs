// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/tokenize/*.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeAbiParameters, verifyMessage } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { decodeTicketCode, encodeTicketCode, ticketMessage, tokenIdArg } from '@/lib/tokenize/collection'
import { DROP_STANDARDS, baseStandardOf, dropFlags, encodeCollectionParams, isLuksoStandard, isNumberedStandard, v2StandardOf } from '@/lib/drops'

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d')

test('a ticket signed in the browser verifies against the message the server rebuilds', async () => {
  const issuedAt = 1_800_000_000_000
  const ticket = { chainId: 8453, dropId: '12', holder: account.address, tokenId: '7', issuedAt }
  const signature = await account.signMessage({ message: ticketMessage(ticket) })
  const decoded = decodeTicketCode(encodeTicketCode({ ...ticket, signature }))

  assert.deepEqual({ ...decoded, signature: undefined }, { ...ticket, signature: undefined })
  const rebuilt = ticketMessage({ chainId: decoded.chainId, dropId: decoded.dropId, holder: decoded.holder, tokenId: decoded.tokenId, issuedAt: decoded.issuedAt })
  assert.equal(await verifyMessage({ address: account.address, message: rebuilt, signature: decoded.signature }), true)

  // Any edited field breaks it: a code can't be re-pointed at another token or wallet
  const forged = ticketMessage({ ...ticket, tokenId: '8' })
  assert.equal(await verifyMessage({ address: account.address, message: forged, signature }), false)
})

test('ticket codes reject anything that is not one', () => {
  assert.equal(decodeTicketCode('https://example.com'), null)
  assert.equal(decodeTicketCode('HUPTIX:{not json'), null)
  assert.equal(decodeTicketCode('HUPTIX:{"c":1}'), null)
})

test('V2 standard ids behave like their V1 standard', () => {
  assert.equal(v2StandardOf(DROP_STANDARDS.ERC721), DROP_STANDARDS.ERC721_V2)
  assert.equal(baseStandardOf(DROP_STANDARDS.LSP8_V2), DROP_STANDARDS.LSP8)
  assert.equal(isNumberedStandard(DROP_STANDARDS.ERC721_V2), true)
  assert.equal(isNumberedStandard(DROP_STANDARDS.ERC1155_V2), false)
  assert.equal(isLuksoStandard(DROP_STANDARDS.LSP7_V2), true)
  assert.equal(tokenIdArg(DROP_STANDARDS.LSP8_V2, '5'), `0x${'5'.padStart(64, '0')}`)
  assert.equal(tokenIdArg(DROP_STANDARDS.ERC721_V2, '5'), 5n)
})

test('V2 params carry the launch terms as one flags byte', () => {
  assert.equal(dropFlags({ burnable: true, transferable: false, revocable: true }), 5)
  assert.equal(dropFlags({}), 2)
  const common = { name: 'T', symbol: 'T', royaltyReceiver: account.address, royaltyBps: 0 }
  const v1 = encodeCollectionParams(DROP_STANDARDS.ERC1155, { ...common, burnable: true })
  const v2 = encodeCollectionParams(DROP_STANDARDS.ERC1155_V2, { ...common, burnable: true, transferable: false, revocable: true })
  // Same layout, the last head slot differs: bool burnable in V1, uint8 flags in V2
  assert.equal(v1.length, v2.length)
  const [, , , , , , flags] = decodeAbiParameters(
    [{ type: 'string' }, { type: 'string' }, { type: 'string' }, { type: 'string' }, { type: 'address' }, { type: 'uint96' }, { type: 'uint8' }],
    v2,
  )
  assert.equal(flags, 5)
})
