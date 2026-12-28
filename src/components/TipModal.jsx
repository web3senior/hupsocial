'use client'

import { useState, useEffect, useRef, useId } from 'react'
import { useConnection, useReadContract, useSwitchChain, useWriteContract } from 'wagmi'
import { waitForTransactionReceipt } from 'wagmi/actions'
import { encodeAbiParameters, erc20Abi, hexToString, isAddress, parseUnits, zeroAddress } from 'viem'
import clsx from 'clsx'
import { ArrowsDownUpIcon, CaretDownIcon, HandCoinsIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import { CONTRACTS, config } from '@/config/wagmi'
import { appChains, fromEvmNativeUnits, toEvmNativeUnits } from '@/config/contracts'
import { TIP_TOKENS } from '@/lib/tokens'
import { searchTokens } from '@/lib/tokenSearch'
import { trackTip } from '@/lib/tipTracking'
import { shortTxError } from '@/lib/utils'
import { useTokenPrice } from '@/hooks/useNativePrice'
import tipperAbi from '@/abis/HupTipper.json'
import { toast } from '@/components/NextToast'
import NativeDialog from './ui/NativeDialog'
import Avatar from './ui/Avatar'
import WalletKind from './WalletKind'
import { useProfile, profileFallbackFromRow } from '@/hooks/useProfile'
import { useWalletKind } from '@/hooks/useWalletKind'
import { shortAddress } from '@/lib/address'
import { Rise } from 'cube-motion/react'
import styles from './TipModal.module.scss'

// Dollar presets when the token has a market price, plain token amounts when it doesn't
const TIP_PRESETS = [1, 5, 10]

// The slider runs on a log scale: a tip between $0.50 and $5 gets as much travel as one between
// $10 and $100, so small amounts stay pickable instead of all crowding the left edge
const SLIDER_STEPS = 1000
const USD_SLIDER_RANGE = [0.5, 100]
// A token with no market price has no dollar anchor — its slider just spans plain units
const UNPRICED_SLIDER_RANGE = [1, 1000]
const toSliderPosition = (value, [min, max]) => {
  if (!(value > 0)) return 0
  const position = Math.round((Math.log(value / min) / Math.log(max / min)) * SLIDER_STEPS)
  return Math.min(SLIDER_STEPS, Math.max(0, position))
}
// Two significant digits keep the dragged value readable — "$14", "$0.75", "0.0026 ETH"
const fromSliderPosition = (position, [min, max]) => Number((min * (max / min) ** (position / SLIDER_STEPS)).toPrecision(2))

const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
// The amount the way the button and the toast both say it — "5 LYX", "0.25 G$". A dollar tip in
// a pricey coin lands far below 1, where fixed fraction digits would round it to 0, so small
// amounts keep significant digits instead — "0.0002631 ETH"
const amountNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })
const smallAmountNumber = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 })
const presetEstimate = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 })
const formatAmount = (value) => (Math.abs(value) >= 1 ? amountNumber : smallAmountNumber).format(value)
const usdNumber = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 })
const formatUsd = (value) => value > 0 && value < 0.01 ? '<$0.01' : usdNumber.format(value)
// Dollars → a plain decimal string parseUnits accepts: standard notation never emits "1e-7",
// and extra digits past the token's decimals are rounded by parseUnits itself
const decimalString = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 8 })

// An approval only unlocks the send button, so the modal stays open while it mines — but not
// past this, or a transaction nobody will ever see mined keeps the button locked forever
const APPROVAL_TIMEOUT_MS = 120_000

// Popularity line for a search result — the signal that separates the real token from
// same-name copycats (LUKSO returns holder counts, GeckoTerminal pool liquidity)
const formatTokenPopularity = (result) => {
  if (result.holderCount !== null && result.holderCount !== undefined) {
    return `${compactNumber.format(result.holderCount)} ${result.holderCount === 1 ? 'holder' : 'holders'}`
  }
  if (result.liquidityUsd) return `$${compactNumber.format(result.liquidityUsd)} liquidity`
  return null
}

const LUKSO_CHAIN_IDS = [42]

