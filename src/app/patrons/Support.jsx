'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useClientMounted } from '@/hooks/useClientMount'
import { usePatronSettings } from '@/hooks/usePatronSettings'
import { normalizeAddress } from '@/lib/address'
import { patronDollars } from '@/lib/patrons'
import { useConfig, useConnection } from 'wagmi'
import { sendTransaction, switchChain, waitForTransactionReceipt } from 'wagmi/actions'
import { formatUnits } from 'viem'
import { ArrowRightIcon, XIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { openConnect } from '@/lib/connectDialog'
import NewPost from '@/components/NewPost'
import NativeDialog from '@/components/ui/NativeDialog'
import Contribution from './Contribution'
import styles from './page.module.scss'

const key = 'hup:pendingContribution'
const PULSE_MS = 2400

function readPending() {
  if (typeof window === 'undefined') return null
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}

async function submit(body) {
  const response = await fetch('/api/v1/patrons', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

export default function Support() {
  const { address, chainId } = useConnection()
  const config = useConfig()
  const dialog = useRef(null)
  const router = useRouter()
  const { data: settings, error: settingsError } = usePatronSettings()
  const chains = settings?.chains
  const [selected, setSelected] = useState(null)
  const [amount, setAmount] = useState('100')
  const [quote, setQuote] = useState(null)
  const mounted = useClientMounted()
  const [pending, setPending] = useState(readPending)
  const [contribution, setContribution] = useState(null)
  const [sharing, setSharing] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const chain = chains?.find(({ id }) => id === selected) ?? chains?.[0]

  async function run(task) {
    setBusy(true)
    setMessage('')
    try {
      await task()
    } catch (error) {
      setMessage(error.shortMessage || error.message)
    } finally {
      setBusy(false)
    }
  }

  function clearPending() {
    try {
      localStorage.removeItem(key)
    } catch {
      // A wallet browser can disable local storage.
    }
    setPending(null)
  }

  async function confirm(payment) {
    const { cents } = await submit(payment)
    clearPending()
    router.refresh()
    setQuote(null)
    setContribution({ cents, chainId: payment.chainId, txHash: payment.txHash, wallet: normalizeAddress(payment.wallet) })
    // Let the elixir reach the basin before the receipt covers it.
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await new Promise((resolve) => setTimeout(resolve, PULSE_MS))
    }
    dialog.current?.open()
  }

  async function review() {
    const usd = Number(amount)
    const result = await submit({ wallet: address, chainId: chain.id, usd })
    setQuote({ ...result, usd, chain, address })
  }

  async function pay() {
    dialog.current.close()
    if (address !== quote.address || Date.now() > quote.expires) throw new Error('Review your contribution again.')
    const id = quote.chain.id
    if (chainId !== id) await switchChain(config, { chainId: id })
    const txHash = await sendTransaction(config, {
      account: address, chainId: id, to: quote.treasury, value: BigInt(quote.value),
    })
    const payment = { wallet: address, chainId: id, txHash, quoteId: quote.quoteId }
    setPending(payment)
    try {
      localStorage.setItem(key, JSON.stringify(payment))
    } catch {
      // The in-memory receipt remains available when storage is disabled.
    }
    const receipt = await waitForTransactionReceipt(config, { chainId: id, hash: txHash })
    if (receipt.status === 'reverted') {
      clearPending()
      throw new Error('The transfer reverted.')
    }
    await confirm(payment)
  }

  function openSupport() {
    setQuote(null)
    setContribution(null)
    setMessage('')
    dialog.current.open()
  }

  function share() {
    dialog.current.close()
    setSharing(true)
  }

  const title = contribution ? 'Thank you!' : quote ? 'Review contribution' : 'Support Hup'

  return (
    <div className={styles.patrons__support} data-contributed={contribution ? true : undefined}>
      {mounted && pending ? (
        <>
          <button className={styles.patrons__action} disabled={busy} onClick={() => run(() => confirm(pending))}>
            Check receipt
          </button>
          <p>Transfer submitted · {pending.txHash}</p>
        </>
      ) : chains ? (
        <>
          <button className={styles.patrons__action} disabled={busy} onClick={openSupport}>
            Support Hup <ArrowRightIcon size={17} weight="bold" aria-hidden="true" />
          </button>
          {!chain && <span className={styles.patrons__status}>Contributions paused</span>}
        </>
      ) : settingsError ? <p role="alert">{settingsError}</p> : <Spinner size={20} label="Checking networks" />}
      <p role="status">{busy && (pending || quote) ? 'Waiting for confirmation…' : message}</p>

      <NativeDialog
        ref={dialog}
        className={styles.patrons__dialog}
        aria-labelledby="support-title"
        onCancel={(event) => {
          if (busy) event.preventDefault()
        }}
      >
        <header>
          <h2 id="support-title">{title}</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={() => dialog.current.close()}>
            <XIcon size={20} />
          </button>
        </header>
        {contribution ? (
          <Contribution contribution={contribution} onShare={share} />
        ) : quote ? (
          <>
            <strong>{formatUnits(BigInt(quote.value), quote.chain.decimals)} {quote.chain.symbol} on {quote.chain.name}</strong>
            <p>About {patronDollars(Math.round(quote.usd * 100))} plus network fees. Your wallet sends this amount directly to the Hup Patrons treasury.</p>
            <code>{quote.treasury}</code>
            <button className={styles.patrons__action} disabled={busy || address !== quote.address} onClick={() => run(pay)}>
              Confirm in wallet
            </button>
            <button disabled={busy} onClick={() => setQuote(null)}>Edit amount</button>
          </>
        ) : chain ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (address) {
                run(review)
              } else {
                dialog.current.close()
                if (!openConnect()) setMessage('Use Connect in the header to choose a wallet.')
              }
            }}
          >
            <div className={styles.patrons__options}>
              {[25, 100, 500, 1000].map((value) => (
                <button
                  type="button"
                  key={value}
                  disabled={busy}
                  aria-pressed={Number(amount) === value}
                  onClick={() => setAmount(String(value))}
                >
                  {patronDollars(value * 100)}
                </button>
              ))}
            </div>
            <label>
              Amount in USD
              <input required disabled={busy} type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
            <label>
              Pay with
              <select disabled={busy} value={chain.id} onChange={(event) => setSelected(Number(event.target.value))}>
                {chains.map(({ id, name, symbol }) => <option key={id} value={id}>{name} · {symbol}</option>)}
              </select>
            </label>
            <p>Contributions are voluntary and public onchain. They grant no equity or financial return. The Hup team awards gold checkmarks, so contributing does not add one automatically.</p>
            <p>{settings.visible ? 'Your amounts and transaction links are visible on Hup.' : 'Your amounts and links stay hidden on Hup unless you choose to share them. You can do that right after you pay.'}</p>
            {message && <p role="alert">{message}</p>}
            <button className={styles.patrons__action} type="submit" disabled={busy}>
              {busy ? 'Getting quote…' : address ? 'Review contribution' : 'Connect wallet'}
            </button>
          </form>
        ) : (
          <>
            <p>The Hup team awards gold checkmarks to funding members, contributors and official partners. A member can also have other roles, so their profile may show a different checkmark.</p>
            <p>Contributions are paused. When they open, you can choose an amount and send it directly to the Hup treasury. The total uses the USD quote you confirm.</p>
            <p>Contributions are voluntary and public onchain. They grant no equity, financial return or automatic checkmark.</p>
            <button className={styles.patrons__action} onClick={() => dialog.current.close()}>Got it</button>
          </>
        )}
      </NativeDialog>
      {sharing && (
        <NewPost
          text="I just supported Hup! You can help build it too:"
          url={`${window.location.origin}/patrons`}
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  )
}
