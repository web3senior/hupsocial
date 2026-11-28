/**
 * @file lib/tokenize/mine.js
 * @description A creator's tokenized drops, read from each network's Drops engine. Server-only.
 *
 * The drops index (cidex) is fine for browsing but lags, and a database that no indexer feeds (a
 * local copy) never fills at all — so "Your tokens" asks the chain instead. Every network with an
 * engine is scanned for drops whose standard is a V2 one (lib/drops.js isV2Standard). A drop's
 * record never changes the fields used here (creator, collection, standard), so records are kept
 * for the life of the process and each later call only reads drops created since.
 */

import { getAddress, zeroAddress } from 'viem'
import { CONTRACTS } from '@/config/contracts'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { DROP_RECORD_ABI, isV2Standard } from '@/lib/drops'
import { isHiddenDrop } from '@/config/hiddenDrops'

const COUNT_ABI = [{ name: 'dropCount', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }]
const READ_CONCURRENCY = 8
const COUNT_TTL_MS = 30_000

// chainId → { records: Map<dropId, {creator, collection, standardId, createdAt}>, countAt, count }
const chains = new Map()

const enginesByChain = () =>
  Object.entries(CONTRACTS)
    .map(([key, value]) => ({ chainId: Number(key.replace('chain', '')), engine: value?.drops }))
    .filter((entry) => Number.isFinite(entry.chainId) && entry.engine)

/** Reads ids in small parallel batches; a failed read just leaves that drop out this time. */
const readRecords = async (client, engine, ids) => {
  const records = []
  for (let index = 0; index < ids.length; index += READ_CONCURRENCY) {
    const batch = ids.slice(index, index + READ_CONCURRENCY)
    const results = await Promise.allSettled(batch.map((id) => client.readContract({ address: engine, abi: DROP_RECORD_ABI, functionName: 'getDrop', args: [BigInt(id)] })))
    results.forEach((result, offset) => {
      if (result.status !== 'fulfilled' || !result.value?.collection || result.value.collection === zeroAddress) return
      records.push([batch[offset], { creator: getAddress(result.value.creator), collection: getAddress(result.value.collection), standardId: Number(result.value.standardId), createdAt: Number(result.value.createdAt) }])
    })
  }
  return records
}

/** Brings one chain's record cache up to its current drop count. */
const syncChain = async ({ chainId, engine }) => {
  const client = getServerPublicClient(chainId)
  if (!client) return null
  const state = chains.get(chainId) ?? { records: new Map(), countAt: 0, count: 0 }
  chains.set(chainId, state)
  if (Date.now() - state.countAt > COUNT_TTL_MS) {
    state.count = Number(await client.readContract({ address: engine, abi: COUNT_ABI, functionName: 'dropCount' }))
    state.countAt = Date.now()
  }
  const missing = []
  for (let id = 1; id <= state.count; id += 1) if (!state.records.has(id)) missing.push(id)
  if (missing.length) for (const [id, record] of await readRecords(client, engine, missing)) state.records.set(id, record)
  return state
}

/**
 * Every V2 drop the wallet created, newest first, across all networks.
 * @returns {Promise<{chainId: number, dropId: number, collection: string, standardId: number, createdAt: number}[]>}
 */
export const listCreatorTokens = async (creator) => {
  const wallet = getAddress(creator)
  const settled = await Promise.allSettled(enginesByChain().map((entry) => syncChain(entry).then((state) => ({ ...entry, state }))))
  const tokens = []
  for (const result of settled) {
    if (result.status !== 'fulfilled' || !result.value.state) continue
    const { chainId, state } = result.value
    for (const [dropId, record] of state.records) {
      if (record.creator === wallet && isV2Standard(record.standardId) && !isHiddenDrop(chainId, dropId)) tokens.push({ chainId, dropId, collection: record.collection, standardId: record.standardId, createdAt: record.createdAt })
    }
  }
  return tokens.sort((a, b) => b.createdAt - a.createdAt)
}
