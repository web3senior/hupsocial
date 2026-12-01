'use client'

/**
 * @file hooks/useGlobeChain.js
 * @description What the Globes pages read from LUKSO, in four parts:
 *   useGlobeToken(number)     one globe: where it stands, its seed once revealed, who holds it
 *   useGlobeDecor(owner)      the decor a wallet holds (what its globes wear) and the shop's terms
 *   useGlobeCollection(wallet) mint price, how many are minted, and the wallet's own globes
 *   useMintedGlobes(total, n)  the newest n globes minted by anyone, for the home page list
 * Each switches itself off while its contract address is empty, so the pages work as previews
 * before deployment.
 */

import { useMemo } from 'react'
import { isAddress, zeroAddress } from 'viem'
import { useReadContract, useReadContracts } from 'wagmi'
import { GLOBE_DECOR, GLOBE_DECOR_ADDRESS, GLOBES_ADDRESS, GLOBES_CHAIN_ID, SAND_WRITING, decorByTypeId, globeTokenId } from '@/config/globes'
import { GLOBE_DECOR_ABI, GLOBE_STATUS, GLOBES_ABI } from '@/lib/globeContracts'

// Reading the type of more tokens than this would be a page of calls; nobody shows more anyway
const MAX_DECOR_TOKENS = 120
// A wallet's globes listed on the home page
const MAX_OWN_GLOBES = 60

const resultOf = (entry) => (entry?.status === 'success' ? entry.result : undefined)
const globeContract = { address: GLOBES_ADDRESS, abi: GLOBES_ABI, chainId: GLOBES_CHAIN_ID }
const decorContract = { address: GLOBE_DECOR_ADDRESS, abi: GLOBE_DECOR_ABI, chainId: GLOBES_CHAIN_ID }

// While a commit waits for its block, poll so the reveal button shows up on its own
const pollWhileRolling = (statuses) =>
  statuses.some((status) => status === GLOBE_STATUS.COMMITTED || status === GLOBE_STATUS.REVEALABLE) ? 4000 : false

// --- One globe ---

export function useGlobeToken(number) {
  const configured = Boolean(GLOBES_ADDRESS) && Boolean(number)
  const tokenId = number ? globeTokenId(number) : null
  const read = useReadContracts({
    contracts: tokenId
      ? [
          { ...globeContract, functionName: 'statusOf', args: [tokenId] },
          { ...globeContract, functionName: 'globes', args: [tokenId] },
          { ...globeContract, functionName: 'tokenOwnerOf', args: [tokenId] },
          { ...globeContract, functionName: 'mintPrice' },
        ]
      : [],
    query: {
      enabled: configured,
      refetchInterval: (query) => pollWhileRolling([resultOf(query.state.data?.[0])]),
    },
  })
  const [statusEntry, globeEntry, ownerEntry, priceEntry] = read.data || []
  const status = resultOf(statusEntry)
  const record = resultOf(globeEntry)
  const owner = resultOf(ownerEntry)
  return {
    configured,
    tokenId,
    loading: configured && read.isLoading,
    status: configured ? status : undefined,
    seed: status === GLOBE_STATUS.REVEALED && record ? record[2] : null,
    commitBlock: record ? record[0] : null,
    // tokenOwnerOf reverts for a globe not minted yet
    owner: owner && owner !== zeroAddress ? owner : null,
    mintPrice: resultOf(priceEntry),
    refetch: read.refetch,
  }
}

// --- The decor a wallet holds, and the shop ---

