'use client'

/**
 * @file components/island/PayWith.jsx
 * @description "Pay with (logo) LYX": the coin island purchases are paid in, and a menu of every coin
 * Hup takes (usePayChain). Prices stay in dollars; the coin only decides what the wallet sends.
 * Inherits its text colour, so it sits on the frosted panels and the white dialogs alike.
 */

import clsx from 'clsx'
import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react'
import NativePopover from '@/components/ui/NativePopover'
import { getChainIconUrl } from '@/lib/chains'
import usePayChain, { AUTO, PAY_CHAINS, setPayChoice } from './usePayChain'
import styles from './PayWith.module.scss'

/** A network's logo, or its coin's first letter when it has none. */
function CoinLogo({ chain, size = 16 }) {
  const icon = getChainIconUrl(chain.id)
  if (!icon) {
    return (
      <span className={styles.payWith__letter} style={{ width: size, height: size }} aria-hidden="true">
        {chain.nativeCurrency.symbol[0]}
      </span>
    )
  }
  return <img src={icon} alt="" width={size} height={size} className={styles.payWith__logo} />
}

/**
 * @param {{ className?: string, compact?: boolean }} props `compact` drops the "Pay with" words,
 *   for tight rows.
 */
export default function PayWith({ className, compact = false }) {
  const { chain, choice, walletChain } = usePayChain()
  const symbol = chain.nativeCurrency.symbol
  const pick = (id, close) => {
    setPayChoice(id)
    close()
  }

  return (
    <NativePopover
      placement="bottom-start"
      className={styles.payWith__menu}
      trigger={
        <button type="button" className={clsx(styles.payWith, className)} aria-label={`Paying with ${symbol} on ${chain.name}. Change the coin`} title={`${symbol} on ${chain.name}`}>
          {!compact && <span className={styles.payWith__label}>Pay with</span>}
          <CoinLogo chain={chain} />
          <strong>{symbol}</strong>
          <CaretDownIcon size={12} weight="bold" aria-hidden="true" />
        </button>
      }
    >
      {({ close }) => (
        <div className={styles.payWith__body}>
          <p className={styles.payWith__hint}>Prices are in dollars. You pay that amount in the coin you pick, at today’s price.</p>
          <ul className={styles.payWith__list}>
            <li>
              <button type="button" className={clsx(styles.payWith__option, choice === AUTO && styles['payWith__option--on'])} aria-pressed={choice === AUTO} onClick={() => pick(AUTO, close)}>
                <span className={styles.payWith__auto} aria-hidden="true">
                  ⚡
                </span>
                <span className={styles.payWith__name}>
                  <strong>Auto</strong>
                  <span>{walletChain ? `Your wallet’s network (${walletChain.nativeCurrency.symbol})` : 'Your wallet’s network, or LYX'}</span>
                </span>
                {choice === AUTO && <CheckIcon size={14} weight="bold" aria-hidden="true" />}
              </button>
            </li>
            {PAY_CHAINS.map((item) => (
              <li key={item.id}>
                <button type="button" className={clsx(styles.payWith__option, choice === item.id && styles['payWith__option--on'])} aria-pressed={choice === item.id} onClick={() => pick(item.id, close)}>
                  <CoinLogo chain={item} size={20} />
                  <span className={styles.payWith__name}>
                    <strong>{item.nativeCurrency.symbol}</strong>
                    <span>{item.name}</span>
                  </span>
                  {choice === item.id && <CheckIcon size={14} weight="bold" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </NativePopover>
  )
}
