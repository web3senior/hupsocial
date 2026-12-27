'use client'

/**
 * @file app/music/_components/TipArtist.jsx
 * @description The window in which somebody tips an artist: who the money goes to and what kind of wallet
 * that is, how much, and in which coin. It goes straight from one wallet to the other, and
 * lib/directTip.js follows it once the window is gone.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { useBalance, useChainId, useConfig } from 'wagmi'
import { formatUnits, parseUnits } from 'viem'
import useSWR from 'swr'
import { HandCoinsIcon } from '@phosphor-icons/react'
import { ContentSpinner } from '@/components/Loading'
import SongCover from '@/components/music/SongCover'
import Profile from '@/components/Profile'
import DialogSheet from '@/components/ui/DialogSheet'
import { networkOption } from '@/components/ui/networkOption'
import SelectField from '@/components/ui/SelectField'
import TextField from '@/components/ui/TextField'
import WalletKind from '@/components/WalletKind'
import { appChains } from '@/config/contracts'
import { MUSIC_URL, musicRequest, useMusicSession } from '@/hooks/useMusic'
import { useTokenPrice } from '@/hooks/useNativePrice'
import { shortAddress } from '@/lib/address'
import { sendCoin } from '@/lib/coinOrders'
import { openConnect } from '@/lib/connectDialog'
import { trackDirectTip } from '@/lib/directTip'
import { describeWalletError } from '@/lib/walletErrors'
import MusicButton from './MusicButton'
import Nothing from './Nothing'
import useCloseOnLeave from './useCloseOnLeave'
import styles from './TipArtist.module.scss'

// Every network whose own coin a tip can be given in
const TIP_CHAINS = appChains.filter((chain) => !chain.testnet)
const DOLLARS = [1, 3, 5, 10]
const LUKSO_ID = 42

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' })
const coins = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 })

const stop = (event) => event.stopPropagation()

/** An amount as it was typed, in the coin's smallest part, or null when it is none. */
const readAmount = (text, decimals) => {
  const plain = text.trim().replace(',', '.')
  if (!/^\d*\.?\d+$|^\d+\.$/.test(plain)) return null
  const value = parseUnits(plain, decimals)
  return value > 0n ? value : null
}

/**
 * @param {Object} props
 * @param {{ id: number, name: string, picture: string | null }} props.artist
 * @param {{ id: number, title: string } | null} props.song The song it is for.
 * @param {() => void} props.onExited
 */
export default function TipArtist({ artist, song, onExited }) {
  const titleId = useId()
  const sheet = useRef(null)
  const { data: target, error, mutate } = useSWR(`${MUSIC_URL}/artists/${artist.id}/tips`, (url) => musicRequest(url), { revalidateOnFocus: false, shouldRetryOnError: false })
  // Nothing may take the window away from a payment that waits in the wallet
  const [isPaying, setIsPaying] = useState(false)

  useEffect(() => sheet.current.open(), [])

  // It can be gone by the time the wallet answers, where the browser lets Esc through
  const close = () => sheet.current?.close()
  useCloseOnLeave(() => !isPaying && close())

  return (
    <DialogSheet
      ref={sheet}
      closedby={isPaying ? 'none' : undefined}
      lightDismiss={!isPaying}
      swipeDismiss={!isPaying}
      aria-labelledby={titleId}
      onExited={onExited}
      onClick={stop}
      onClose={stop}
      onCancel={(event) => {
        event.stopPropagation()
        if (isPaying) event.preventDefault()
      }}
    >
      <DialogSheet.Header
        title={
          <span id={titleId}>
            Tip <bdi>{artist.name}</bdi>
          </span>
        }
        onClose={isPaying ? undefined : close}
      />
      <DialogSheet.Body>
        {target ? (
          <TipForm artist={artist} song={song} target={target} isPaying={isPaying} setIsPaying={setIsPaying} onSent={close} />
        ) : error ? (
          <Nothing Icon={HandCoinsIcon} title="This did not load" action={<MusicButton onClick={() => mutate()}>Try again</MusicButton>}>
            {error.message}
          </Nothing>
        ) : (
          <ContentSpinner />
        )}
      </DialogSheet.Body>
    </DialogSheet>
  )
}

/** Who it is, and what kind of wallet they have. A wallet that was entered for the artist can be anybody's. */
function Receiver({ artist, target }) {
  const isEntered = target.to !== target.owner
  // A Universal Profile says itself whose it is
  const isNamed = !isEntered || target.kind === 'profile'
  return (
    <section className={styles.receiver} aria-label="Who gets the money">
      {isNamed ? (
        <Profile creator={target.to} variant="fullWithoutTime" hoverCard={false} />
      ) : (
        <div className={styles.receiver__own}>
          <SongCover song={{ artist }} className={styles.receiver__face} />
          <strong>
            <bdi>{artist.name}</bdi>’s wallet
          </strong>
        </div>
      )}
      <p className={styles.receiver__kind}>
        <WalletKind kind={target.kind} />
        {!isNamed && (
          <span title={target.to} dir="ltr">
            {shortAddress(target.to)}
          </span>
        )}
      </p>
      <p className={styles.receiver__note}>{isEntered ? 'Entered for the tips by the one who made this artist.' : 'Made this artist, and gets its tips.'}</p>
    </section>
  )
}

