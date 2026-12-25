'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { formatEther } from 'viem'
import { Spinner } from '@/components/Loading'
import TextField from '@/components/ui/TextField'
import { ETHEREUM_CHAIN_ID, LOSS_BLOCK_BPS, LOSS_WARN_BPS, LUKSO_CHAIN_ID } from '@/config/swap'
import { useDebounced } from '@/hooks/launchpad/useDebounced'
import { useCoinBalance, useContractOn, useSwapActions, useSwapQuote } from '@/hooks/useEthLyxSwap'
import { canReceiveOn } from '@/lib/hyperlane'
import { formatAmount } from '@/lib/uniswap'
import { describeWalletError } from '@/lib/walletErrors'
import { cleanAmount, toWei } from './amount'
import styles from './SwapPanel.module.scss'

const percent = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const LABELS = { checking: 'Checking…', approving: 'Allow it in your wallet…', exchanging: 'Confirm in your wallet…', moving: 'Confirm in your wallet…' }

/**
 * LYX the member holds on Ethereum, halfway through a swap or left there: trade it for ETH, or move
 * it to LUKSO.
 * @param {Object} props
 * @param {string} props.account
 * @param {bigint} props.balance
 * @param {bigint} props.suggested What the last move brought over, filled in to begin with.
 * @param {() => void} props.onChange Called when either is done.
 */
export default function LyxOnEthereum({ account, balance, suggested, onChange }) {
  const actions = useSwapActions(account)
  const [draft, setDraft] = useState(null)
  const [chosen, setChosen] = useState(null)
  const [problem, setProblem] = useState(null)

  const text = draft ?? formatEther(suggested > 0n && suggested < balance ? suggested : balance)
  const amount = toWei(text)
  const settled = toWei(useDebounced(text))
  const isTooMuch = amount > balance
  const { contractOn } = useContractOn(account)
  const { data: gas } = useCoinBalance(ETHEREUM_CHAIN_ID, account)
  const live = useSwapQuote({ selling: 'LYX', amountIn: isTooMuch ? 0n : settled, account, moves: false, paused: actions.isBusy })
  const quote = amount === settled ? live.quote : null

  const isBlocked = (quote?.lossBps ?? 0) >= LOSS_BLOCK_BPS
  const needsGas = Boolean(quote && gas) && gas.value < quote.gasCost
  const canMove = Boolean(contractOn) && canReceiveOn(contractOn, LUKSO_CHAIN_ID)
  const isReady = !actions.isBusy && amount > 0n && !isTooMuch

  const start = async (kind, action) => {
    setChosen(kind)
    setProblem(null)
    try {
      await actions.run(action)
      setDraft(null)
      onChange(kind)
    } catch (caught) {
      setProblem(describeWalletError(caught, { fallback: 'That did not go through.' }))
      onChange(null)
    }
  }

  const price = () => {
    if (quote) return `About ${formatAmount(quote.amountOut, 18, 5)} ETH now${quote.feeBps > 0 ? `, after Hup’s ${percent.format(quote.feeBps / 100)}% fee` : ''}.`
    if (amount <= 0n || isTooMuch) return ''
    if (live.noRoute) return 'KyberSwap has no price for this amount right now.'
    return live.error ? 'No price right now. Trying again…' : 'Finding a price…'
  }
  const label = (kind, idle) => (actions.isBusy && chosen === kind ? <><Spinner size={14} /> {LABELS[actions.step]}</> : idle)

  return (
    <section className={styles.swap__finish} aria-label="Your LYX on Ethereum">
      <p className={styles.swap__finishTitle}>You have {formatAmount(balance, 18, 5)} LYX on Ethereum</p>
      <TextField
        label="LYX to use"
        name="lyx-on-ethereum"
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        value={text}
        disabled={actions.isBusy}
        error={isTooMuch ? 'That is more than you have on Ethereum.' : undefined}
        onChange={(event) => setDraft(cleanAmount(event.target.value) ?? text)}
      />
      <p className={styles.swap__moveNote}>
        {price()} {quote?.lossBps === null && 'Hup could not check how fair this price is, so compare it first. '}
        {quote?.lossBps >= LOSS_WARN_BPS && `The size of this swap costs you ${percent.format(quote.lossBps / 100)}% of its value. `}
        {needsGas && 'You need a little more ETH on Ethereum for the network fee.'}
      </p>
      <div className={styles.swap__finishActions}>
        <button type="button" className={styles.swap__submit} disabled={!isReady || !quote || isBlocked} onClick={() => start('sell', () => actions.exchange({ quote, hup: live.hup }))}>
          {label('sell', isBlocked ? 'Too much for one swap' : 'Swap to ETH')}
        </button>
        <button
          type="button"
          className={clsx(styles.swap__submit, styles['swap__submit--quiet'])}
          disabled={!isReady || !canMove}
          onClick={() => start('move', () => actions.move({ fromChainId: ETHEREUM_CHAIN_ID, amount, recipient: account }))}
        >
          {label('move', 'Move to LUKSO')}
        </button>
      </div>
      {problem && (
        <p role="alert" className={clsx(styles.swap__notice, styles['swap__notice--error'])}>
          {problem}
        </p>
      )}
    </section>
  )
}
