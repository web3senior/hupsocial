'use client'

import { useState } from 'react'
import { useConfig } from 'wagmi'
import { getConnection, switchChain, watchAsset } from 'wagmi/actions'
import { ArrowSquareOutIcon, WalletIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import CopyButton from '@/components/ui/CopyButton'
import ChainTag from '@/components/stocks/ChainTag'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { resolveChain } from '@/lib/chains'
import { openConnect } from '@/lib/connectDialog'
import { shortAddress } from '@/lib/address'
import styles from './TokenContracts.module.scss'

/** Adds one token to the connected wallet (EIP-747), on its own chain. */
function AddToWallet({ listing }) {
  const config = useConfig()
  const { isConnected } = useEvmWallet()
  const [adding, setAdding] = useState(false)

  const add = async () => {
    if (!isConnected) {
      openConnect()
      return
    }
    setAdding(true)
    try {
      const connection = getConnection(config)
      const connector = connection.connector
      // Most wallets add a token to the chain they're on, so it has to be the token's own chain
      if (connection.chainId !== listing.chainId) await switchChain(config, { chainId: listing.chainId, connector })
      const added = await watchAsset(config, {
        connector,
        type: 'ERC20',
        options: {
          address: listing.address,
          // EIP-747 caps the symbol at 11 characters
          symbol: listing.symbol.slice(0, 11),
          decimals: listing.decimals,
          ...(listing.logo ? { image: listing.logo } : {}),
        },
      })
      if (added) toast(`${listing.symbol} added to your wallet`, 'success')
    } catch (error) {
      const code = error.code ?? error.cause?.code
      const message = error.shortMessage || error.message || ''
      if (code === 4001 || /reject|denied|cancel/i.test(message)) return
      toast(
        code === 4200 || code === -32601 || /not supported|unsupported|not implemented|method not found/i.test(message)
          ? 'This wallet does not support adding tokens from the app. Copy the address and add it by hand.'
          : 'Could not add the token to your wallet.',
        'error',
      )
    } finally {
      setAdding(false)
    }
  }

  return (
    <button type="button" className={styles.contracts__button} onClick={add} disabled={adding}>
      {adding ? <Spinner size={14} label="Adding" /> : <WalletIcon size={15} aria-hidden="true" />} Add to wallet
    </button>
  )
}

/**
 * Every token for one stock: which issuer and chain, its contract address to copy, a link to the
 * chain's explorer, and a one-tap add to the wallet. The address is the token's identity — any
 * token can call itself NVDA, so this is what a reader checks before trusting one.
 */
export default function TokenContracts({ listings }) {
  return (
    <section className={styles.contracts} aria-labelledby="contracts-title">
      <h2 id="contracts-title" className={styles.contracts__title}>
        Token contracts
      </h2>
      <ul className={styles.contracts__list}>
        {listings.map((listing) => {
          const explorer = resolveChain(listing.chainId)?.blockExplorers?.default?.url
          return (
            <li key={listing.issuer} className={styles.contracts__row}>
              <span className={styles.contracts__who}>
                <ChainTag issuer={listing.issuer} showChain size="md" />
                <span className={styles.contracts__symbol}>{listing.symbol}</span>
              </span>
              <span className={styles.contracts__address}>
                <code title={listing.address}>{shortAddress(listing.address, { head: 8, tail: 6 })}</code>
                <CopyButton value={listing.address} title={`Copy ${listing.symbol} contract address`} toastMessage="Contract address copied" />
                {explorer && (
                  <a href={`${explorer.replace(/\/$/, '')}/token/${listing.address}`} target="_blank" rel="noopener noreferrer" className={styles.contracts__explorer} aria-label={`${listing.symbol} on the ${resolveChain(listing.chainId)?.name ?? ''} explorer`}>
                    <ArrowSquareOutIcon size={15} aria-hidden="true" />
                  </a>
                )}
              </span>
              <AddToWallet listing={listing} />
            </li>
          )
        })}
      </ul>
      <p className={styles.contracts__fine}>Only trust a token at these addresses: any token can call itself {listings[0]?.symbol}.</p>
    </section>
  )
}