// LSP7 has no symbol() — LSP4 metadata lives in ERC725Y storage, read via getData
// with the keccak256('LSP4TokenSymbol') data key
const LSP4_TOKEN_SYMBOL_KEY = '0x2f0a68ab07768e01943a599e73362a0e17a63a72e94dd2e384d2c1d4db932756'
const erc725yAbi = [
  {
    type: 'function',
    name: 'getData',
    stateMutability: 'view',
    inputs: [{ name: 'dataKey', type: 'bytes32' }],
    outputs: [{ name: '', type: 'bytes' }],
  },
]

// LSP7 Digital Asset (LUKSO) — operator-based equivalents of allowance/approve
const lsp7Abi = [
  {
    type: 'function',
    name: 'authorizedAmountFor',
    stateMutability: 'view',
    inputs: [
      { name: 'operator', type: 'address' },
      { name: 'tokenOwner', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'authorizeOperator',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'operator', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'operatorNotificationData', type: 'bytes' },
    ],
    outputs: [],
  },
]

// ERC677 (e.g. GoodDollar) — transferAndCall moves the tokens and invokes the tipper's
// onTokenTransfer in the same transaction, so no approve step is needed at all
const erc677Abi = [
  {
    type: 'function',
    name: 'transferAndCall',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'data', type: 'bytes' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
]

// The payload HupTipper.onTokenTransfer decodes to learn which post to credit
const encodeErc677TipData = (postId, memo = '0x') =>
  encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [postId, memo])

/**
 * Tip Modal
 * Sends a tip for a post through HupTipper in the native coin, a curated popular token
 * (TIP_TOKENS, listed by name so no address pasting), or a custom ERC20/LSP7 address.
 * The recipient is resolved onchain from the post's creator.
 * @param {Object} props
 * @param {Object} props.item Core content model with network metadata.
 * @param {Function} props.setShowTipModal Clears the open-modal state on close.
 */
