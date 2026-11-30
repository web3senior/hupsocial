/**
 * @file lib/globeContracts.js
 * @description The slices of HupGlobes and HupGlobeDecor the app calls, and the globe status
 * codes HupGlobes.statusOf returns. Server-safe: no React, no wallet.
 */

import { parseAbi } from 'viem'

export const GLOBES_ABI = parseAbi([
  'function mintPrice() view returns (uint256)',
  'function totalMinted() view returns (uint256)',
  'function statusOf(bytes32 tokenId) view returns (uint8)',
  'function globes(bytes32 tokenId) view returns (uint64 commitBlock, uint32 generator, bytes32 seed)',
  'function tokenOwnerOf(bytes32 tokenId) view returns (address)',
  'function tokenIdsOf(address tokenOwner) view returns (bytes32[])',
  'function owner() view returns (address)',
  'function mint(uint256 amount) payable',
  'function reveal(bytes32 tokenId)',
  'function revealBatch(bytes32[] tokenIds)',
  'function recommit(bytes32 tokenId) payable',
  'function withdraw(address to, uint256 amount)',
  'function setDataBatch(bytes32[] dataKeys, bytes[] dataValues)',
  'function getDataBatch(bytes32[] dataKeys) view returns (bytes[])',
])

export const GLOBE_DECOR_ABI = parseAbi([
  'function itemTypes(uint256 typeId) view returns (uint128 price, uint32 maxSupply, uint32 minted, uint32 saleStartsAt, uint32 saleEndsAt, bool active)',
  'function onSale(uint256 typeId) view returns (bool)',
  'function tokenIdsOf(address tokenOwner) view returns (bytes32[])',
  'function itemTypeOf(bytes32 tokenId) view returns (uint256)',
  'function inscriptionOf(bytes32 tokenId) view returns (string)',
  'function inscribe(bytes32 tokenId, string text)',
  'function buy(uint256 typeId, address to, uint256 amount) payable',
  'function buyBatch(uint256[] typeIds, address to) payable',
  'function itemTypeCount() view returns (uint256)',
  'function inscribable(uint256 typeId) view returns (bool)',
  'function owner() view returns (address)',
  'function createItemTypes((uint128 price, uint32 maxSupply, uint32 saleStartsAt, uint32 saleEndsAt, bool inscribable)[] items) returns (uint256)',
  'function updateItemType(uint256 typeId, uint128 price, uint32 maxSupply, uint32 saleStartsAt, uint32 saleEndsAt, bool active)',
  'function withdraw(address to, uint256 amount)',
  'function setDataBatch(bytes32[] dataKeys, bytes[] dataValues)',
  'function getDataBatch(bytes32[] dataKeys) view returns (bytes[])',
])

// --- Status ---

export const GLOBE_STATUS = {
  NONE: 0,
  COMMITTED: 1,
  REVEALABLE: 2,
  EXPIRED: 3,
  REVEALED: 4,
}
