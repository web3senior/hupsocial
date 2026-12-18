'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { CheckIcon, GiftIcon, SealCheckIcon, SparkleIcon } from '@phosphor-icons/react'
import { useConnection } from 'wagmi'
import { lukso } from 'wagmi/chains'
import { useActiveChain } from '@/hooks/useActiveChain'
import { usePremium, sellingPlans } from '@/hooks/usePremium'
import { resolveChain } from '@/lib/chains'
import { chainIconFor, networkColorStyle } from '@/lib/networkColors'
import { coinEstimate, formatUsd, PLAN_LABELS, PLAN_MONTHLY, PLAN_YEARLY, PREMIUM_PERKS, yearlySavingPercentUsd } from '@/lib/premium'
import EmptyState from '@/components/ui/EmptyState'
import { toast } from '@/components/NextToast'
import PremiumCheckoutDialog, { resumePremiumOrders } from './PremiumCheckoutDialog'
import PremiumStatus from './PremiumStatus'
import blueCheckMark from '@/../public/icons/blue-checkmark.svg'
import styles from './PremiumPlans.module.scss'

export default function PremiumPlans() {
  const { chainId: activeChainId } = useActiveChain()
  const { address } = useConnection()
  const { isPremium, expiresAt, complimentary, plans, prices, paymentChainIds, purchases, live, isLoading, refresh } = usePremium()

  const [planId, setPlanId] = useState(PLAN_YEARLY)
  const [pickedChainId, setPickedChainId] = useState(null)
  const [giftTo, setGiftTo] = useState(null)
  const checkoutRef = useRef(null)

  /* A purchase paid on an earlier visit whose confirm never landed is finished here, so money
     that has moved always becomes premium. */
  useEffect(() => {
    if (!address) return
    resumePremiumOrders((result) => {
      toast(result.gifted ? 'Your earlier gift is confirmed. Their premium is live' : 'Your earlier payment is confirmed. Premium is live', 'success')
      refresh()
    })
  }, [address, refresh])

  // Follow the wallet where its coin pays, so the default costs no clicks. LUKSO otherwise.
  const fallbackChainId = paymentChainIds.includes(lukso.id) ? lukso.id : (paymentChainIds[0] ?? null)
  const chainId = pickedChainId ?? (paymentChainIds.includes(Number(activeChainId)) ? Number(activeChainId) : fallbackChainId)
  const chainInfo = resolveChain(chainId)
  const { monthly, yearly } = sellingPlans(plans)
  const selected = planId === PLAN_YEARLY ? yearly : monthly
  const saving = yearlySavingPercentUsd(monthly?.priceUsd, yearly?.priceUsd)
  const estimate = selected ? coinEstimate(selected.priceUsd, prices?.[chainId], chainInfo?.nativeCurrency?.symbol) : null

  const openCheckout = (recipient = null) => {
    setGiftTo(recipient)
    checkoutRef.current?.open()
  }

  if (!isLoading && !live) {
    return (
      <EmptyState size="lg" align="center" icon={SealCheckIcon}>
        Premium isn’t on sale right now. It’s coming.
      </EmptyState>
    )
  }

  return (
    <div className={styles.premium} style={networkColorStyle(chainInfo)}>
      <header className={styles.premium__hero}>
        <img
          className={styles.premium__banner}
          src="/premium.webp"
          alt=""
          width={1344}
          height={756}
          fetchPriority="high"
          decoding="async"
          aria-hidden="true"
        />
        <div className={styles.premium__intro}>
          <h1 className={styles.premium__title}>
            Hup Premium
            <img className={styles.premium__mark} src={blueCheckMark.src || blueCheckMark} alt="" width={24} height={24} aria-hidden="true" />
          </h1>
          <p className={styles.premium__lede}>
            Get the blue checkmark, theme your profile in your own colour, post longer video and go live. Pay with the coin of any network Hup
            runs on, from the wallet you already use.
          </p>
        </div>
      </header>

      {isPremium && (
        <PremiumStatus
          expiresAt={expiresAt}
          complimentary={complimentary}
          purchases={purchases}
          onRenew={() => openCheckout()}
          onGift={() => openCheckout('')}
        />
      )}

      <div className={styles.premium__billing} role="group" aria-label="Billing period">
        {[PLAN_MONTHLY, PLAN_YEARLY].map((id) => (
          <button
            key={id}
            type="button"
            className={clsx(styles.premium__billingOption, planId === id && styles['premium__billingOption--active'])}
            onClick={() => setPlanId(id)}
            aria-pressed={planId === id}
          >
            {PLAN_LABELS[id].name}
            {id === PLAN_YEARLY && saving && <span className={styles.premium__saving}>save {saving}%</span>}
          </button>
        ))}
      </div>

      {paymentChainIds.length > 1 && (
        <div className={styles.premium__chains} role="group" aria-label="Pay on">
          {paymentChainIds.map((id) => {
            const chain = resolveChain(id)
            const icon = chainIconFor(chain)

            return (
              <button
                key={id}
                type="button"
                className={clsx(styles.premium__chain, id === chainId && styles['premium__chain--active'])}
                onClick={() => setPickedChainId(id)}
                aria-pressed={id === chainId}
              >
                {icon && <img src={icon} alt="" width={14} height={14} />}
                <span>{chain?.name ?? id}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className={styles.premium__card}>
        <div className={styles.premium__price}>
          {selected ? (
            <>
              {/* The dollar figure leads because it is the price. The coin line is what it comes to
                  on the chosen network today; the checkout fixes the exact amount. */}
              <strong className={styles.premium__priceMain}>{formatUsd(selected.priceUsd)}</strong>
              <span className={styles.premium__pricePeriod}>{PLAN_LABELS[planId].short}</span>
              {estimate && (
                <span className={styles.premium__priceCoin}>
                  {estimate} on {chainInfo?.name}
                </span>
              )}
            </>
          ) : (
            <EmptyState size="sm">This plan isn’t on sale right now.</EmptyState>
          )}
        </div>

        <ul className={styles.premium__perks}>
          {PREMIUM_PERKS.map((perk) => (
            <li key={perk.id} className={styles.premium__perk}>
              <CheckIcon size={14} weight="bold" aria-hidden="true" />
              <div>
                <strong>{perk.title}</strong>
                <span>{perk.description}</span>
              </div>
            </li>
          ))}
        </ul>

        <div className={styles.premium__actions}>
          <button type="button" className={styles.premium__buy} onClick={() => openCheckout()} disabled={!selected || !chainId}>
            <SparkleIcon size={16} weight="fill" aria-hidden="true" />
            {isPremium ? 'Extend premium' : 'Get Premium'}
          </button>
          <button type="button" className={styles.premium__gift} onClick={() => openCheckout('')} disabled={!selected || !chainId}>
            <GiftIcon size={16} aria-hidden="true" />
            Gift it
          </button>
        </div>

        <p className={styles.premium__fineprint}>
          A term is added to whatever you already hold, so renewing early never costs you the days you’ve paid for. There is no
          auto-renewal to cancel. Premium simply lapses unless you buy more.
        </p>
      </div>

      <PremiumCheckoutDialog
        ref={checkoutRef}
        chainId={chainId}
        plan={selected}
        prices={prices}
        paymentChainIds={paymentChainIds}
        giftTo={giftTo}
        onChainChange={setPickedChainId}
        onSubscribed={refresh}
      />
    </div>
  )
}
