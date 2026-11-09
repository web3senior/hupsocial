'use client'

import { useState } from 'react'
import clsx from 'clsx'
import useSWR from 'swr'
import QRCode from 'qrcode'
import { ArrowUpRightIcon, EyeIcon, EyeSlashIcon, KeyIcon, LockKeyIcon, SparkleIcon } from '@phosphor-icons/react'
import CopyButton from '@/components/ui/CopyButton'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { ethText } from '@/lib/launchpad/botEngine'
import { createPrivateKey, parsePrivateKey, saveVault, unlockVault } from '@/lib/launchpad/botVault'
import { shortAddress } from '@/lib/launchpad/format'
import styles from './BotPanel.module.scss'

// Test ETH for each launch chain the bot funds
const FAUCETS = {
  base: 'https://www.alchemy.com/faucets/base-sepolia',
  arb: 'https://www.alchemy.com/faucets/arbitrum-sepolia',
}

export function WalletBadge({ vault, unlocked, onLock }) {
  return (
    <span className={styles.badge}>
      <code>{shortAddress(vault.address)}</code>
      <CopyButton value={vault.address} title="Copy address" />
      {unlocked && (
        <button type="button" className={styles.link} onClick={onLock}>
          <LockKeyIcon size={14} aria-hidden="true" /> Lock
        </button>
      )}
    </span>
  )
}

/** A private key shown as dots until the eye is pressed; copying works either way. */
function SecretKey({ value }) {
  const [shown, setShown] = useState(false)
  return (
    <span className={styles.secret__row}>
      <code className={clsx(!shown && styles.secret__masked)} aria-label={shown ? undefined : 'Hidden private key'}>
        {shown ? value : '•'.repeat(32)}
      </code>
      <button type="button" className={styles.eye} onClick={() => setShown((on) => !on)} aria-label={shown ? 'Hide the key' : 'Show the key'} aria-pressed={shown}>
        {shown ? <EyeSlashIcon size={18} /> : <EyeIcon size={18} />}
      </button>
      <CopyButton value={value} title="Copy key" />
    </span>
  )
}

// Dark modules on a light square whatever the theme: a scanner needs the contrast
const qrFor = ([, address]) => QRCode.toDataURL(address, { margin: 1, width: 360, color: { dark: '#111111', light: '#ffffff' } })

/** The bot's address as a QR code, for funding it from a phone wallet. */
function AddressQr({ address }) {
  const { data } = useSWR(['bot-qr', address], qrFor, { revalidateOnFocus: false, revalidateOnReconnect: false })
  return (
    <span className={styles.qr}>
      {data ? <img src={data} alt={`QR code of ${address}`} width={160} height={160} /> : <span className={`${styles.qr__pending} shimmer`} />}
    </span>
  )
}

/** Create a new key or import one, then encrypt it under a password. */
export function CreateWallet({ onSaved }) {
  const [mode, setMode] = useState('create')
  // Made only when the user asks for it, never on page load
  const [fresh, setFresh] = useState(null)
  const [showImported, setShowImported] = useState(false)
  const [imported, setImported] = useState('')
  const [saved, setSaved] = useState(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (password !== confirm) return toast('The two passwords differ', 'error')
    setBusy(true)
    try {
      if (mode === 'create' && !fresh) throw new Error('Create the wallet first')
      const privateKey = mode === 'create' ? fresh : parsePrivateKey(imported)
      await saveVault(privateKey, password)
      onSaved({ privateKey })
      toast('Bot wallet ready', 'success')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const ready = (mode === 'create' ? fresh && saved : imported.trim()) && password.length >= 8 && confirm

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.tabs} role="tablist" aria-label="Wallet source">
        {[
          ['create', 'Create a wallet'],
          ['import', 'Import a key'],
        ].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => setMode(value)}>
            {label}
          </button>
        ))}
      </div>

      {mode === 'create' ? (
        !fresh ? (
          <div className={styles.secret}>
            <span className={styles.label}>A new wallet for the bot alone, made here in your browser. Nothing is sent anywhere.</span>
            <button type="button" className={styles.primary} onClick={() => setFresh(createPrivateKey())}>
              <SparkleIcon size={16} weight="fill" aria-hidden="true" /> Create a wallet
            </button>
          </div>
        ) : (
          <div className={styles.secret}>
            <span className={styles.label}>
              <KeyIcon size={14} aria-hidden="true" /> Your bot&rsquo;s private key. Save it somewhere safe now: it is the only way back in if you lose
              the password or this browser.
            </span>
            <SecretKey value={fresh} />
            <label className={styles.check}>
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved this key
            </label>
          </div>
        )
      ) : (
        <label className={styles.field}>
          <span className={styles.label}>Private key (a wallet for the bot alone)</span>
          <span className={styles.input}>
            <input
              type={showImported ? 'text' : 'password'}
              value={imported}
              autoComplete="off"
              spellCheck={false}
              placeholder="0x…"
              onChange={(e) => setImported(e.target.value)}
            />
            <button
              type="button"
              className={styles.eye}
              onClick={() => setShowImported((on) => !on)}
              aria-label={showImported ? 'Hide the key' : 'Show the key'}
              aria-pressed={showImported}
            >
              {showImported ? <EyeSlashIcon size={18} /> : <EyeIcon size={18} />}
            </button>
          </span>
        </label>
      )}

      <div className={styles.row}>
        <label className={styles.field}>
          <span className={styles.label}>Password (8+ characters)</span>
          <input type="password" value={password} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Repeat it</span>
          <input type="password" value={confirm} autoComplete="new-password" onChange={(e) => setConfirm(e.target.value)} />
        </label>
      </div>
      <p className={styles.note}>The key is encrypted with this password in this browser and never leaves it.</p>
      <button type="submit" className={styles.primary} disabled={!ready || busy}>
        {busy ? <Spinner size={16} color="currentColor" label="Encrypting" /> : 'Save the bot wallet'}
      </button>
    </form>
  )
}

