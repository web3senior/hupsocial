'use client'

// PIN-free by design: the session key is a child of the app-wide vault (Settings → Security). New
// keys come from Key Vault v2; keys made under the original vault keep working and can be moved
// to v2 from here. When a vault is needed and locked, the shared unlock dialog opens for the
// action underway — this component never runs a password prompt of its own.

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useClientMounted } from '@/hooks/useClientMount'
import { useConnection, usePublicClient, useSignTypedData, useWriteContract } from 'wagmi'
import { getActiveChain } from '@/lib/communication'
import hupABI from '@/abi/hup.json'
import { ArrowsClockwiseIcon, CheckIcon, CopyIcon, KeyIcon, ShieldCheckIcon, ShieldWarningIcon, UploadSimpleIcon } from '@phosphor-icons/react'
import { ethers } from 'ethers'
import { forgetSocialSession, rememberedUntil, SESSION_SECONDS } from '@/lib/rememberedSession'
import {
  ensureBurnerMaster,
  ensureVaultUnlocked,
  getBurnerVersion,
  isSessionActive,
  localStorageBatchLikeKey,
  openBurnerKey,
  resolveLegacyBurner,
  unlockBurnerWithMaster,
  ZERO_ADDRESS,
} from '@/lib/burnerSession'
import {
  BURNER_FIELDS,
  burnerOwner,
  readBurner,
  readBurnersAside,
  readUnlockedBurner,
  rememberUnlockedBurner,
  replaceBurner,
  writeBurner,
  writeUnlockedBurner,
} from '@/lib/burnerStorage'
import { isGaslessEnabled, localStorageGaslessKey, readGaslessPreference, relayHupAction } from '@/lib/relayGasless'
import { encryptData, isPrivateKeyEncrypted } from '@/lib/cryptoHelper'
import { getCachedMasterHex } from '@/lib/securityVault'
import { deriveKeyFromMasterV2, ensureMasterV2, wrapLegacyMaster } from '@/lib/keyVaultV2'
import { KEY_LABELS } from '@/lib/keyDerivationV2.mjs'
import { startNewBurner, upgradeBurnerToV2 } from '@/lib/burnerUpgrade'
import { appChains } from '@/config/contracts'
import { isHexString, Wallet } from 'ethers'
import { toast } from '@/components/NextToast'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import ReplaceWalletDialog from './ReplaceWalletDialog'
import styles from './InAppWallet.module.scss'
import clsx from 'clsx'

const chainName = (chainId) => appChains.find((chain) => chain.id === chainId)?.name ?? `Chain ${chainId}`

const SWEEP_COPY = {
  moved: 'moved',
  empty: 'nothing to move',
  dust: 'too little to cover gas, left on the old key',
  failed: 'not moved',
}

// A cancelled unlock or signature is the member changing their mind, not an error to show
const isCancel = (err) => err?.code === 4001 || err?.name === 'UserRejectedRequestError'

const formatDate = (time) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(time)

export default function InAppWallet({ onOpenSecurity }) {
  const { address, chainId } = useConnection()
  const mounted = useClientMounted()
  if (!mounted) return null
  return <WalletPanel key={`${address}:${chainId}`} address={address} onOpenSecurity={onOpenSecurity} />
}

