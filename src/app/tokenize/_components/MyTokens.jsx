'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useConnection } from 'wagmi'
import clsx from 'clsx'
import { Spinner } from '@/components/Loading'
import HupMark from '@/components/ui/HupMark'
import { appChains } from '@/config/contracts'
import { readTokenizeMetadata } from '@/config/tokenize'
import { useClientMounted } from '@/hooks/useClientMount'
import { useDropCollection } from '@/hooks/useDropCollection'
import { getChainIconUrl } from '@/lib/chains'
import { dropStandardLabel } from '@/lib/drops'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import styles from './TokenizeWizard.module.scss'
import card from './MyTokens.module.scss'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
/** "3d", "5h", "12m" since launch, as the drops directory's age chip reads. */
const ageLabel = (seconds) => {
  const age = Math.max(0, Math.floor(Date.now() / 1000 - seconds))
  if (age >= 86400) return `${Math.floor(age / 86400)}d`
  if (age >= 3600) return `${Math.floor(age / 3600)}h`
  return `${Math.max(1, Math.floor(age / 60))}m`
}

const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** A detail as the card shows it: the template's date field read as a local date and time. */
const formatDetail = (template, detail) => {
  const field = template?.fields.find((item) => item.label === detail.label)
  if (field?.type !== 'datetime-local') return detail.value
  const date = new Date(detail.value)
  return Number.isNaN(date.getTime()) ? detail.value : dateTimeFormat.format(date)
}

/** The launch terms worth calling out: the ones that differ from a plain, tradeable token. */
const termLabels = (terms) =>
  terms ? [terms.transferable === false && 'Non-transferable', terms.revocable && 'Revocable', terms.burnable && 'Burnable'].filter(Boolean) : []

/**
 * One token, named and pictured from its own collection, so it reads right before any indexer
 * does — with the template it was made from, its main details and its launch terms.
 */
function TokenCard({ token }) {
  const { name, image, metadata } = useDropCollection({ chainId: token.chainId, collection: token.collection, standardId: token.standardId })
  const { template, terms, details } = readTokenizeMetadata(metadata)
  const chain = appChains.find((item) => item.id === token.chainId)
  const icon = getChainIconUrl(token.chainId)
  const art = image ? resolveStorageImageUrl(image) : ''
  // The first two details are the ones that tell tokens apart (a ticket's date and venue)
  const summary = details
    .slice(0, 2)
    .map((detail) => formatDetail(template, detail))
    .join(' · ')
  const flags = termLabels(terms)
  const created = token.createdAt ? dateFormat.format(new Date(token.createdAt * 1000)) : ''
  // The overlay chips take no pointer, so the chain (an icon up there) and date are named here
  const tooltip = [name, template?.label, chain?.name ?? `Network ${token.chainId}`, `drop #${token.dropId}`, created && `created ${created}`].filter(Boolean).join(' · ')

  return (
    <li className={card.card}>
      <Link href={`/tokenize/${token.chainId}/${token.dropId}`} className={card.card__link} title={tooltip}>
        <span className={card.card__media}>
          {art ? (
            <img src={art} alt="" loading="lazy" />
          ) : (
            <span className={card.card__fallback} aria-hidden="true">
              {template ? <span className={card.card__emoji}>{template.emoji}</span> : <HupMark size={30} />}
            </span>
          )}
        </span>

        <span className={card.card__info}>
          <span className={card.card__nameRow}>
            <strong className={card.card__name}>{name || `Token #${token.dropId}`}</strong>
            <span className={card.card__ticker}>{dropStandardLabel(token.standardId)}</span>
          </span>
          <span className={card.card__summary}>{summary || `Drop #${token.dropId}`}</span>
          {flags.length > 0 && (
            <span className={card.card__terms}>
              {flags.map((flag) => (
                <span key={flag} className={card.card__term}>
                  {flag}
                </span>
              ))}
            </span>
          )}
        </span>
      </Link>

      {/* Rides over the artwork, outside the card's link, like the drops directory's tiles */}
      <span className={card.card__overlay}>
        <span className={clsx(card.card__chip, card['card__chip--age'])}>
          {icon && <img src={icon} alt="" loading="lazy" />}
          {token.createdAt ? ageLabel(token.createdAt) : chain?.name}
        </span>
        <span className={clsx(card.card__chip, card['card__chip--kind'])}>
          {template ? (
            <>
              <span aria-hidden="true">{template.emoji}</span> {template.label}
            </>
          ) : metadata ? (
            'Custom drop'
          ) : (
            '…'
          )}
        </span>
      </span>
    </li>
  )
}

/**
 * The connected wallet's tokenized drops, read from the chain (api/v1/tokenize/mine), each opening
 * its own Tokenize page. Shown whenever a wallet is connected — with a loading state and an empty
 * line — so the section never silently disappears.
 */
export default function MyTokens() {
  const { address } = useConnection()
  // The browser can know its wallet before React has taken over a page the server drew without one
  const mounted = useClientMounted()
  const [state, setState] = useState({ wallet: null, tokens: null, error: null })

  useEffect(() => {
    if (!address) return undefined
    let live = true
    fetch(`/api/v1/tokenize/mine?creator=${address}`)
      .then((response) => response.json())
      .then((json) => {
        if (!live) return
        setState(json?.success ? { wallet: address, tokens: json.data.tokens, error: null } : { wallet: address, tokens: [], error: json?.error || 'Could not load your tokens' })
      })
      .catch(() => live && setState({ wallet: address, tokens: [], error: 'Could not load your tokens' }))
    return () => {
      live = false
    }
  }, [address])

  if (!mounted || !address) return null
  const tokens = state.wallet === address ? state.tokens : null

  return (
    <section className={styles.mine} aria-labelledby="my-tokens-title">
      <h2 id="my-tokens-title" className={styles.mine__title}>
        Your tokens
      </h2>
      {tokens === null && <Spinner size={20} label="Loading your tokens" />}
      {tokens?.length === 0 && <p className={styles.wizard__fine}>{state.error ?? 'Nothing yet. Pick a template below to make your first.'}</p>}
      {tokens?.length > 0 && (
        <ul className={card.grid}>
          {tokens.map((token) => (
            <TokenCard key={`${token.chainId}-${token.dropId}`} token={token} />
          ))}
        </ul>
      )}
    </section>
  )
}