export function UnlockWallet({ onUnlocked, onForget }) {
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const { privateKey } = await unlockVault(password)
      onUnlocked(privateKey)
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      <p className={styles.note}>
        <LockKeyIcon size={14} aria-hidden="true" /> This browser holds the bot wallet, encrypted. Enter the password you set to unlock it for this tab.
      </p>
      <label className={styles.label} htmlFor="bot-password">
        Password
      </label>
      {/* Field and button as one row of one height, so they always line up */}
      <div className={styles.unlock}>
        <span className={styles.input}>
          <input
            id="bot-password"
            type={shown ? 'text' : 'password'}
            value={password}
            autoComplete="current-password"
            autoFocus
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" className={styles.eye} onClick={() => setShown((on) => !on)} aria-label={shown ? 'Hide the password' : 'Show the password'} aria-pressed={shown}>
            {shown ? <EyeSlashIcon size={18} /> : <EyeIcon size={18} />}
          </button>
        </span>
        <button type="submit" className={styles.unlock__button} disabled={!password || busy}>
          {busy ? <Spinner size={16} color="currentColor" label="Unlocking" /> : 'Unlock'}
        </button>
      </div>
      <button
        type="button"
        className={styles.link}
        onClick={() => {
          if (window.confirm('Remove the bot wallet from this browser? Its funds stay onchain, reachable only with the saved key.')) onForget()
        }}
      >
        Forget this wallet
      </button>
    </form>
  )
}

/** Where to send test ETH, and how much is there. */
export function Fund({ vault, balances, settings }) {
  return (
    <div className={styles.fund}>
      <div className={styles.deposit}>
        <AddressQr address={vault.address} />
        <div className={styles.deposit__text}>
          <span className={styles.label}>Send test ETH to the bot on every chain it trades. It pays for buys, CCIP fees and gas.</span>
          <span className={styles.secret__row}>
            <code>{vault.address}</code>
            <CopyButton value={vault.address} title="Copy address" />
          </span>
          <span className={styles.label}>Scan the code from a wallet app, or copy the address.</span>
        </div>
      </div>
      <ul className={styles.chains}>
        {LAUNCH_CHAIN_KEYS.map((key) => (
          <li key={key}>
            <img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={22} height={22} />
            <strong>{LAUNCH_CHAINS[key].name}</strong>
            <span>{balances ? ethText(balances[key]?.eth ?? 0n) : '…'}</span>
            {FAUCETS[key] && (
              <a href={FAUCETS[key]} target="_blank" rel="noopener noreferrer" className={styles.link}>
                Faucet <ArrowUpRightIcon size={12} aria-hidden="true" />
              </a>
            )}
          </li>
        ))}
      </ul>
      {settings?.strategy === 'bridge' && (
        <p className={styles.note}>
          Each bridge trade spends ETH on the cheap chain and is paid in ETH on the dear one, so ETH drifts toward wherever coins sell high. Keep
          the buying side topped up; when prices flip, the bot trades back the other way.
        </p>
      )}
    </div>
  )
}
