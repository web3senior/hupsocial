'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import clsx from 'clsx'
import {
  BroadcastIcon,
  ChartLineUpIcon,
  GiftIcon,
  PaletteIcon,
  SealCheckIcon,
  TranslateIcon,
  VideoCameraIcon,
  WalletIcon,
} from '@phosphor-icons/react'
import { useConnection } from 'wagmi'
import { lukso } from 'wagmi/chains'
import { useActiveChain } from '@/hooks/useActiveChain'
import { usePremium, sellingPlans } from '@/hooks/usePremium'
import { formatUsd, PLAN_LABELS, PLAN_YEARLY, PREMIUM_PERKS, yearlySavingPercentUsd } from '@/lib/premium'
import { openConnect } from '@/lib/connectDialog'
import { useProfile } from '@/hooks/useProfile'
import { useClientMounted } from '@/hooks/useClientMount'
import { Spinner } from '@/components/Loading'
import PremiumPreview from '@/components/ui/PremiumPreview'
import { toast } from '@/components/NextToast'
import PremiumCheckoutDialog, { resumePremiumOrders } from './PremiumCheckoutDialog'
import PremiumStatus from './PremiumStatus'
import styles from './PremiumPlans.module.scss'

const PERK_ICONS = {
  badge: SealCheckIcon,
  accent: PaletteIcon,
  uploads: VideoCameraIcon,
  live: BroadcastIcon,
  insights: ChartLineUpIcon,
  translation: TranslateIcon,
}

export default function PremiumPlans() {
  const mounted = useClientMounted()
  const { chainId: activeChainId } = useActiveChain()
  const { address } = useConnection()
  const { profile } = useProfile(address)
  const { isPremium, expiresAt, complimentary, plans, prices, paymentChainIds, purchases, live, isLoading, unavailable, refresh } = usePremium()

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
  const chainId = [pickedChainId, Number(activeChainId)].find((id) => paymentChainIds.includes(id)) ?? fallbackChainId
  const { monthly, yearly } = sellingPlans(plans)
  const available = [monthly, yearly].filter(Boolean)
  const selected = available.find((plan) => plan.planId === planId) ?? available[0]
  const saving = yearlySavingPercentUsd(monthly?.priceUsd, yearly?.priceUsd)
  const loading = !mounted || isLoading
  const canBuy = live && selected && chainId
  const giftOnly = isPremium && complimentary

  const openCheckout = (recipient = null) => {
    if (!address) {
      openConnect()
      return
    }
    setGiftTo(recipient)
    checkoutRef.current?.open()
  }

  return (
    <div className={styles.premium}>
      <header className={styles.premium__hero}>
        <Image className={styles.premium__banner} src="/premium.webp" alt="" width={1344} height={756} unoptimized fetchPriority="high" />
        <div className={styles.premium__intro}>
          <h2 className={styles.premium__title}>Hup Premium</h2>
          <p className={styles.premium__lede}>
            Make your profile your own, share bigger videos and go live with your followers.
          </p>
        </div>
      </header>

      {!loading && isPremium && (
        <PremiumStatus expiresAt={expiresAt} complimentary={complimentary} purchases={purchases} />
      )}

      <div className={styles.premium__layout}>
        <section className={styles.premium__card} aria-busy={loading}>
          {loading ? (
            <Spinner size={26} label="Loading plans" />
          ) : unavailable ? (
            <>
              <h2 className={styles.premium__heading}>Couldn’t load plans</h2>
              <button type="button" className={styles.premium__buy} onClick={() => refresh()}>Try again</button>
            </>
          ) : !canBuy ? (
            <>
              <h2 className={styles.premium__heading}>Plans unavailable</h2>
              <p className={styles.premium__note}>Premium purchases are currently paused. Existing memberships stay active.</p>
            </>
          ) : (
            <>
              <h2 className={styles.premium__heading}>{giftOnly ? 'Gift Premium' : isPremium ? 'Extend your membership' : 'Choose your plan'}</h2>
              <div className={styles.premium__options}>
                {available.map((plan) => {
                  const annual = plan.planId === PLAN_YEARLY
                  const checked = selected.planId === plan.planId

                  return (
                    <label key={plan.planId} className={clsx(styles.premium__option, checked && styles['premium__option--selected'])}>
                      <input type="radio" name="premium-plan" checked={checked} onChange={() => setPlanId(plan.planId)} />
                      <span className={styles.premium__term}>
                        {PLAN_LABELS[plan.planId].name}
                        {annual && saving && <span className={styles.premium__saving}>Save {saving}%</span>}
                      </span>
                      <span className={styles.premium__amount}>
                        <strong>{formatUsd(plan.priceUsd)}</strong>
                        {annual && <span>{formatUsd(plan.priceUsd / 12)}/mo</span>}
                      </span>
                    </label>
                  )
                })}
              </div>

              <div className={styles.premium__actions}>
                <button type="button" className={styles.premium__buy} onClick={() => openCheckout(giftOnly ? '' : null)}>
                  {!address ? (
                    <><WalletIcon size={18} aria-hidden="true" /> Connect wallet to continue</>
                  ) : (
                    <>{giftOnly ? 'Gift Premium' : isPremium ? 'Extend Premium' : 'Get Premium'} · {formatUsd(selected.priceUsd)}</>
                  )}
                </button>
                <p className={styles.premium__note}>One-time purchase. No automatic renewal.</p>
                {address && !giftOnly && (
                  <button type="button" className={styles.premium__gift} onClick={() => openCheckout('')}>
                    <GiftIcon size={18} aria-hidden="true" />
                    Gift Premium
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        <section className={styles.premium__benefits}>
          <h2 className={styles.premium__heading}>What’s included</h2>
          {!loading && !isPremium && <PremiumPreview profile={profile} />}
          <ul className={styles.premium__perks} role="list">
            {PREMIUM_PERKS.map((perk) => {
              const Icon = PERK_ICONS[perk.id]
              return (
                <li key={perk.id} className={styles.premium__perk}>
                  <Icon size={23} weight="duotone" aria-hidden="true" />
                  <div>
                    <h3>{perk.title}</h3>
                    <p>{perk.description}</p>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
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
