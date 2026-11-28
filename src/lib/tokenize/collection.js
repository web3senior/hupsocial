/**
 * @file lib/tokenize/collection.js
 * @description What the browser and the server both need to talk to a V2 drop collection: the
 * ABI slices for its launch terms, airdrops, revocation, burning and holdings, per standard, and
 * the ticket code a holder shows at the door. Shared, no server imports.
 *
 * A ticket code is a short message the holder's wallet signs: which drop, which wallet, which
 * token (numbered collections), and when. The organizer's scanner sends it to the server, which
 * checks the signature (ERC-1271 too, so Universal Profiles work), that the wallet still holds the
 * ticket, and that it hasn't been used, and only then records the check-in. Codes expire after a
 * few minutes, so a screenshot passed around later is worthless.
 */

import { baseStandardOf, DROP_STANDARDS } from '@/lib/drops'

export const TICKET_MAX_AGE_MS = 10 * 60_000

const view = (name, inputs, outputs) => ({ name, type: 'function', stateMutability: 'view', inputs, outputs })
const write = (name, inputs) => ({ name, type: 'function', stateMutability: 'nonpayable', inputs, outputs: [] })

/** Launch terms, ownership and counters: the same on every V2 collection. */
export const V2_TERMS_ABI = [
  view('burnable', [], [{ type: 'bool' }]),
  view('transferable', [], [{ type: 'bool' }]),
  view('revocable', [], [{ type: 'bool' }]),
  view('owner', [], [{ type: 'address' }]),
  view('totalMinted', [], [{ type: 'uint256' }]),
  view('maxSupply', [], [{ type: 'uint256' }]),
  write('creatorMint', [
    { name: 'recipients', type: 'address[]' },
    { name: 'quantities', type: 'uint256[]' },
  ]),
]

const ABI_BY_STANDARD = {
  [DROP_STANDARDS.ERC721]: [
    view('balanceOf', [{ name: 'owner', type: 'address' }], [{ type: 'uint256' }]),
    view('ownerOf', [{ name: 'tokenId', type: 'uint256' }], [{ type: 'address' }]),
    write('burn', [{ name: 'tokenId', type: 'uint256' }]),
    write('revoke', [{ name: 'tokenId', type: 'uint256' }]),
  ],
  [DROP_STANDARDS.ERC1155]: [
    view('balanceOf', [{ name: 'account', type: 'address' }, { name: 'id', type: 'uint256' }], [{ type: 'uint256' }]),
    write('burn', [{ name: 'account', type: 'address' }, { name: 'id', type: 'uint256' }, { name: 'value', type: 'uint256' }]),
    write('revoke', [{ name: 'holder', type: 'address' }, { name: 'amount', type: 'uint256' }]),
  ],
  [DROP_STANDARDS.LSP7]: [
    view('balanceOf', [{ name: 'tokenOwner', type: 'address' }], [{ type: 'uint256' }]),
    write('burn', [{ name: 'from', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'data', type: 'bytes' }]),
    write('revoke', [{ name: 'holder', type: 'address' }, { name: 'amount', type: 'uint256' }]),
  ],
  [DROP_STANDARDS.LSP8]: [
    view('balanceOf', [{ name: 'tokenOwner', type: 'address' }], [{ type: 'uint256' }]),
    view('tokenOwnerOf', [{ name: 'tokenId', type: 'bytes32' }], [{ type: 'address' }]),
    view('tokenIdsOf', [{ name: 'tokenOwner', type: 'address' }], [{ type: 'bytes32[]' }]),
    write('burn', [{ name: 'tokenId', type: 'bytes32' }, { name: 'data', type: 'bytes' }]),
    write('revoke', [{ name: 'tokenId', type: 'bytes32' }]),
  ],
}

/** The full V2 ABI for a drop's standard id (V1 or V2 ids both resolve). */
export const collectionAbi = (standardId) => [...V2_TERMS_ABI, ...(ABI_BY_STANDARD[baseStandardOf(standardId)] ?? [])]

/** Numbered collections identify a ticket by token id; edition collections by holder and count. */
export const isNumberedBase = (standardId) => [DROP_STANDARDS.ERC721, DROP_STANDARDS.LSP8].includes(baseStandardOf(standardId))

/** A numbered token id as the standard's own type: uint256 for ERC721, bytes32 for LSP8. */
export const tokenIdArg = (standardId, tokenId) =>
  baseStandardOf(standardId) === DROP_STANDARDS.LSP8 ? `0x${BigInt(tokenId).toString(16).padStart(64, '0')}` : BigInt(tokenId)

/** The exact text a holder signs for a ticket code. Built in one place: the browser signs it, the server rebuilds it. */
export const ticketMessage = ({ chainId, dropId, holder, tokenId = '', issuedAt }) =>
  [
    'Hup ticket check-in',
    '',
    `Network: ${chainId}`,
    `Drop: ${dropId}`,
    `Wallet: ${String(holder).toLowerCase()}`,
    `Token: ${tokenId === '' || tokenId === null || tokenId === undefined ? 'any' : String(tokenId)}`,
    `Issued: ${issuedAt}`,
  ].join('\n')

/** The QR payload: compact JSON, prefixed so a scanner can tell a Hup ticket from any other QR. */
export const encodeTicketCode = ({ chainId, dropId, holder, tokenId = '', issuedAt, signature }) =>
  `HUPTIX:${JSON.stringify({ c: chainId, d: String(dropId), h: holder, t: tokenId === '' ? '' : String(tokenId), i: issuedAt, s: signature })}`

/** @returns {{chainId: number, dropId: string, holder: string, tokenId: string, issuedAt: number, signature: string}|null} */
export const decodeTicketCode = (code) => {
  const text = String(code ?? '').trim()
  if (!text.startsWith('HUPTIX:')) return null
  try {
    const raw = JSON.parse(text.slice(7))
    if (!raw || typeof raw.s !== 'string') return null
    return { chainId: Number(raw.c), dropId: String(raw.d), holder: String(raw.h), tokenId: String(raw.t ?? ''), issuedAt: Number(raw.i), signature: raw.s }
  } catch {
    return null
  }
}