export function useGlobeDecor(owner) {
  const configured = Boolean(GLOBE_DECOR_ADDRESS)
  const valid = isAddress(owner || '')

  const heldRead = useReadContract({
    ...decorContract,
    functionName: 'tokenIdsOf',
    args: valid ? [owner] : undefined,
    query: { enabled: configured && valid },
  })
  const tokenIds = useMemo(() => (valid ? (heldRead.data || []).slice(0, MAX_DECOR_TOKENS) : []), [heldRead.data, valid])
  const typesRead = useReadContracts({
    contracts: tokenIds.map((tokenId) => ({ ...decorContract, functionName: 'itemTypeOf', args: [tokenId] })),
    query: { enabled: configured && tokenIds.length > 0 },
  })
  const ownedTypeIds = useMemo(() => {
    const ids = new Set()
    for (const entry of typesRead.data || []) {
      const typeId = resultOf(entry)
      if (typeId !== undefined) ids.add(Number(typeId))
    }
    return ids
  }, [typesRead.data])

  // Sand Writing tokens held, and what each says; the first one with words is the one drawn
  const writingTokenIds = useMemo(
    () => tokenIds.filter((_, i) => Number(resultOf(typesRead.data?.[i]) ?? 0) === SAND_WRITING?.typeId),
    [tokenIds, typesRead.data],
  )
  const inscriptionsRead = useReadContracts({
    contracts: writingTokenIds.map((tokenId) => ({ ...decorContract, functionName: 'inscriptionOf', args: [tokenId] })),
    query: { enabled: configured && writingTokenIds.length > 0 },
  })
  const writing = useMemo(() => {
    if (!writingTokenIds.length) return null
    const texts = writingTokenIds.map((_, i) => resultOf(inscriptionsRead.data?.[i]) || '')
    const index = Math.max(0, texts.findIndex(Boolean))
    return { tokenId: writingTokenIds[index], text: texts[index] }
  }, [writingTokenIds, inscriptionsRead.data])

  // Things in catalog order, so the first pieces bought claim the best spots and keep them
  const ownedKinds = useMemo(
    () => GLOBE_DECOR.filter((item) => item.category === 'things' && ownedTypeIds.has(item.typeId)).map((item) => item.kind),
    [ownedTypeIds],
  )
  // A globe wears one backdrop, one glass and one weather: of several held, the newest (highest id)
  const worn = useMemo(() => {
    const newest = { backdrop: null, glass: null, weather: null }
    tokenIds.forEach((tokenId, i) => {
      const item = decorByTypeId(resultOf(typesRead.data?.[i]))
      if (!item || !(item.category in newest)) return
      const id = BigInt(tokenId)
      if (!newest[item.category] || id > newest[item.category].id) newest[item.category] = { id, kind: item.kind }
    })
    return { backdrop: newest.backdrop?.kind || null, glass: newest.glass?.kind || null, weather: newest.weather?.kind || null }
  }, [tokenIds, typesRead.data])

  const shopRead = useReadContracts({
    contracts: GLOBE_DECOR.flatMap((item) => [
      { ...decorContract, functionName: 'itemTypes', args: [BigInt(item.typeId)] },
      { ...decorContract, functionName: 'onSale', args: [BigInt(item.typeId)] },
    ]),
    query: { enabled: configured },
  })
  const shop = useMemo(() => {
    const terms = new Map()
    if (!shopRead.data) return terms
    GLOBE_DECOR.forEach((item, i) => {
      const type = resultOf(shopRead.data[i * 2])
      // An id the contract hasn't defined yet reads as all zeros (every real type has a cap)
      if (!type || type[1] === 0) return
      terms.set(item.typeId, {
        price: type[0],
        maxSupply: Number(type[1]),
        minted: Number(type[2]),
        saleStartsAt: Number(type[3]),
        saleEndsAt: Number(type[4]),
        active: type[5],
        onSale: resultOf(shopRead.data[i * 2 + 1]) === true,
      })
    })
    return terms
  }, [shopRead.data])

  const refetch = async () => {
    await Promise.all([heldRead.refetch(), shopRead.refetch()])
    await typesRead.refetch()
    await inscriptionsRead.refetch()
  }

  return { configured, ownedTypeIds, ownedKinds, backdrop: worn.backdrop, glass: worn.glass, weather: worn.weather, writing, shop, refetch }
}

// --- The collection, and a wallet's own globes ---