function TipForm({ artist, song, target, isPaying, setIsPaying, onSent }) {
  const config = useConfig()
  const walletChainId = useChainId()
  const { wallet } = useMusicSession()
  const amountRef = useRef(null)
  const [pickedId, setPickedId] = useState(null)
  // Dollars that were pressed, or an amount in the coin that was typed
  const [wish, setWish] = useState({ dollars: DOLLARS[1] })
  const [failure, setFailure] = useState('')
  const [amountError, setAmountError] = useState('')

  const choices = TIP_CHAINS.filter(({ id }) => target.networks.includes(id))
  const chain = [pickedId, wallet && walletChainId, LUKSO_ID].map((id) => choices.find((choice) => choice.id === id)).find(Boolean) ?? choices[0]
  const { symbol, decimals } = chain.nativeCurrency
  const { price, isLoading: isPriceLoading } = useTokenPrice(chain.id)
  const { data: balance } = useBalance({ address: wallet ?? undefined, chainId: chain.id, query: { enabled: Boolean(wallet) } })

  const text = wish.text ?? (price ? String(Number((wish.dollars / price).toPrecision(4))) : '')
  const value = readAmount(text, decimals)
  const amount = value === null ? 0 : Number(formatUnits(value, decimals))
  const isTooMuch = Boolean(balance && value !== null && value > balance.value)
  const isMaker = wallet === target.owner
  const isReceiver = wallet === target.to

  const change = (next) => {
    setWish(next)
    setAmountError('')
    setFailure('')
  }

  const pay = async (event) => {
    event.preventDefault()
    if (isPaying) return
    if (!wallet) return openConnect()
    setFailure('')
    if (value === null || isTooMuch) {
      setAmountError(value === null ? `Say how much ${symbol} you want to give.` : '')
      amountRef.current?.focus()
      return
    }

    setIsPaying(true)
    try {
      const hash = await sendCoin(config, { wallet, to: target.to, chainId: chain.id, value })
      trackDirectTip({
        hash,
        chainId: chain.id,
        amountLabel: `${coins.format(amount)} ${symbol}`,
        record: { url: `${MUSIC_URL}/artists/${artist.id}/tips`, body: { networkId: chain.id, from: wallet, to: target.to, songId: song?.id } },
      })
      onSent()
    } catch (error) {
      setFailure(describeWalletError(error, { rejection: 'You cancelled in your wallet, so nothing was sent.', fallback: 'The tip was not sent. Try again.' }))
      setIsPaying(false)
    }
  }

  return (
    <form className={styles.tip} onSubmit={pay} noValidate>
      <Receiver artist={artist} target={target} />

      {song && (
        <p className={styles.tip__for}>
          For the song “<bdi>{song.title}</bdi>”
        </p>
      )}

      {(price || isPriceLoading) && (
        <fieldset className={styles.amounts} disabled={isPaying}>
          <legend>How much?</legend>
          {DOLLARS.map((usd) => (
            <label key={usd}>
              <input type="radio" name="dollars" checked={wish.dollars === usd} onChange={() => change({ dollars: usd })} />
              <span>{dollars.format(usd)}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className={styles.tip__pay}>
        <TextField
          ref={amountRef}
          name="amount"
          label={`Amount in ${symbol}`}
          value={text}
          onChange={(event) => change({ text: event.target.value })}
          hint={price && amount > 0 ? `About ${dollars.format(amount * price)}` : undefined}
          error={amountError || (isTooMuch ? `You have ${coins.format(Number(formatUnits(balance.value, decimals)))} ${symbol} on ${chain.name}.` : undefined)}
          inputMode="decimal"
          autoComplete="off"
          disabled={isPaying}
        />
        {choices.length > 1 && (
          <SelectField
            label="Pay with"
            name="payWith"
            value={chain.id}
            options={choices.map((choice) => ({ ...networkOption(choice), label: choice.nativeCurrency.symbol, note: choice.name }))}
            disabled={isPaying}
            onChange={(event) => {
              setPickedId(Number(event.target.value))
              // The same number of another coin can be worth a thousand times as much
              change({ dollars: wish.dollars ?? DOLLARS[1] })
            }}
          />
        )}
      </div>

      {target.kind === 'profile' && <p className={styles.tip__note}>A Universal Profile exists only on LUKSO, so tips reach it in LYX.</p>}
      {failure && (
        <p className={styles.tip__failure} role="alert">
          {failure}
        </p>
      )}

      <MusicButton type="submit" strong Icon={HandCoinsIcon} busy={isPaying} disabled={isMaker || isReceiver} className={styles.tip__send}>
        {isPaying ? 'Confirm in your wallet' : !wallet ? 'Connect a wallet' : amount > 0 ? `Tip ${coins.format(amount)} ${symbol}` : 'Tip'}
      </MusicButton>
      <p className={styles.tip__note}>
        {isMaker ? 'This artist is yours, so its tips come from others.' : isReceiver ? 'This wallet gets the tips, so they come from others.' : 'It goes straight to that wallet. Hup takes nothing.'}
      </p>
    </form>
  )
}
