'use client'

/**
 * @file components/CoinSheet.jsx
 * @description The window in which somebody pays Hup for one thing with a network's own coin: what it is, a
 * coin to pick, and the payment. For a spot in a Featured row (SpotSheet) and a song made with AI (PaySong).
 */

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { useBalance, useChainId, useConfig } from 'wagmi'
import { formatUnits } from 'viem'
import { ContentSpinner, Spinner } from '@/components/Loading'
import DialogSheet from '@/components/ui/DialogSheet'
import { networkOption } from '@/components/ui/networkOption'
import SelectField from '@/components/ui/SelectField'
import { appChains } from '@/config/contracts'
import { describeWalletError } from '@/lib/walletErrors'
import styles from './CoinSheet.module.scss'

// Every network whose own coin pays (the server's rule is lib/onchainPayment.js)
const PAY_CHAINS = appChains.filter((chain) => !chain.testnet)
// Where a wallet parked on any other network starts
const LUKSO_CHAIN_ID = 42

const coinFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' })

const stop = (event) => event.stopPropagation()

/**
 * `ref.open()` opens it, `ref.close()` closes it.
 * @param {Object} props
 * @param {string} props.title
 * @param {string} props.label What the window is called for a screen reader.
 * @param {{ name: string, line: string, art: React.ReactNode } | null} props.thing What is being paid for.
 * @param {number} props.priceUsd
 * @param {{ prices: Object<string, number>, isShut: boolean }} props.offer From useCoinOffer().
 * @param {{ label: string, value: number, options: Object[], onChange: (event: Object) => void }} [props.pick]
 *   A select of what it could be for, where there are several.
 * @param {string | null} props.wallet The one that pays.
 * @param {string} [props.firstStep] What happens before the wallet is asked, in words.
 * @param {(chainId: number) => Promise<Object | null>} props.getQuote Null stops quietly.
 * @param {ReturnType<typeof import('@/lib/coinOrders').createCoinOrders>} props.orders
 * @param {string} props.note What to know before paying.
 * @param {(paid: Object | null) => Promise<void> | void} props.onPaid Null when the payment is out but not seen yet.
 * @param {(error: Error) => boolean} [props.onRefused] True when it has been dealt with outside this window.
 * @param {() => void} [props.onExited]
 * @param {string} [props.className] `--pay-button` and `--pay-button-text` colour its button.
 */
const CoinSheet = forwardRef(function CoinSheet({ title, label, thing, priceUsd, offer, pick, wallet, firstStep = 'Getting today’s price', getQuote, orders, note, onPaid, onRefused, onExited, className }, ref) {
  const sheetRef = useRef(null)
  const config = useConfig()
  const walletChainId = useChainId()
  const { prices, isShut } = offer
  const [pickedChainId, setPickedChainId] = useState(null)
  // What is happening right now, in words for the button; empty while nothing is
  const [step, setStep] = useState('')
  const [failure, setFailure] = useState('')

  const close = () => sheetRef.current?.close()

  useImperativeHandle(ref, () => ({
    open: () => {
      setPickedChainId(null)
      setFailure('')
      sheetRef.current?.open()
    },
    close,
  }))

  const choices = PAY_CHAINS.filter(({ id }) => prices[id])
  const chain = [pickedChainId, walletChainId, LUKSO_CHAIN_ID].map((id) => choices.find((choice) => choice.id === id)).find(Boolean) ?? choices[0]
  const coin = chain?.nativeCurrency.symbol
  const cost = chain && priceUsd / prices[chain.id]

  const { data: balance } = useBalance({ address: wallet ?? undefined, chainId: chain?.id, query: { enabled: Boolean(thing && wallet && chain) } })
  const held = balance && Number(formatUnits(balance.value, balance.decimals))

  const pay = async (event) => {
    event.preventDefault()
    if (step) return
    setFailure('')
    setStep(firstStep)
    try {
      const quote = await getQuote(chain.id)
      if (!quote) return
      setStep('Confirm in your wallet')
      const paid = await orders.pay(config, { wallet, quote, onSent: () => setStep('Waiting for the payment') })
      close()
      await onPaid(paid)
    } catch (error) {
      if (onRefused?.(error)) return close()
      // Hup's own refusals carry a status and say it in words already
      setFailure(error?.status ? error.message : describeWalletError(error, { rejection: 'You cancelled in your wallet, so nothing was paid.', fallback: 'Something went wrong. Try again.' }))
    } finally {
      setStep('')
    }
  }

  return (
    <DialogSheet
      ref={sheetRef}
      className={className}
      // Nothing may take the window away from a payment that is under way. Where the browser does not
      // know `closedby`, a second Esc still can
      closedby={step ? 'none' : undefined}
      lightDismiss={!step}
      swipeDismiss={!step}
      aria-label={label}
      onExited={onExited}
      onClick={stop}
      onClose={stop}
      onCancel={(event) => {
        event.stopPropagation()
        if (step) event.preventDefault()
      }}
    >
      <DialogSheet.Header title={title} onClose={step ? undefined : close} />
      <DialogSheet.Body>
        {thing ? (
          <form className={styles.form} onSubmit={pay}>
            {pick && <SelectField name="subject" disabled={Boolean(step)} {...pick} />}

            <div className={styles.thing}>
              {thing.art}
              <div className={styles.thing__what}>
                <strong dir="auto">{thing.name}</strong>
                <p>{thing.line}</p>
              </div>
              <div className={styles.thing__price}>
                <strong>{dollars.format(priceUsd)}</strong>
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

            <button type="submit" className={styles.form__pay} disabled={Boolean(step) || !chain}>
              {(step || (!chain && !isShut)) && <Spinner size={15} color="currentColor" />}
              {step || (chain ? `Pay ${dollars.format(priceUsd)} in ${coin}` : isShut ? 'Not on sale right now' : 'Getting today’s prices')}
            </button>
            <p className={styles.form__note}>{note}</p>
          </form>
        ) : (
          <ContentSpinner />
        )}
      </DialogSheet.Body>
    </DialogSheet>
  )
})

export default CoinSheet
