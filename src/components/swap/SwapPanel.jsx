'use client'

import { useId, useRef, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import { formatEther, isAddress } from 'viem'
import { useConnection } from 'wagmi'
import { ArrowsDownUpIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import TextField from '@/components/ui/TextField'
import TokenIcon from '@/components/ui/TokenIcon'
import { ETHEREUM_CHAIN_ID, LOSS_BLOCK_BPS, LOSS_WARN_BPS, LYX_ROUTE, otherCoin, swapCoin } from '@/config/swap'
import { useDebounced } from '@/hooks/launchpad/useDebounced'
import { useCoinBalance, useContractOn, useLyxOnEthereum, useSwapActions, useSwapQuote } from '@/hooks/useEthLyxSwap'
import { sameAddress } from '@/lib/address'
import { getChainIconUrl } from '@/lib/chains'
import { openConnect } from '@/lib/connectDialog'
import { canReceiveOn } from '@/lib/hyperlane'
import { movesServerSnapshot, movesSnapshot, parseMoves, subscribeMoves } from '@/lib/swapMoves'
import { formatAmount } from '@/lib/uniswap'
import { describeWalletError } from '@/lib/walletErrors'
import { cleanAmount, toWei } from './amount'
import LyxOnEthereum from './LyxOnEthereum'
import MoveRow from './MoveRow'
import styles from './SwapPanel.module.scss'

// Left behind by Max on LUKSO, so the wallet can still pay for its next transaction
const LYX_RESERVE = 10n ** 16n
// Less than this on Ethereum is not worth its network fee, or a card about it
const WORTH_FINISHING = 10n ** 18n
// Network fees past this share of a swap are pointed out
const COSTLY_SHARE = 0.05

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`

// False on the server and while its HTML is being taken over, when the wallet is not known yet
const noChanges = () => () => {}
const useIsHydrated = () => useSyncExternalStore(noChanges, () => true, () => false)

const Coin = ({ coin }) => (
  <span className={styles.swap__token}>
    <TokenIcon token={{ logo: getChainIconUrl(coin.chainId), symbol: coin.symbol }} chainId={coin.chainId} size="sm" />
    <span className={styles.swap__coin}>
      <span>{coin.symbol}</span>
      <span className={styles.swap__network}>on {coin.network}</span>
    </span>
  </span>
)

/**
 * Swap ETH on Ethereum for LYX on LUKSO, or the other way round. Hup never holds either: KyberSwap
 * trades them and Hyperlane moves the LYX. Used by /swap and, with `compact`, inside a Hupi reply.
 *
 * @param {Object} props
 * @param {'ETH'|'LYX'} props.from
 * @param {string} [props.amount] Filled in, never submitted.
 * @param {boolean} [props.compact]
 */
export default function SwapPanel({ from: initialFrom, amount: initialAmount = '', compact = false }) {
  const id = useId()
  const amountRef = useRef(null)
  const recipientRef = useRef(null)
  const [symbol, setSymbol] = useState(initialFrom)
  const [amount, setAmount] = useState(initialAmount ?? '')
  const [recipientDraft, setRecipientDraft] = useState(null)
  const [result, setResult] = useState(null) // {tone: 'done' | 'error', text}

  const from = swapCoin(symbol)
  const to = otherCoin(from)
  const buying = from.symbol === 'ETH'

  const connection = useConnection()
  const isHydrated = useIsHydrated()
  const account = isHydrated && connection.isConnected ? connection.address : null
  const actions = useSwapActions(account)
  const moves = parseMoves(useSyncExternalStore(subscribeMoves, movesSnapshot, movesServerSnapshot))

  const settledAmount = useDebounced(amount)
  const amountIn = toWei(amount)
  const isSettling = amount !== settledAmount
  const live = useSwapQuote({ selling: from.symbol, amountIn: toWei(settledAmount), account, paused: actions.isBusy })
  const quote = amountIn > 0n && !isSettling ? live.quote : null
  const isWaiting = amountIn > 0n && (isSettling || live.isLoading)

  // --- who pays, and who receives ---

  const { data: balanceData, refetch: refetchBalance } = useCoinBalance(from.chainId, account)
  const balance = account ? balanceData?.value : undefined
  const stranded = useLyxOnEthereum(account)
  const payer = useContractOn(account)
  // A Universal Profile lives on LUKSO only: it cannot pay on Ethereum, or be paid there
  const cannotPay = Boolean(payer.contractOn) && !canReceiveOn(payer.contractOn, from.chainId)
  const needsRecipient = Boolean(payer.contractOn) && !canReceiveOn(payer.contractOn, to.chainId)
  const showRecipient = needsRecipient || recipientDraft !== null
  const recipientText = (recipientDraft ?? '').trim()
  const isTyped = showRecipient && (recipientText !== '' || needsRecipient)
  const isRecipientAddress = isAddress(recipientText, { strict: false }) && !/^0x0{40}$/i.test(recipientText) && !sameAddress(recipientText, LYX_ROUTE)
  const recipient = isTyped ? (isRecipientAddress ? recipientText.toLowerCase() : null) : account
  const receiver = useContractOn(recipient)
  const { data: recipientGas } = useCoinBalance(ETHEREUM_CHAIN_ID, buying ? null : recipient)

  const recipientProblem = () => {
    if (!recipient) return recipientText ? 'That is not an address.' : null
    if (receiver.contractOn && !canReceiveOn(receiver.contractOn, to.chainId)) {
      return `That address is a ${buying ? 'smart account on Ethereum' : 'Universal Profile, which exists only on LUKSO'}. Money sent to it on ${to.network} would be lost.`
    }
    return null
  }
  const badRecipient = recipientProblem()
  const canReceive = Boolean(recipient && receiver.contractOn) && !badRecipient

  // --- what it costs ---

  // What has to stay in the wallet for the networks, in the coin being paid with
  const networkCost = quote ? quote.moveFee + (buying ? quote.gasCost : LYX_RESERVE) : 0n
  const insufficient = balance !== undefined && amountIn > balance
  const shortOnFees = !insufficient && balance !== undefined && Boolean(quote) && amountIn + networkCost > balance
  const isBlocked = (quote?.lossBps ?? 0) >= LOSS_BLOCK_BPS
  // KyberSwap values both sides, which prices the coin the networks charge in
  const perWei = (value, wei) => (value > 0 && wei > 0n ? value / Number(wei) : 0)
  const ethUsd = quote ? (buying ? perWei(quote.usdIn, quote.amountIn) : perWei(quote.usdOut, quote.amountOut)) : 0
  const lyxUsd = quote ? (buying ? perWei(quote.usdOut, quote.amountOut) : perWei(quote.usdIn, quote.amountIn)) : 0
  const networkUsd = quote ? Number(quote.gasCost) * ethUsd + Number(quote.moveFee) * (buying ? ethUsd : lyxUsd) : 0
  const isCostly = networkUsd > 0 && quote.usdIn > 0 && networkUsd / quote.usdIn > COSTLY_SHARE
  const lacksEthLater = !buying && Boolean(quote && recipientGas) && recipientGas.value < quote.gasCost

  const change = (next) => {
    setResult(null)
    setAmount(next)
  }

  const flip = () => {
    setSymbol(to.symbol)
    setRecipientDraft(null)
    change(quote ? formatEther(quote.amountOut) : amount)
  }

  const spendMax = () => {
    // The live quote knows the network fees; before one, a cautious guess
    const reserve = buying ? (live.quote ? live.quote.moveFee + live.quote.gasCost : 10n ** 15n) : LYX_RESERVE + (live.quote?.moveFee ?? 10n ** 18n)
    change(balance > reserve ? formatEther(balance - reserve) : '')
  }

  const refresh = () => {
    refetchBalance()
    stranded.refetch()
  }

  const swap = async () => {
    // True once the first part is done and the member holds LYX on Ethereum
    let isHalfway = false
    try {
      await actions.run(async () => {
        if (!buying) return actions.move({ fromChainId: from.chainId, amount: amountIn, recipient })
        const received = await actions.exchange({ quote, hup: live.hup })
        isHalfway = true
        return actions.move({ fromChainId: ETHEREUM_CHAIN_ID, amount: received, recipient })
      })
      setAmount('')
      setResult({ tone: 'done', text: buying ? 'Swapped. Your LYX is on its way to LUKSO.' : 'Your LYX is on its way to Ethereum. Once it arrives, swap it to ETH here.' })
    } catch (error) {
      const reason = describeWalletError(error, { fallback: 'The swap did not go through.' })
      if (isHalfway) setAmount('')
      setResult({ tone: 'error', text: isHalfway ? `Your ETH was swapped, but the LYX has not left Ethereum yet. Finish it below. (${reason})` : reason })
    } finally {
      refresh()
    }
  }

  const submit = (event) => {
    event.preventDefault()
    if (!account) return openConnect()
    if (amountIn <= 0n || insufficient || shortOnFees) return amountRef.current?.focus()
    if (badRecipient || !recipient) return recipientRef.current?.focus()
    if (!quote || !canReceive || isBlocked || cannotPay || actions.isBusy) return undefined
    setResult(null)
    return swap()
  }

  const label = () => {
    if (actions.step === 'checking') return 'Checking…'
    if (actions.step === 'exchanging') return 'Step 1 of 2: confirm the swap in your wallet…'
    if (actions.step === 'moving') return buying ? 'Step 2 of 2: confirm the move to LUKSO…' : 'Confirm the move in your wallet…'
    if (!account) return 'Connect wallet'
    if (cannotPay) return `Can’t pay on ${from.network}`
    if (amountIn <= 0n) return 'Enter an amount'
    if (insufficient) return `Not enough ${from.symbol}`
    if (shortOnFees) return `Leave some ${from.symbol} for network fees`
    if (badRecipient || !recipient) return `Enter a wallet on ${to.network}`
    if (live.noRoute && !isWaiting) return 'No price for this amount'
    if (isBlocked) return 'Too much for one swap'
    if (!quote || !canReceive) return 'Finding the best price…'
    return buying ? `Swap ${formatAmount(amountIn, 18, 6)} ETH to LYX` : `Move ${formatAmount(amountIn, 18, 6)} LYX to Ethereum`
  }

  const needsFixing = amountIn <= 0n || insufficient || shortOnFees || Boolean(badRecipient) || !recipient
  const canPress = !account || (!cannotPay && (needsFixing || (Boolean(quote) && canReceive && !isBlocked)))
  const readProblem = payer.error || receiver.error ? 'Hup could not check the wallet address. Trying again…' : amountIn > 0n && !isWaiting && !quote && live.error ? describeWalletError(live.error) : null
  const lastArrival = moves.findLast((move) => move.toChainId === ETHEREUM_CHAIN_ID && sameAddress(move.recipient, account))

  return (
    <div className={clsx(styles.swap, compact && styles['swap--compact'])}>
      <form className={styles.swap__form} onSubmit={submit} aria-label="Swap ETH and LYX" noValidate>
        <div className={styles.swap__legs}>
          <div className={styles.swap__leg}>
            <label className={styles.swap__label} htmlFor={`${id}-amount`}>
              You pay
            </label>
            <div className={styles.swap__row}>
              <input
                ref={amountRef}
                id={`${id}-amount`}
                name="amount"
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                placeholder="0"
                className={styles.swap__amount}
                value={amount}
                disabled={actions.isBusy}
                aria-invalid={insufficient || shortOnFees || undefined}
                aria-describedby={`${id}-balance`}
                onChange={(event) => change(cleanAmount(event.target.value) ?? amount)}
              />
              <Coin coin={from} />
            </div>
            <div className={styles.swap__foot}>
              <span>{quote?.usdIn > 0 && `≈ ${usd.format(quote.usdIn)}`}</span>
              <span id={`${id}-balance`} className={clsx(styles.swap__balance, (insufficient || shortOnFees) && styles['swap__balance--short'])}>
                {balance !== undefined && (
                  <>
                    {insufficient ? 'You only have' : 'Balance'} {formatAmount(balance, 18, 6)}
                    {balance > 0n && (
                      <button type="button" className={styles.swap__max} onClick={spendMax} disabled={actions.isBusy}>
                        Max
                      </button>
                    )}
                  </>
                )}
              </span>
            </div>
          </div>

          <button type="button" className={styles.swap__flip} onClick={flip} disabled={actions.isBusy} aria-label={`Swap ${to.symbol} to ${from.symbol} instead`}>
            <ArrowsDownUpIcon size={16} weight="bold" aria-hidden="true" />
          </button>

          <div className={styles.swap__leg}>
            <span className={styles.swap__label}>You receive, about</span>
            <div className={styles.swap__row}>
              <output className={clsx(styles.swap__amount, !quote && styles['swap__amount--empty'])} htmlFor={`${id}-amount`}>
                {quote ? formatAmount(quote.amountOut, 18, 6) : isWaiting ? <span className={clsx('shimmer', styles.swap__loading)} /> : '0'}
              </output>
              <Coin coin={to} />
            </div>
            <div className={styles.swap__foot}>
              <span>{quote?.usdOut > 0 && `≈ ${usd.format(quote.usdOut)}`}</span>
              {account && !showRecipient && !cannotPay && (
                <span className={styles.swap__balance}>
                  To {short(account)}
                  <button type="button" className={styles.swap__max} onClick={() => setRecipientDraft('')} disabled={actions.isBusy}>
                    Change
                  </button>
                </span>
              )}
            </div>
          </div>
        </div>

        {account && showRecipient && !cannotPay && (
          <TextField
            ref={recipientRef}
            label={`Send to this wallet on ${to.network}`}
            name="recipient"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="0x…"
            value={recipientDraft ?? ''}
            disabled={actions.isBusy}
            error={badRecipient ?? undefined}
            hint={
              buying
                ? 'A regular wallet or a Universal Profile. Leave it empty to use your own wallet.'
                : `${needsRecipient ? 'Your Universal Profile exists only on LUKSO. ' : ''}Use a regular wallet you control: it makes the last step, and needs a little ETH.`
            }
            onChange={(event) => setRecipientDraft(event.target.value)}
          />
        )}

        {cannotPay && (
          <p className={clsx(styles.swap__notice, styles['swap__notice--warn'])}>
            {buying
              ? 'Your Universal Profile exists only on LUKSO, so it can’t pay with ETH on Ethereum. Connect a regular wallet, and enter your profile’s address as the receiver.'
              : 'This smart account exists only on Ethereum, so it can’t pay with LYX on LUKSO. Connect a wallet that holds LYX there.'}
          </p>
        )}

        {quote && (
          <dl className={styles.swap__summary}>
            <div>
              <dt>Rate</dt>
              <dd>
                1 {from.symbol} ≈ {formatAmount((quote.amountOut * 10n ** 18n) / quote.amountIn, 18, 5)} {to.symbol}
              </dd>
            </div>
            {buying && (
              <div>
                <dt>You get at least</dt>
                <dd>{formatAmount(quote.minOut, 18, 6)} LYX</dd>
              </div>
            )}
            {quote.feeBps > 0 && (
              <div>
                <dt>Hup fee ({percent.format(quote.feeBps / 100)}%)</dt>
                <dd>{formatAmount(quote.fee, 18, 4)} ETH</dd>
              </div>
            )}
            <div className={clsx(isCostly && styles['swap__summary--warn'])}>
              <dt>Network fees, at most</dt>
              <dd>{networkUsd > 0 ? (networkUsd < 0.01 ? 'Under $0.01' : usd.format(networkUsd)) : `${formatAmount(quote.gasCost, 18, 3)} ETH`}</dd>
            </div>
            <div>
              <dt>Time</dt>
              <dd>{buying ? 'A few minutes' : 'A few minutes, then one more step'}</dd>
            </div>
          </dl>
        )}

        {quote?.lossBps >= LOSS_WARN_BPS && (
          <p className={clsx(styles.swap__notice, styles['swap__notice--warn'])}>
            {isBlocked
              ? `Too little LYX is traded on Ethereum to swap that much. You would lose ${percent.format(quote.lossBps / 100)}% of the value, so try a smaller amount.`
              : `The size of this swap costs you ${percent.format(quote.lossBps / 100)}% of its value.`}
          </p>
        )}
        {quote?.lossBps === null && <p className={clsx(styles.swap__notice, styles['swap__notice--warn'])}>Hup could not check how fair this price is. Compare it before you swap.</p>}
        {quote && !buying && (
          <p className={clsx(styles.swap__notice, lacksEthLater && styles['swap__notice--warn'])}>
            {lacksEthLater
              ? 'The last step needs a little ETH on Ethereum for its network fee, and the receiving wallet does not have enough yet.'
              : 'Your LYX moves to Ethereum first. When it arrives, come back here to swap it. The ETH you get depends on the price then.'}
          </p>
        )}

        <div role="status">
          {(result || readProblem) && <p className={clsx(styles.swap__notice, styles[`swap__notice--${result?.tone ?? 'error'}`])}>{result?.text ?? readProblem}</p>}
        </div>

        <button type="submit" className={styles.swap__submit} disabled={actions.isBusy || !canPress}>
          {actions.isBusy && <Spinner size={16} />}
          {label()}
        </button>
      </form>

      {moves.length > 0 && isHydrated && (
        <ul className={styles.swap__moves} aria-label="LYX on its way">
          {moves.map((move) => (
            <MoveRow key={move.messageId} move={move} account={account} onArrived={refresh} />
          ))}
        </ul>
      )}

      {account && !actions.isBusy && stranded.balance >= WORTH_FINISHING && (
        <LyxOnEthereum
          key={account}
          account={account}
          balance={stranded.balance}
          suggested={BigInt(lastArrival?.amount ?? 0)}
          onChange={(done) => {
            if (done) setResult({ tone: 'done', text: done === 'sell' ? 'Swap complete. The ETH is in your wallet on Ethereum.' : 'Your LYX is on its way to LUKSO.' })
            refresh()
          }}
        />
      )}
    </div>
  )
}