const TipModal = ({ item, setShowTipModal }) => {
  // What the user typed, in dollars or in token units depending on `unit`
  const [amountInput, setAmountInput] = useState('1')
  const [unit, setUnit] = useState('usd')
  const [paymentChoice, setPaymentChoice] = useState('native')
  const [customToken, setCustomToken] = useState('')
  const [tokenSearchResults, setTokenSearchResults] = useState([])
  // Flipped on synchronously at the top of every send handler so the button locks on the
  // click itself — wagmi only reports isPending once the write actually starts. Held until
  // the handler settles: for a tip that is the hash (the modal closes on it), for an approval
  // it is the receipt (the modal stays open).
  const [isSubmitting, setIsSubmitting] = useState(false)
  const { address, chain: walletChain } = useConnection()
  const switchChain = useSwitchChain({ config })
  const dialogRef = useRef(null)
  const creator = item.wallet_address
  const { profile } = useProfile(creator, profileFallbackFromRow(item))
  const displayName = profile?.name || item.display_name || shortAddress(creator)
  const creatorKind = useWalletKind(creator)?.kind
  const titleId = useId()
  const amountId = useId()
  const tokenId = useId()

  // Tips settle on the post's own chain, not whichever chain is currently active
  const chainId = Number(item.network_id)
  const chainInfo = appChains.find((c) => c.id === chainId)
  const tipperAddress = CONTRACTS[`chain${chainId}`]?.tipper || null
  const nativeCurrency = chainInfo?.nativeCurrency
  const tipTokens = TIP_TOKENS[chainId] ?? []
  const isLukso = LUKSO_CHAIN_IDS.includes(chainId)
  const isWrongChain = Boolean(walletChain && walletChain.id !== chainId)

  const isTokenTip = paymentChoice !== 'native'
  const isCustomToken = paymentChoice === 'custom-erc20' || paymentChoice === 'custom-lsp7'
  // Curated entries are selected by address ("token:0x..."), so the option value alone
  // pins the exact contract the user saw in the list
  const listedToken = paymentChoice.startsWith('token:')
    ? tipTokens.find((t) => t.address === paymentChoice.slice('token:'.length))
    : null
  // Trimmed once so a pasted-with-whitespace address and a typed search query are both
  // read consistently below (isAddress has no whitespace tolerance)
  const trimmedCustomToken = customToken.trim()
  // Invalid/incomplete custom addresses resolve to null — every downstream read stays
  // disabled and the send button locked until a real address is pasted or picked from search
  const tokenAddress = listedToken ? listedToken.address : isCustomToken && isAddress(trimmedCustomToken) ? trimmedCustomToken : null
  const isLsp7 = paymentChoice === 'custom-lsp7' || Boolean(listedToken?.lsp7)
  // Only curated entries can be ERC677: the tipper rejects onTokenTransfer from any token it
  // hasn't whitelisted, so a pasted address always takes the approve path
  const isErc677 = Boolean(listedToken?.erc677)
  const isSelf = address?.toLowerCase() === creator?.toLowerCase()

  // Debounced name search for the custom-token field — a pasted address never triggers a
  // search (isAddress short-circuits it), so picking from TIP_TOKENS or pasting stays
  // exactly as fast as before. Only the "search by name" path waits on the network.
  useEffect(() => {
    if (!isCustomToken || isAddress(trimmedCustomToken) || trimmedCustomToken.length < 2) {
      return
    }

    let cancelled = false
    const timeout = setTimeout(() => {
      searchTokens(chainId, trimmedCustomToken).then((results) => {
        if (!cancelled) setTokenSearchResults(results)
      })
    }, 350)

    return () => {
      cancelled = true
      clearTimeout(timeout)
    }
  }, [isCustomToken, trimmedCustomToken, chainId])

  const handleSelectSearchResult = (result) => {
    setPaymentChoice(result.isLsp7 ? 'custom-lsp7' : 'custom-erc20')
    setCustomToken(result.address)
    setTokenSearchResults([])
  }

  // decimals() shares the same selector on ERC20 and LSP7 — one read covers both
  const { data: tokenDecimals } = useReadContract({
    abi: erc20Abi,
    address: tokenAddress,
    functionName: 'decimals',
    chainId,
    query: { enabled: Boolean(isTokenTip && tokenAddress) },
  })

  // Custom ERC20s expose symbol(); custom LSP7s don't — their symbol comes from LSP4
  // metadata in ERC725Y storage instead, so each custom mode reads its own source
  const { data: customSymbol } = useReadContract({
    abi: erc20Abi,
    address: tokenAddress,
    functionName: 'symbol',
    chainId,
    query: { enabled: Boolean(paymentChoice === 'custom-erc20' && tokenAddress) },
  })

  const { data: lsp4SymbolBytes } = useReadContract({
    abi: erc725yAbi,
    address: tokenAddress,
    functionName: 'getData',
    args: [LSP4_TOKEN_SYMBOL_KEY],
    chainId,
    query: { enabled: Boolean(paymentChoice === 'custom-lsp7' && tokenAddress) },
  })
  let lsp4Symbol = null
  if (lsp4SymbolBytes && lsp4SymbolBytes !== '0x') {
    try {
      lsp4Symbol = hexToString(lsp4SymbolBytes).trim() || null
    } catch {
      lsp4Symbol = null
    }
  }

  const symbol = !isTokenTip
    ? nativeCurrency?.symbol || ''
    : listedToken
    ? listedToken.symbol
    : paymentChoice === 'custom-lsp7'
    ? lsp4Symbol || 'tokens'
    : customSymbol || 'tokens'
  const decimals = isTokenTip ? tokenDecimals : nativeCurrency?.decimals ?? 18

  // Native and curated tokens are priced straight away; a custom one once its address is valid
  const { price, isLoading: isPriceLoading } = useTokenPrice(isTokenTip && !tokenAddress ? null : chainId, isTokenTip ? tokenAddress : null)
  const hasPrice = Boolean(price && price > 0)
  // Dollar mode holds while the price loads — the amount just stays unresolved (send locked) —
  // rather than briefly reading a "$1" as 1 whole coin
  const isUsd = unit === 'usd' && (hasPrice || isPriceLoading)

  // A token with no market price can only be tipped in its own units. A dollar figure typed
  // before that was known means nothing in those units, so it reads as empty rather than being
  // reinterpreted — "$1" never becomes 1 whole token
  const shownInput = unit === 'usd' && !isUsd ? '' : amountInput
  const shownUnit = isUsd ? 'usd' : 'token'
  const handleChangeAmount = (value) => {
    setUnit(shownUnit)
    setAmountInput(value)
  }

  const inputNumber = Number(shownInput)
  const isValidInput = shownInput.trim() !== '' && Number.isFinite(inputNumber) && inputNumber > 0
  // The token amount is the source of truth for the transaction; dollars only derive it
  const amount = !isValidInput ? '' : isUsd ? (hasPrice ? decimalString.format(inputNumber / price) : '') : shownInput.trim()
  const parsedAmount = Number(amount)
  const isValidAmount = amount !== '' && Number.isFinite(parsedAmount) && parsedAmount > 0
  const usdValue = isValidAmount && hasPrice ? parsedAmount * price : null
  let amountUnits = null
  if (isValidAmount && decimals !== undefined) {
    try {
      const units = parseUnits(amount, decimals)
      if (units > 0n) amountUnits = units
    } catch {
      amountUnits = null
    }
  }

  const { data: erc20Allowance, refetch: refetchErc20Allowance } = useReadContract({
    abi: erc20Abi,
    address: tokenAddress,
    functionName: 'allowance',
    args: [address, tipperAddress],
    chainId,
    query: { enabled: Boolean(isTokenTip && !isLsp7 && !isErc677 && tokenAddress && address && tipperAddress) },
  })

  const { data: lsp7Allowance, refetch: refetchLsp7Allowance } = useReadContract({
    abi: lsp7Abi,
    address: tokenAddress,
    functionName: 'authorizedAmountFor',
    args: [tipperAddress, address],
    chainId,
    query: { enabled: Boolean(isLsp7 && tokenAddress && address && tipperAddress) },
  })

  const allowance = isLsp7 ? lsp7Allowance : erc20Allowance
  const refetchAllowance = isLsp7 ? refetchLsp7Allowance : refetchErc20Allowance
  // ERC677 funds and credits the tip in one transaction, so it never needs an allowance
  const needsApproval = isTokenTip && !isErc677 && allowance !== undefined && amountUnits !== null && allowance < amountUnits

  const { isPending, writeContractAsync } = useWriteContract()
  const isBusy = isPending || isSubmitting || switchChain.isPending

  // A chainId-pinned write against a wallet on another chain is rejected outright, so a send
  // that skipped the Switch banner still moves the wallet to the post's chain first
  const ensureChain = async () => {
    if (isWrongChain) await switchChain.mutateAsync({ chainId })
  }

  // Dollars when shown in dollars; in token units the same $0.50–$100 band converted at the
  // live price, so flipping the unit doesn't move the thumb
  const sliderRange = isUsd ? USD_SLIDER_RANGE : hasPrice ? USD_SLIDER_RANGE.map((usd) => usd / price) : UNPRICED_SLIDER_RANGE
  const sliderPosition = toSliderPosition(isValidInput ? inputNumber : 0, sliderRange)
  const formatSliderBound = (value) => (isUsd ? usdNumber.format(value) : `${formatAmount(value)} ${symbol}`)
  const handleSlide = (position) => handleChangeAmount(decimalString.format(fromSliderPosition(position, sliderRange)))

  const amountLabel = `${formatAmount(parsedAmount)} ${symbol}`
  const sendLabel = isUsd && usdValue !== null ? `${formatUsd(usdValue)} (${amountLabel})` : amountLabel

  const handleChangeToken = (value) => {
    setTokenSearchResults([])
    setPaymentChoice(value)
    // Every token starts over in dollars at $1 — never carry "1 ETH" over as "1 WBTC"
    setUnit('usd')
    setAmountInput('1')
  }

  // Flip the field between dollars and token units, carrying the current value across
  const handleToggleUnit = () => {
    if (!hasPrice) return
    if (isUsd) {
      setUnit('token')
      // Four significant digits — "0.0002673", not the 8-digit conversion artefact
      setAmountInput(isValidAmount ? decimalString.format(Number(parsedAmount.toPrecision(4))) : '')
    } else {
      setUnit('usd')
      setAmountInput(usdValue !== null ? String(Number(usdValue.toFixed(2))) : '')
    }
  }

  // Mount = open / unmount = close, matching the NewPost dialog contract
  useEffect(() => {
    dialogRef.current?.open()
  }, [])

  // The transaction is sent: the modal's job is done. Everything after — the receipt, the
  // toast that reports it, the counter — is handed to trackTip, which outlives this component,
  // so the user goes back to the feed instead of watching a button say "Confirming" for a block.
  const handOff = (hash) => {
    trackTip({ post: item, viewer: address, hash, amountLabel })
    dialogRef.current?.close()
  }

  // An approval can't close the modal — the tip it unlocks is still to be sent from here — so
  // it holds the button while it mines, but the wait is reported by a toast the user can
  // ignore rather than a frozen label. The onchain allowance is re-read whatever happened.
  const handleApprove = async (e) => {
    e.stopPropagation()
    if (amountUnits === null || !tokenAddress) return

    setIsSubmitting(true)
    let handle = null
    const report = (message, type) => {
      if (!handle?.update(message, type)) toast(message, type)
    }

    try {
      await ensureChain()
      const hash = await writeContractAsync(
        isLsp7
          ? { abi: lsp7Abi, address: tokenAddress, functionName: 'authorizeOperator', args: [tipperAddress, amountUnits, '0x'], chainId }
          : { abi: erc20Abi, address: tokenAddress, functionName: 'approve', args: [tipperAddress, amountUnits], chainId }
      )

      handle = toast(`Approving ${symbol}…`, 'loading')
      const receipt = await waitForTransactionReceipt(config, { chainId, hash, timeout: APPROVAL_TIMEOUT_MS })
      if (receipt.status !== 'success') throw new Error(`${symbol} approval was rejected onchain`)

      report(`${symbol} approved — send your tip`, 'success')
    } catch (err) {
      report(shortTxError(err, 'Approval failed'), 'error')
    } finally {
      refetchAllowance()
      setIsSubmitting(false)
    }
  }

  const handleTip = async (e) => {
    e.stopPropagation()
    if (amountUnits === null || !tipperAddress || (isTokenTip && !tokenAddress)) return

    setIsSubmitting(true)
    try {
      await ensureChain()

      // ERC677: one transaction, no approve. The tipper is credited from onTokenTransfer, which
      // reads the post id out of the payload.
      if (isErc677) {
        const hash = await writeContractAsync({
          abi: erc677Abi,
          address: tokenAddress,
          functionName: 'transferAndCall',
          args: [tipperAddress, amountUnits, encodeErc677TipData(BigInt(item.id))],
          chainId,
        })
        handOff(hash)
        return
      }

      // The recipient is resolved onchain by HupTipper from the post's creator — the client
      // only commits the post id, amount, and token
      // HupTipper checks the amount against msg.value, which some chains (Hedera) count in fewer
      // decimals than the wallet sends — so a native amount goes in contract units, and the value
      // is rounded to the same precision so the two still match
      const contractAmount = isTokenTip ? amountUnits : toEvmNativeUnits(chainId, amountUnits)
      const args = [address, BigInt(item.id), contractAmount, tokenAddress ?? zeroAddress, isLsp7, '0x']

      // Always the connected wallet, never the session key — it holds no funds
      const hash = await writeContractAsync({
        abi: tipperAbi,
        address: tipperAddress,
        functionName: 'tip',
        args,
        chainId,
        ...(isTokenTip ? {} : { value: fromEvmNativeUnits(chainId, contractAmount) }),
      })
      handOff(hash)
    } catch (err) {
      toast(shortTxError(err, 'Tip failed'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.tipModal}
      aria-labelledby={titleId}
      onClick={(event) => event.stopPropagation()}
      onCancel={(event) => event.stopPropagation()}
      onClose={(event) => {
        event.stopPropagation()
        setShowTipModal()
      }}
    >
      <header className={styles.tipModal__header}>
        <button type="button" aria-label="Close tip" className={styles.tipModal__cancel} onClick={() => dialogRef.current?.close()}>
          <XIcon size={18} weight="bold" aria-hidden="true" />
        </button>
        <div className={styles.tipModal__token}>
          <span aria-hidden="true">{isCustomToken && !tokenAddress ? 'Custom' : symbol || 'Token'}</span>
          <CaretDownIcon size={14} weight="bold" aria-hidden="true" />
          <select aria-label="Tip token" value={paymentChoice} onChange={(e) => handleChangeToken(e.target.value)} disabled={isBusy}>
            <option value="native">{`${nativeCurrency?.name || 'Native'} (${nativeCurrency?.symbol || ''})`}</option>
            {tipTokens.map((token) => (
              <option key={token.address} value={`token:${token.address}`}>
                {token.symbol}
              </option>
            ))}
            <option value="custom-erc20">Custom ERC20</option>
            {isLukso && <option value="custom-lsp7">Custom LSP7</option>}
          </select>
        </div>
      </header>

      <div className={styles.tipModal__body}>
        <div className={styles.tipModal__recipient}>
          <div className={styles.tipModal__portrait}>
            <Avatar className={styles.tipModal__avatar} src={profile?.profileImage || item.profile_image} address={item.wallet_address} alt="" size={68} loading="eager" />
            <span className={styles.tipModal__emblem} aria-hidden="true">
              <HandCoinsIcon weight="fill" size={18} />
            </span>
          </div>
          <h1 id={titleId} className={styles.tipModal__title}>Tip {displayName}</h1>
          <p className={styles.tipModal__recipientNote}>
            {isSelf ? 'This is your own post' : (
              <>
                {creatorKind && <><WalletKind kind={creatorKind} /> · </>}
                <bdi title={creator}>{shortAddress(creator)}</bdi> · {chainInfo?.name || `Network ${chainId}`}
              </>
            )}
          </p>
        </div>

        {isWrongChain && (
          <div className={styles.tipModal__chainWarning}>
            <WarningIcon size={14} />
            <span>This post lives on {chainInfo?.name || 'another network'}.</span>
            <button type="button" onClick={() => switchChain.mutate({ chainId })} disabled={switchChain.isPending}>
              {switchChain.isPending ? 'Switching…' : 'Switch'}
            </button>
          </div>
        )}

        {isCustomToken && (
          <div className={clsx(styles.tipModal__field, styles.tipModal__tokenSearch)}>
            <label htmlFor={tokenId}>Search token or paste address</label>
            <input
              type="text"
              id={tokenId}
              value={customToken}
              disabled={isBusy}
              onChange={(e) => {
                setTokenSearchResults([])
                setCustomToken(e.target.value)
              }}
              placeholder="Token name or 0x..."
              autoComplete="off"
              spellCheck={false}
            />
            {tokenSearchResults.length > 0 && (
              <>
                <ul className={styles.tipModal__tokenResults}>
                  {tokenSearchResults.map((result) => {
                    const popularity = formatTokenPopularity(result)
                    return (
                      <li key={result.address}>
                        <button type="button" disabled={isBusy} onClick={() => handleSelectSearchResult(result)}>
                          <span className={styles.tipModal__tokenResultMain}>
                            <span className={styles.tipModal__tokenResultSymbol}>{result.symbol}</span>
                            {result.name && <span className={styles.tipModal__tokenResultName}>{result.name}</span>}
                          </span>
                          <span className={styles.tipModal__tokenResultMeta}>
                            <span className={styles.tipModal__tokenResultAddress}>
                              {result.address.slice(0, 6)}…{result.address.slice(-4)}
                            </span>
                            {popularity && <span className={styles.tipModal__tokenResultPopularity}>{popularity}</span>}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
                <p className={styles.tipModal__tokenWarning} role="alert">
                  Anyone can create a token with any name — check the contract address before tipping.
                </p>
              </>
            )}
          </div>
        )}

        <div className={styles.tipModal__amountBlock}>
          <label htmlFor={amountId} className={styles.tipModal__amountLabel}>
            Amount
          </label>
          <div
            className={clsx(
              styles.tipModal__amount,
              // Step the figure down as it grows so a long token amount still fits the panel
              shownInput.length > 6 && styles['tipModal__amount--long'],
              shownInput.length > 9 && styles['tipModal__amount--xlong']
            )}
          >
            {isUsd && <span className={styles.tipModal__amountCurrency}>$</span>}
            <input
              type="number"
              id={amountId}
              value={shownInput}
              min={0}
              step="any"
              inputMode="decimal"
              onChange={(e) => handleChangeAmount(e.target.value)}
              placeholder="0"
              disabled={isBusy}
              // Sized to its digits so the figure and its unit stay centred together
              style={{ width: `${Math.max(shownInput.length, 1) + 0.25}ch` }}
            />
            {!isUsd && <span className={styles.tipModal__amountSymbol}>{symbol}</span>}
          </div>
          <div className={styles.tipModal__conversion}>
            <span aria-live="polite">
              {isUsd
                ? isValidAmount
                  ? `≈ ${amountLabel}`
                  : isPriceLoading
                  ? `Fetching ${symbol} price…`
                  : `Enter an amount in dollars`
                : usdValue !== null
                ? formatUsd(usdValue)
                : hasPrice
                ? `Enter an amount in ${symbol}`
                : `No market price for ${symbol} — amount is in ${symbol}`}
            </span>
            {hasPrice && (
              <button type="button" className={styles.tipModal__unitToggle} aria-label={`Enter amount in ${isUsd ? symbol : 'USD'}`} onClick={handleToggleUnit} disabled={isBusy}>
                <ArrowsDownUpIcon size={14} />
                {isUsd ? symbol : 'USD'}
              </button>
            )}
          </div>

          <Rise className={styles.tipModal__presets} targets="children" role="group" aria-label="Quick tips">
            {TIP_PRESETS.map((preset) => {
              const active = inputNumber === preset
              const estimate = isUsd && hasPrice
                ? `≈ ${presetEstimate.format(preset / price)} ${symbol}`
                : !isUsd && hasPrice ? formatUsd(preset * price) : null
              return (
                <button
                  key={preset}
                  type="button"
                  className={clsx(styles.tipModal__preset, active && styles['tipModal__preset--active'])}
                  aria-pressed={active}
                  onClick={() => handleChangeAmount(String(preset))}
                  disabled={isBusy}
                >
                  <strong>{isUsd ? usdNumber.format(preset) : `${preset} ${symbol}`}</strong>
                  {estimate && <small title={estimate}>{estimate}</small>}
                </button>
              )
            })}
          </Rise>

          <div className={styles.tipModal__slider}>
            <input
              type="range"
              aria-label="Adjust tip amount"
              aria-valuetext={formatSliderBound(inputNumber)}
              min={0}
              max={SLIDER_STEPS}
              step={1}
              value={sliderPosition}
              onChange={(e) => handleSlide(Number(e.target.value))}
              disabled={isBusy}
              style={{ '--fill': `${(sliderPosition / SLIDER_STEPS) * 100}%` }}
            />
            <div className={styles.tipModal__sliderBounds}>
              <span>{formatSliderBound(sliderRange[0])}</span>
              <span>{formatSliderBound(sliderRange[1])}</span>
            </div>
          </div>
        </div>
      </div>

      <footer className={styles.tipModal__footer}>
        {!tipperAddress && <p className={styles.tipModal__hint}>Tipping isn&apos;t available on this network yet</p>}
        {needsApproval ? (
          <button type="button" className={styles.tipModal__send} onClick={handleApprove} disabled={isBusy || amountUnits === null || isSelf || !tipperAddress}>
            {isBusy ? 'Approving…' : `Approve ${amountLabel}`}
          </button>
        ) : (
          <button
            type="button"
            className={styles.tipModal__send}
            onClick={handleTip}
            disabled={isBusy || amountUnits === null || isSelf || !tipperAddress}
          >
            {isBusy ? 'Sending…' : isValidAmount ? `Send ${sendLabel}` : 'Send tip'}
          </button>
        )}
      </footer>
    </NativeDialog>
  )
}

export default TipModal
