'use client'

import { forwardRef, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react'
import { useBalance, useChainId, useConfig } from 'wagmi'
import { formatUnits } from 'viem'
import AppIcon from '@/components/apps/AppIcon'
import { toast } from '@/components/NextToast'
import DialogSheet from '@/components/ui/DialogSheet'
import SelectField from '@/components/ui/SelectField'
import { appChains } from '@/config/contracts'
import { stocksRequest } from '@/hooks/stocks/useStocksSession'
import { useAppsRefresh, useAppsWallet, useFeatureOffer } from '@/hooks/useApps'
import { FEATURE } from '@/lib/apps'
import { createCoinOrders } from '@/lib/coinOrders'
import AppButton from './AppButton'
import { networkOption } from './networkOption'
import { problemText } from './problemText'
import styles from './FeatureAppDialog.module.scss'

// Every network whose own coin pays (the server's rule is lib/onchainPayment.js)
const PAY_CHAINS = appChains.filter((chain) => !chain.testnet)
// Where a wallet parked on any other network starts
const LUKSO_CHAIN_ID = 42

const orders = createCoinOrders({ storageKey: 'hup:app-feature-orders', confirmUrl: '/api/v1/apps/feature/confirm' })

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const coinFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 })

/** What a spot costs, "$5". */
export const FEATURE_PRICE = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(FEATURE.priceUsd)

/** The last day of a paid spot, from unix seconds. */
export const featuredDay = (seconds) => dayFormat.format(new Date(seconds * 1000))

/**
 * Feature App Dialog
 * Sells the owner of a reviewed app a spot in the Featured row: pick a coin, send it, done.
 * `ref.open(app)` opens it. It also finishes a payment that an earlier visit made and left before
 * Hup had seen it.
 * @param {() => void} [props.onFeatured] After a spot was added to any app.
 */
const FeatureAppDialog = forwardRef(function FeatureAppDialog({ onFeatured }, ref) {
  const sheetRef = useRef(null)
  const config = useConfig()
  const wallet = useAppsWallet()
  const walletChainId = useChainId()
  const refresh = useAppsRefresh()
  const { prices } = useFeatureOffer()
  const [app, setApp] = useState(null)
  const [pickedChainId, setPickedChainId] = useState(null)
  // What is happening right now, in words for the button; empty while nothing is
  const [step, setStep] = useState('')
  const [failure, setFailure] = useState('')

  useImperativeHandle(ref, () => ({
    open: (next) => {
      setApp(next)
      setPickedChainId(null)
      setFailure('')
      sheetRef.current?.open()
    },
  }))

  const choices = PAY_CHAINS.filter(({ id }) => prices[id])
  const chain = [pickedChainId, walletChainId, LUKSO_CHAIN_ID].map((id) => choices.find((choice) => choice.id === id)).find(Boolean) ?? choices[0]
  const coin = chain?.nativeCurrency.symbol
  const cost = chain && FEATURE.priceUsd / prices[chain.id]

  const { data: balance } = useBalance({ address: wallet ?? undefined, chainId: chain?.id, query: { enabled: Boolean(app && wallet && chain) } })
  const held = balance && Number(formatUnits(balance.value, balance.decimals))

  const finish = async () => {
    await refresh()
    onFeatured?.()
  }

  const finishEarlier = useEffectEvent(async () => {
    const results = await orders.resume()
    for (const { data, error } of results) toast(data ? `Your earlier payment went through. Featured until ${featuredDay(data.featuredUntil)}.` : error, data ? 'success' : 'error')
    if (results.some(({ data }) => data)) await finish()
  })
  useEffect(() => {
    finishEarlier()
  }, [])

  const close = () => sheetRef.current?.close()

  const pay = async (event) => {
    event.preventDefault()
    setFailure('')
    setStep('Getting today’s price')
    try {
      const quote = await stocksRequest('/api/v1/apps/feature', null, { method: 'POST', body: JSON.stringify({ appId: app.id, buyer: wallet, chainId: chain.id }) })
      setStep('Confirm in your wallet')
      const paid = await orders.pay(config, { wallet, quote, onSent: () => setStep('Waiting for the payment') })
      close()
      if (!paid) return toast('Payment sent. Your app moves up once Hup has seen it, at the latest when you open this page again.', 'info')
      toast(`${app.name} is featured until ${featuredDay(paid.featuredUntil)}`, 'success')
      await finish()
    } catch (error) {
      setFailure(problemText(error, 'You cancelled in your wallet, so nothing was paid.'))
    } finally {
      setStep('')
    }
  }

  return (
    <DialogSheet
      ref={sheetRef}
      lightDismiss={!step}
      swipeDismiss={!step}
      aria-label={`Feature ${app?.name ?? 'your app'}`}
      // Esc must not take the dialog away from a payment that is under way
      onCancel={(event) => step && event.preventDefault()}
    >
      <DialogSheet.Header title="Feature your app" onClose={step ? undefined : close} />
      <DialogSheet.Body>
        {app && (
          <form className={styles.form} onSubmit={pay}>
            <div className={styles.spot}>
              <AppIcon name={app.name} logo={app.logo} size={52} />
              <div className={styles.spot__what}>
                <strong>{app.name}</strong>
                <p>{app.featuredUntil ? `Featured until ${featuredDay(app.featuredUntil)}. This adds ${FEATURE.days} days.` : `At the top of Apps for ${FEATURE.days} days`}</p>
              </div>
              <div className={styles.spot__price}>
                <strong>{FEATURE_PRICE}</strong>
                {cost && (
                  <span>
                    ≈ {coinFormat.format(cost)} {coin}
                  </span>
                )}
              </div>
            </div>

            <SelectField
              label="Pay with"
              name="payWith"
              value={chain?.id ?? ''}
              options={choices.map((choice) => ({ ...networkOption(choice), label: choice.nativeCurrency.symbol, note: choice.name }))}
              error={held < cost ? `You have ${coinFormat.format(held)} ${coin} there, which isn’t enough.` : undefined}
              disabled={Boolean(step)}
              onChange={(event) => setPickedChainId(Number(event.target.value))}
            />

            {failure && (
              <p className={styles.form__failure} role="alert">
                {failure}
              </p>
            )}

            <AppButton type="submit" tone="primary" className={styles.form__pay} isBusy={Boolean(step)} disabled={Boolean(step) || !chain}>
              {step || `Pay ${FEATURE_PRICE} in ${coin ?? 'coins'}`}
            </AppButton>
            <p className={styles.form__note}>One payment. Nothing renews by itself.</p>
          </form>
        )}
      </DialogSheet.Body>
    </DialogSheet>
  )
})

export default FeatureAppDialog
