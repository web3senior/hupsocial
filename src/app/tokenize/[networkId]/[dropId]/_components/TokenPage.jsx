'use client'

import Link from 'next/link'
import { zeroAddress } from 'viem'
import { useReadContract } from 'wagmi'
import { ArrowLeftIcon, ArrowSquareOutIcon, StorefrontIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import EmptyState from '@/components/ui/EmptyState'
import TokenizeTools from '@/components/tokenize/TokenizeTools'
import { appChains, CONTRACTS } from '@/config/contracts'
import { readTokenizeMetadata } from '@/config/tokenize'
import { useDropCollection } from '@/hooks/useDropCollection'
import { getChainIconUrl } from '@/lib/chains'
import { DROP_RECORD_ABI, isV2Standard } from '@/lib/drops'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import styles from './TokenPage.module.scss'

/**
 * /tokenize/[networkId]/[dropId]: one tokenized thing, on its own page. The creator works here —
 * send to wallets, take back, check guests in, fulfil redemptions — and holders show their ticket
 * or redeem. The drop page stays about the collection and its mint; this page is about using it.
 */
export default function TokenPage({ networkId, dropId }) {
  const chainId = Number(networkId)
  const chain = appChains.find((item) => item.id === chainId)
  const engine = CONTRACTS[`chain${chainId}`]?.drops || null
  let id = null
  try {
    id = BigInt(dropId)
  } catch {
    // An id that isn't a number is simply not a drop
  }

  const { data: drop, isLoading } = useReadContract({
    abi: DROP_RECORD_ABI,
    address: engine,
    functionName: 'getDrop',
    args: [id ?? 0n],
    chainId,
    query: { enabled: Boolean(engine && id) },
  })
  const collection = drop?.collection && drop.collection !== zeroAddress ? drop.collection : null
  const { name, image, description, metadata } = useDropCollection({ chainId, collection, standardId: drop ? Number(drop.standardId) : undefined })

  // The template's tools only (a certificate has no door to check guests in at). A drop made
  // outside Tokenize gets every tool; until its metadata loads, none of the template-only ones
  const template = readTokenizeMetadata(metadata).template
  const actions = metadata ? (template?.actions ?? null) : []

  if (!engine || id === null) return <EmptyState size="lg">This token doesn&rsquo;t exist.</EmptyState>
  if (isLoading) return <Spinner size={24} label="Loading token" />
  if (!collection) return <EmptyState size="lg">This token doesn&rsquo;t exist.</EmptyState>

  const icon = getChainIconUrl(chainId)
  const imageUrl = image ? resolveStorageImageUrl(image, { width: 160 }) : ''

  return (
    <div className={styles.token}>
      <Link href="/tokenize" className={styles.token__back}>
        <ArrowLeftIcon size={14} aria-hidden="true" /> Tokenize
      </Link>

      <header className={styles.head}>
        {imageUrl ? <img src={imageUrl} alt="" className={styles.head__image} /> : <span className={styles.head__image} />}
        <div className={styles.head__text}>
          <h1 className={styles.head__title}>{name || `Token #${dropId}`}</h1>
          <p className={styles.head__meta}>
            {icon && <img src={icon} alt="" className={styles.head__chain} />}
            {chain?.name ?? `Network ${chainId}`}
            <Link href={`/drops/${chainId}/${dropId}`} className={styles.head__link}>
              Drop page <ArrowSquareOutIcon size={13} aria-hidden="true" />
            </Link>
          </p>
          {/* Every token and who holds it lives on the collection's Marketplace page */}
          <div className={styles.head__actions}>
            <Link href={`/nfts/${chainId}/collection/${collection}`} className={styles.head__button}>
              <StorefrontIcon size={15} aria-hidden="true" /> View in Marketplace
            </Link>
          </div>
          {description && <p className={styles.head__description}>{description}</p>}
        </div>
      </header>

      {!isV2Standard(drop.standardId) && (
        <p className={styles.token__note}>
          This drop was created before Tokenize&rsquo;s new contracts, so sending to wallets and taking back aren&rsquo;t available. Tickets and redeeming still work.
        </p>
      )}

      <TokenizeTools chainId={chainId} dropId={dropId} drop={drop} collection={collection} actions={actions} />
    </div>
  )
}