export function useGlobeCollection(wallet) {
  const configured = Boolean(GLOBES_ADDRESS)
  const valid = isAddress(wallet || '')

  const termsRead = useReadContracts({
    contracts: [
      { ...globeContract, functionName: 'mintPrice' },
      { ...globeContract, functionName: 'totalMinted' },
    ],
    query: { enabled: configured },
  })
  const ownRead = useReadContract({
    ...globeContract,
    functionName: 'tokenIdsOf',
    args: valid ? [wallet] : undefined,
    query: { enabled: configured && valid },
  })
  const tokenIds = useMemo(() => (valid ? (ownRead.data || []).slice(0, MAX_OWN_GLOBES) : []), [ownRead.data, valid])
  const detailsRead = useReadContracts({
    contracts: tokenIds.flatMap((tokenId) => [
      { ...globeContract, functionName: 'statusOf', args: [tokenId] },
      { ...globeContract, functionName: 'globes', args: [tokenId] },
    ]),
    query: {
      enabled: configured && tokenIds.length > 0,
      refetchInterval: (query) => pollWhileRolling((query.state.data || []).filter((_, i) => i % 2 === 0).map(resultOf)),
    },
  })
  const globes = useMemo(
    () =>
      tokenIds
        .map((tokenId, i) => {
          const status = resultOf(detailsRead.data?.[i * 2])
          const record = resultOf(detailsRead.data?.[i * 2 + 1])
          return { number: Number(BigInt(tokenId)), tokenId, status, seed: status === GLOBE_STATUS.REVEALED && record ? record[2] : null, commitBlock: record ? record[0] : null }
        })
        .sort((a, b) => a.number - b.number),
    [tokenIds, detailsRead.data],
  )

  const refetch = async () => {
    await Promise.all([termsRead.refetch(), ownRead.refetch()])
    await detailsRead.refetch()
  }

  return {
    configured,
    mintPrice: resultOf(termsRead.data?.[0]),
    totalMinted: resultOf(termsRead.data?.[1]) !== undefined ? Number(resultOf(termsRead.data?.[1])) : undefined,
    globes,
    refetch,
  }
}

// --- Every minted globe, newest first ---

/**
 * The newest `shown` globes of the `totalMinted` so far. Token ids count up from 1, so the list
 * is just the numbers totalMinted, totalMinted - 1, … with each one's state, seed and holder.
 */
export function useMintedGlobes(totalMinted, shown) {
  const configured = Boolean(GLOBES_ADDRESS)
  const numbers = useMemo(() => {
    if (!totalMinted) return []
    const last = Math.max(1, totalMinted - shown + 1)
    return Array.from({ length: totalMinted - last + 1 }, (_, i) => totalMinted - i)
  }, [totalMinted, shown])
  const read = useReadContracts({
    contracts: numbers.flatMap((number) => {
      const tokenId = globeTokenId(number)
      return [
        { ...globeContract, functionName: 'statusOf', args: [tokenId] },
        { ...globeContract, functionName: 'globes', args: [tokenId] },
        { ...globeContract, functionName: 'tokenOwnerOf', args: [tokenId] },
      ]
    }),
    query: {
      enabled: configured && numbers.length > 0,
      // Keep the cards already shown while "Show more" reads a longer list. Only while it still
      // starts at the same globe: then the earlier results line up by index (a new mint shifts them)
      placeholderData: (previous, previousQuery) =>
        previousQuery?.queryKey?.[1]?.contracts?.[0]?.args?.[0] === (numbers.length ? globeTokenId(numbers[0]) : null) ? previous : undefined,
      refetchInterval: (query) => pollWhileRolling((query.state.data || []).filter((_, i) => i % 3 === 0).map(resultOf)),
    },
  })
  const globes = useMemo(
    () =>
      numbers.map((number, i) => {
        const status = resultOf(read.data?.[i * 3])
        const record = resultOf(read.data?.[i * 3 + 1])
        return { number, tokenId: globeTokenId(number), status, seed: status === GLOBE_STATUS.REVEALED && record ? record[2] : null, owner: resultOf(read.data?.[i * 3 + 2]) || null }
      }),
    [numbers, read.data],
  )
  return { globes, loading: configured && numbers.length > 0 && (read.isLoading || read.isPlaceholderData), refetch: read.refetch }
}