function WalletPanel({ address, onOpenSecurity }) {
  const [isOn, setIsOn] = useState(() => localStorage.getItem(localStorageBatchLikeKey) !== 'false')
  const [isGaslessOn, setIsGaslessOn] = useState(readGaslessPreference)
  const [expired, setExpired] = useState(false)
  const activeChain = getActiveChain()
  const chainId = activeChain[0]?.id
  const publicClient = usePublicClient({ chainId })
  const [until, setUntil] = useState(null)
  const [checking, setChecking] = useState(true)
  const [statusFailed, setStatusFailed] = useState(false)

  // Base states
  const [sessionActive, setSessionActive] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [burnerAddress, setBurnerAddress] = useState(null)
  const [expiresAt, setExpiresAt] = useState(null)

  // Security states — no passwords here, only "is the shared vault unlocked"
  const [needsVault, setNeedsVault] = useState(false)
  const [showImportPrompt, setShowImportPrompt] = useState(false)
  const [revealKeyMode, setRevealKeyMode] = useState(false)
  const [revealedPrivateKey, setRevealedPrivateKey] = useState(null)
  const [isEarlierKey, setIsEarlierKey] = useState(false)
  const [copied, setCopied] = useState(false)

  // Import custom key states
  const [importPrivateKeyInput, setImportPrivateKeyInput] = useState('')

  // UI helpers
  const [errorMsg, setErrorMsg] = useState('')

  // v1 → v2 upgrade: which vault the stored key belongs to, and the per-chain sweep as it runs
  const [burnerVersion, setBurnerVersion] = useState(null)
  const [upgradeResults, setUpgradeResults] = useState(null)
  const [isUpgrading, setIsUpgrading] = useState(false)

  // The way on without the password, and the keys that were replaced
  const replaceRef = useRef(null)
  const [isKeyLocked, setIsKeyLocked] = useState(false)
  const [earlierKeys, setEarlierKeys] = useState([])
  const router = useRouter()
  const isSentToReplace = useSearchParams().has('forgot')

  const readStoredVersion = useCallback(() => {
    setBurnerVersion(getBurnerVersion())
    setIsKeyLocked(isPrivateKeyEncrypted(readBurner(BURNER_FIELDS.key)))
    const backup = readBurner(BURNER_FIELDS.legacy)
    const current = readBurner(BURNER_FIELDS.address)
    setEarlierKeys([...readBurnersAside().filter((stored) => stored.address !== current), ...(backup ? [{ key: backup, version: 'v2' }] : [])])
  }, [])

  const askToReplace = useCallback(() => {
    const stored = readBurner(BURNER_FIELDS.address)
    if (stored) replaceRef.current?.open(stored)
    return Boolean(stored)
  }, [])

  // From "Forgot your password?" in the unlock dialog, which can come up on any page
  useEffect(() => {
    if (isSentToReplace && askToReplace()) router.replace('/settings?tab=in-app-wallet', { scroll: false })
  }, [isSentToReplace, askToReplace, router])

  const { mutateAsync: writeContract } = useWriteContract()
  const { signTypedDataAsync } = useSignTypedData()

  // Update localStorage whenever the toggle switch state changes
  const handleToggleChange = (e) => {
    const nextState = e.target.checked
    setIsOn(nextState)
    localStorage.setItem(localStorageBatchLikeKey, String(nextState))
  }

  const handleGaslessToggleChange = (e) => {
    const nextState = e.target.checked
    setIsGaslessOn(nextState)
    localStorage.setItem(localStorageGaslessKey, String(nextState))
  }

  const checkStatus = useCallback(async () => {
    try {
      const session = await isSessionActive({
        userAddress: address,
        publicClient,
      })

      // The stored key is per wallet, so a switch re-reads which vault it belongs to
      readStoredVersion()
      setSessionActive(session.active)
      const localAddress = readBurner(BURNER_FIELDS.address)
      setBurnerAddress(localAddress)
      setUntil(rememberedUntil({ owner: address, chainId, burnerAddress: localAddress }))
      setStatusFailed(Boolean(address && localAddress && !session.session))
      setExpiresAt(session.expiresAt)
      setExpired(Boolean(session.expiresAt && Number(session.expiresAt) * 1000 <= Date.now()))
    } catch (err) {
      console.error('Status check failed:', err)
      setStatusFailed(true)
      setSessionActive(false)
    } finally {
      setChecking(false)
    }
  }, [address, chainId, publicClient, readStoredVersion])

  // Turning the in-app wallet on or off goes through the relayer like a post does, so setting it
  // up costs nothing. Universal Profiles cannot sign a ForwardRequest themselves, so they fall
  // back to an ordinary transaction, as do unsponsored chains and relayer hiccups. A
  // cancelled signature, a cooldown or a relayed call that may already have landed stops here
  // instead of opening a second, paid prompt.
  const sendSessionCall = async (functionName, args) => {
    const chain = activeChain[0]
    if (isGaslessEnabled(chain?.id) && publicClient && address) {
      try {
        await relayHupAction({ chain, publicClient, owner: address, functionName, args, signTypedDataAsync })
        await checkStatus()
        return
      } catch (err) {
        if (isCancel(err) || err.code === 'RELAY_COOLDOWN' || err.code === 'RELAY_SUBMITTED') throw err
        console.warn('Gasless session call unavailable:', err.message)
      }
    }

    const hash = await writeContract({ chainId, address: activeChain[1].hup, abi: hupABI, functionName, args })
    const receipt = await publicClient.waitForTransactionReceipt({ hash })
    if (receipt.status !== 'success') throw new Error('The session change failed.')
    await checkStatus()
  }

  useEffect(() => {
    const initial = setTimeout(checkStatus, 0)
    const interval = setInterval(checkStatus, 30000)
    const sync = (event) => {
      if (!event.key || event.key.includes('hup_social_session_v1:') || event.key.includes('burner_address')) checkStatus()
    }
    window.addEventListener('storage', sync)
    return () => {
      clearTimeout(initial)
      clearInterval(interval)
      window.removeEventListener('storage', sync)
    }
  }, [checkStatus])

  // A prompt that was cancelled says nothing, and one for a forgotten password leads to a new wallet
  const showFailure = (err, message) => {
    if (isCancel(err)) return
    if (err.code === 'PASSWORD_FORGOTTEN') {
      askToReplace()
      return
    }
    console.error('In-app wallet:', err)
    setErrorMsg(message)
  }

  // Recovers the burner's plaintext private key with the master of the vault it belongs to.
  // unlockBurnerWithMaster also handles the oldest case (a blob at rest under the retired
  // per-feature password): a vault-derived key is re-derived and re-encrypted, and only a foreign
  // imported key from that era needs a re-import.
  const unlockBurnerPrivateKey = async () => {
    if (!readBurner(BURNER_FIELDS.key)) return null
    const version = getBurnerVersion()
    const masterHex = version === 'v2' ? await ensureBurnerMaster({ reason: 'Backing up your session key', canForget: true }) : getCachedMasterHex()
    if (!masterHex) {
      setNeedsVault(true)
      return null
    }
    try {
      return await unlockBurnerWithMaster(masterHex, version)
    } catch (err) {
      if (err.code === 'WRONG_PIN') throw new Error('This session key was imported under an old password. Re-import it to use it again.')
      throw err
    }
  }

  const handleAuthorizeSession = async () => {
    try {
      setIsLoading(true)
      setErrorMsg('')
      setNeedsVault(false)

      if (!address) {
        throw new Error('Connect your wallet first.')
      }

      // A key left from before keys had owners may be another wallet's — never authorize that one
      await resolveLegacyBurner({ reason: 'Checking the session key on this device', canForget: true })

      let targetBurnerAddress = readBurner(BURNER_FIELDS.address)

      if (!readBurner(BURNER_FIELDS.key) || !targetBurnerAddress) {
        // Child key of Key Vault v2. Same wallet + same PIN always reproduces the same burner
        // key on any device; the shared unlock dialog asks for that PIN, this component never does.
        const masterHex = await ensureMasterV2({ reason: 'Creating your in-app wallet' })
        const burner = new ethers.Wallet(deriveKeyFromMasterV2(masterHex, KEY_LABELS.inAppWallet))
        const encryptedKey = await encryptData(burner.privateKey, masterHex)

        if (burnerOwner() !== address.toLowerCase()) throw new Error('Wallet changed.')
        writeBurner({ key: encryptedKey, address: burner.address, version: 'v2' })
        writeUnlockedBurner(burner.privateKey)
        readStoredVersion()

        targetBurnerAddress = burner.address
      }

      await sendSessionCall('authorizeSession', [targetBurnerAddress, SESSION_SECONDS])
    } catch (err) {
      showFailure(err, err.message || 'Authorization failed. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleReplace = async () => {
    try {
      setIsLoading(true)
      setErrorMsg('')
      setNeedsVault(false)
      setUpgradeResults(null)
      const { newAddress, isSame } = await startNewBurner({
        owner: address,
        onProgress: (result) => {
          setIsUpgrading(true)
          setUpgradeResults((previous) => [...(previous ?? []), result])
        },
      })
      setIsUpgrading(false)
      await checkStatus()
      if (isSame) {
        toast('That password opens the in-app wallet you have, so nothing was replaced', 'info')
        return
      }
      try {
        await sendSessionCall('authorizeSession', [newAddress, SESSION_SECONDS])
      } catch (err) {
        // The wallet is made and stored by now; only the go-ahead on this network is missing
        toast('Your new in-app wallet is saved. Authorize it to start using it.', 'info')
        throw err
      }
      toast('Your new in-app wallet is ready', 'success')
    } catch (err) {
      showFailure(err, err.message || 'The new wallet was not finished. Please try again.')
    } finally {
      setIsLoading(false)
      setIsUpgrading(false)
    }
  }

  const handleReveal = async () => {
    try {
      setIsLoading(true)
      setErrorMsg('')

      const decrypted = await unlockBurnerPrivateKey()
      if (!decrypted) {
        if (readBurner(BURNER_FIELDS.key)) return // vault pointer is showing
        throw new Error('No session key found on this device.')
      }

      writeUnlockedBurner(decrypted)
      setRevealedPrivateKey(decrypted)
      setIsEarlierKey(false)
      setRevealKeyMode(true)
    } catch (err) {
      showFailure(err, err.message || 'Failed to unlock the session key.')
    } finally {
      setIsLoading(false)
    }
  }

  // A key that was replaced, so whatever is still on it is never out of reach. It says itself which
  // password is right: that may be one from before the vault's
  const handleRevealEarlier = async (stored) => {
    try {
      setIsLoading(true)
      setErrorMsg('')
      setNeedsVault(false)
      const masterHex =
        stored.version === 'v2'
          ? await ensureMasterV2({
              reason: 'Showing an earlier key',
              opens: async (candidate) => Boolean(await openBurnerKey(stored, candidate)),
              note: 'Use the password you had when you used this wallet.',
              forgotten: { text: 'Only the password you had when you used this wallet opens its key.' },
            })
          : getCachedMasterHex()
      const privateKey = masterHex && (await openBurnerKey(stored, masterHex))
      if (!privateKey) {
        setNeedsVault(true)
        return
      }
      setRevealedPrivateKey(privateKey)
      setIsEarlierKey(true)
      setRevealKeyMode(true)
    } catch (err) {
      showFailure(err, err.message || 'Failed to open the earlier key.')
    } finally {
      setIsLoading(false)
    }
  }

  /**
   * Moves a v1 session key to Key Vault v2: opens the old key (v1 vault) and the v2 vault, sweeps
   * every chain's balance to the new address, then re-authorizes this chain's session for it.
   * Other chains show "Not Set" until authorized there, as a new key always has.
   */
  const handleUpgrade = async () => {
    try {
      setIsUpgrading(true)
      setErrorMsg('')
      setUpgradeResults([])

      await ensureVaultUnlocked({ reason: 'Upgrading your in-app wallet', canForget: true })
      const oldPrivateKey = readUnlockedBurner()
      if (!oldPrivateKey) throw new Error('Your current session key is still locked.')

      const masterV2Hex = await ensureMasterV2({ reason: 'Upgrading your in-app wallet' })
      // Both vaults are open right now, which is the one moment the v1 master can be wrapped
      // under v2 — after this, one v2 unlock opens communities too
      if (getCachedMasterHex()) await wrapLegacyMaster(address).catch(() => false)

      const { newAddress } = await upgradeBurnerToV2({
        masterV2Hex,
        oldPrivateKey,
        onProgress: (result) => setUpgradeResults((previous) => [...(previous ?? []), result]),
      })
      readStoredVersion()

      if (sessionActive) await sendSessionCall('authorizeSession', [newAddress, SESSION_SECONDS])
      await checkStatus()
    } catch (err) {
      showFailure(err, err.message || 'The upgrade did not finish. Nothing was lost; try again.')
    } finally {
      setIsUpgrading(false)
    }
  }

  const handleImportSessionKey = async () => {
    try {
      setIsLoading(true)
      setErrorMsg('')

      // Validate the raw string format cleanly using Ethers v6 top-level utilities
      if (!isHexString(importPrivateKeyInput, 32)) {
        throw new Error('Invalid private key format. Must be a 66-character hex string (starting with 0x).')
      }

      // At-rest encryption uses the Key Vault v2 master — no separate password to remember
      const masterHex = await ensureMasterV2({ reason: 'Importing a session key' })

      // Instantiation using the updated v6 class syntax
      const importedWallet = new Wallet(importPrivateKeyInput)
      const encryptedKey = await encryptData(importPrivateKeyInput, masterHex)

      if (burnerOwner() !== address.toLowerCase()) throw new Error('Wallet changed.')
      replaceBurner({ key: encryptedKey, address: importedWallet.address })
      writeUnlockedBurner(importPrivateKeyInput)
      readStoredVersion()

      await checkStatus()
      setShowImportPrompt(false)
      setImportPrivateKeyInput('')
    } catch (err) {
      if (isCancel(err)) return
      setErrorMsg(err.message || 'Import failed. Check private key format.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleRevokeSession = async () => {
    try {
      setIsLoading(true)
      setErrorMsg('')
      await sendSessionCall('revokeSession', [])
      forgetSocialSession(address, chainId)
      setUntil(null)
    } catch (err) {
      if (isCancel(err)) return
      console.error('Session revocation failed:', err)
      setErrorMsg(err.message || 'Revocation failed. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleRemember = async () => {
    setErrorMsg('')
    setIsLoading(true)
    try {
      if (until) {
        forgetSocialSession(address, chainId)
        setUntil(null)
        return
      }
      const session = { owner: address, chainId, burnerAddress, expiresAt }
      await ensureVaultUnlocked({ reason: 'Remembering your in-app wallet', canForget: true })
      setUntil(await rememberUnlockedBurner(session))
    } catch (err) {
      showFailure(err, 'Could not update this browser. Check site storage and unlock your wallet again.')
    } finally {
      setIsLoading(false)
    }
  }

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const busy = isLoading || isUpgrading
  const status = !address ? 'Disconnected' : checking ? 'Checking…' : statusFailed ? 'Unavailable'
    : sessionActive ? 'Active' : expired ? 'Expired' : 'Inactive'

  return (
    <div className={styles.page}>
      {/* No __container here: the settings pane is already one, and a nested container takes
          the sidebar clearance a second time and pushes this card past the pane */}
      <div className={styles.stack}>
        <div className={styles.section}>
          <div className={styles.sectionBody}>
            <div className={styles.session__row}>
              <h4 className={styles.session__title}>In-app wallet</h4>
              <button onClick={checkStatus} className={styles.btnIcon} aria-label="Refresh session status" disabled={busy || checking}>
                <ArrowsClockwiseIcon size={18} />
              </button>
            </div>
            <p className={styles.session__hint}>
              Authorize Hup to sign posts, likes and votes for up to a year. Hup covers gas for supported actions.
            </p>
            <div className={styles.session__summary}>
              <div className={styles.session__row}>
                <strong>{chainName(chainId)}</strong>
                <span role="status" className={clsx(styles.session__status, sessionActive && styles['session__status--active'])}>
                  {status}
                </span>
              </div>
              {!address && <p className={styles.session__hint}>Connect a wallet to start a session.</p>}
              {statusFailed && <p className={styles.session__hint}>Could not check the session. Refresh to try again.</p>}
              {sessionActive && (
                <p className={styles.session__hint}>Expires {formatDate(Number(expiresAt) * 1000)}</p>
              )}
              {address && (
                <button
                  className={sessionActive ? styles.btnDanger : styles.btnPrimary}
                  disabled={checking || statusFailed || busy}
                  onClick={sessionActive ? handleRevokeSession : handleAuthorizeSession}
                >
                  {sessionActive ? 'Revoke session' : 'Authorize for 1 year'}
                </button>
              )}
            </div>

            {(sessionActive || until) && (
              <div className={styles.session__trust}>
                <div className={styles.session__row}>
                  <label htmlFor="remember-social">Remember this browser</label>
                  <ToggleSwitch id="remember-social" checked={Boolean(until)} onChange={handleRemember} disabled={busy} />
                </div>
                <p className={styles.session__hint}>
                  {until ? `Remembered until ${formatDate(until)}. Turn off to forget this browser. ` : 'Skip password prompts for up to 1 year or until this session ends. '}
                  Anyone using this browser with your account can publish, edit, delete, like and vote. Only use this on a private device.
                </p>
              </div>
            )}

            {errorMsg && (
              <div className={styles.alertError} role="alert">
                <ShieldWarningIcon size={16} />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* UPGRADE TO THE KEY VAULT — only for a key made under the original vault */}
            {burnerAddress && burnerAddress !== ZERO_ADDRESS && burnerVersion === 'v1' && (
              <div className={styles.secureSetup}>
                <h5>
                  <ShieldCheckIcon size={16} /> Upgrade to your Key Vault
                </h5>
                <p>
                  Your Key Vault replaces the short PIN with a strong passphrase that is far harder to guess, even by someone holding
                  your signature. Upgrading gives this wallet a new address: Hup moves the balance on every network to it,
                  keeps your current key as a backup, and asks you to authorize the new key on this network.
                </p>
                <div className="flex justify-end">
                  <button onClick={handleUpgrade} className={styles.btnPrimary} disabled={isUpgrading || isLoading}>
                    {isUpgrading ? 'Upgrading…' : 'Upgrade'}
                  </button>
                </div>
              </div>
            )}

            {upgradeResults && upgradeResults.length > 0 && (
              <div className={styles.bgLight}>
                <p className="m-0 mb-5">
                  <strong>{isUpgrading ? 'Moving your balances…' : 'What was on your old wallet'}</strong>
                </p>
                {upgradeResults.map((result) => (
                  <p key={result.chainId} className="m-0">
                    {chainName(result.chainId)}: {SWEEP_COPY[result.status]}
                    {result.status === 'failed' && result.error ? ` (${result.error})` : ''}
                  </p>
                ))}
              </div>
            )}

            {/* VAULT LOCKED NOTICE — the Security tab is the app's only PIN entry point */}
            {needsVault && (
              <div className={styles.secureSetup}>
                <h5>
                  <KeyIcon size={16} /> Original vault locked
                </h5>
                <p>
                  This session key was made under your original vault (one signature + one PIN, shared with private
                  communities). Unlock it once and come back, or upgrade the key to your Key Vault.
                </p>
                <div className="flex justify-end">
                  <button onClick={onOpenSecurity} className={styles.btnPrimary} disabled={!onOpenSecurity}>
                    Open Security settings
                  </button>
                </div>
              </div>
            )}

            {/* IMPORT SESSION KEY PROMPT */}
            {showImportPrompt && (
              <div className={styles.secureSetup}>
                <h5>
                  <UploadSimpleIcon size={16} /> Import session key
                </h5>
                <p>Paste only a session key from another device. Hup encrypts it with your Key Vault.</p>
                <div className={styles.formGroup}>
                  <input
                    type="password"
                    aria-label="Session private key"
                    autoComplete="off"
                    placeholder="Enter Private Key (starts with 0x)"
                    value={importPrivateKeyInput}
                    onChange={(e) => setImportPrivateKeyInput(e.target.value)}
                    className={styles.formControl}
                  />
                </div>
                <div className="flex justify-end gap-1">
                  <button onClick={() => {
                    setImportPrivateKeyInput('')
                    setShowImportPrompt(false)
                  }} className={styles.btnSecondary}>
                    Cancel
                  </button>
                  <button onClick={handleImportSessionKey} className={styles.btnPrimary} disabled={busy}>
                    Encrypt & Import
                  </button>
                </div>
              </div>
            )}

            {/* REVEALED PRIVATE KEY SECTION */}
            {revealKeyMode && revealedPrivateKey && (
              <div className={styles.secureSetup}>
                <h5>{isEarlierKey ? 'Earlier key' : 'Back up session key'}</h5>
                <p>
                  <strong>CAUTION:</strong> Never share this key.{' '}
                  {isEarlierKey
                    ? 'To move what is still on it, import it into a wallet app such as MetaMask.'
                    : 'Store it securely to recover your session on other devices.'}
                </p>
                <div className={styles.keyContainer}>
                  <code>{revealedPrivateKey}</code>
                  <button onClick={() => copyToClipboard(revealedPrivateKey)} className={styles.btnIcon} title="Copy to clipboard">
                    {copied ? <CheckIcon size={16} style={{ color: 'var(--toggle-active)' }} /> : <CopyIcon size={16} />}
                  </button>
                </div>
                <div className="flex justify-end mt-15">
                  <button
                    onClick={() => {
                      setRevealKeyMode(false)
                      setRevealedPrivateKey(null)
                    }}
                    className={styles.btnSecondary}
                  >
                    Hide key
                  </button>
                </div>
              </div>
            )}

            {address && (
              <div className={styles.session__keys}>
                <h5 className={styles.session__title}>Session key</h5>
                {burnerAddress && <code className={styles.address}>{burnerAddress}</code>}
                <div className={styles.session__actions}>
                  {burnerAddress && !revealKeyMode && (
                    <button
                      onClick={() => {
                        setErrorMsg('')
                        setShowImportPrompt(false)
                        handleReveal()
                      }}
                      className={styles.btnSecondary}
                      disabled={busy}
                    >
                      Back up key
                    </button>
                  )}

                  <button
                    onClick={() => {
                      setErrorMsg('')
                      setNeedsVault(false)
                      setShowImportPrompt(true)
                    }}
                    className={styles.btnSecondary}
                    disabled={busy}
                  >
                    Import key
                  </button>
                </div>
                {burnerAddress && isKeyLocked && (
                  <button type="button" className={styles.session__forgot} onClick={askToReplace} disabled={busy}>
                    Forgot its password?
                  </button>
                )}
              </div>
            )}

            {earlierKeys.length > 0 && (
              <div className={styles.session__keys}>
                <h5 className={styles.session__title}>Earlier in-app wallets</h5>
                <p className={styles.session__hint}>Each one opens with the password you had when you used it.</p>
                <ul className={styles.session__earlier}>
                  {earlierKeys.map((stored) => (
                    <li key={stored.key} className={styles.session__row}>
                      <div className={styles.session__earlierName}>
                        <span className={styles.address}>{stored.address ?? 'Backup from an upgrade'}</span>
                        {stored.at && <span className={styles.session__hint}>Replaced {formatDate(stored.at)}</span>}
                      </div>
                      <button type="button" className={styles.btnSecondary} onClick={() => handleRevealEarlier(stored)} disabled={busy}>
                        Show key
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <ReplaceWalletDialog ref={replaceRef} onConfirm={handleReplace} />
          </div>
        </div>

        <div className={styles.prefRow}>
          <label className={styles.prefRow__text} htmlFor="batch-likes">
            Batch likes
            <span className={styles.session__hint}>Collect likes and submit them together in one action.</span>
          </label>
          <ToggleSwitch id="batch-likes" checked={isOn} onChange={handleToggleChange} />
        </div>

        <div className={styles.prefRow}>
          <div className={styles.prefRow__text}>
            <label htmlFor="gasless-actions">Gasless actions</label>
            <span className={styles.session__hint}>Use Hup’s relayer for supported actions. Turning this off may cost gas.</span>
            <Link href="/gas" className={styles.subtleLink}>
              See the gas tank
            </Link>
          </div>
          <ToggleSwitch id="gasless-actions" checked={isGaslessOn} onChange={handleGaslessToggleChange} />
        </div>
      </div>
    </div>
  )
}
