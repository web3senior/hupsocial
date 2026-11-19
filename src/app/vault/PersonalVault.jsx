'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useConfig, useConnection } from 'wagmi'
import { getPublicClient } from 'wagmi/actions'
import useSWR from 'swr'
import useSWRInfinite from 'swr/infinite'
import clsx from 'clsx'
import { ArrowRightIcon, ArrowSquareOutIcon, CaretDownIcon, DownloadSimpleIcon, PlusIcon, VaultIcon, WalletIcon } from '@phosphor-icons/react'
import { formatUnits, isAddress, parseUnits, toHex } from 'viem'
import PageTitle from '@/components/PageTitle'
import { WalletConnectDialog } from '@/components/ConnectWallet'
import { Spinner } from '@/components/Loading'
import CopyButton from '@/components/ui/CopyButton'
import TokenIcon from '@/components/ui/TokenIcon'
import useTokenIcon from '@/hooks/useTokenIcon'
import { useClientMounted } from '@/hooks/useClientMount'
import { useVaultTransaction } from '@/hooks/useVaultTransaction'
import { approvalSignatures, factoryAbi, factoryAbiFor, historyEventsFor, normalizeProposal, proposalStatus, readToken, readVault, receiptEvent, safeAbi, safeAbiFor, simulateTransfer, transactionArgs, validAddress, vaultSetup, verifyDeployment } from '@/lib/personalVault'
import styles from './page.module.scss'
import ChainLogo from './ChainLogo'
import CreateVaultDialog from './CreateVaultDialog'
import ImportVaultDialog from './ImportVaultDialog'

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })
const short = (value) => `${value.slice(0, 6)}…${value.slice(-4)}`
const amountLabel = (value, decimals) => {
  const amount = formatUnits(value, decimals)
  return value > 0n && Number(amount) < 0.000001 ? `<${number.format(0.000001)}` : number.format(amount)
}
const errorText = (error) => error?.shortMessage || error?.message || 'The request failed.'
const urlFor = (chainId, vault, proposal) => `/vault?${new URLSearchParams({ chain: String(chainId), address: vault, ...(proposal ? { proposal: JSON.stringify(proposal) } : {}) })}`
const vaultRequest = async (url, options) => {
  const response = await fetch(url, { cache: 'no-store', ...options })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) throw new Error(json?.error || 'Vault records are unavailable. Please retry.')
  return json.data
}
const registerVault = (chainId, address) => vaultRequest('/api/v1/vaults', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chainId, address }) })

export default function PersonalVault({ deployments, initialChain, initialVault, initialProposal }) {
  const config = useConfig()
  const { address } = useConnection()
  const mounted = useClientMounted()
  const router = useRouter()
  const connectRef = useRef(null)
  const createRef = useRef(null)
  const importRef = useRef(null)
  const reviewRef = useRef(null)
  const busyRef = useRef(false)
  const { send, pending } = useVaultTransaction()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [chainId] = useState(Number(initialChain) || config.chains.find((chain) => deployments[chain.id])?.id)
  const [createChainId, setCreateChainId] = useState(null)
  const [importChainId, setImportChainId] = useState(null)
  const [token, setToken] = useState('')
  const [kind, setKind] = useState('native')
  const [proposal, setProposal] = useState(null)
  const [feedbackSection, setFeedbackSection] = useState('page')
  const chain = config.chains.find((entry) => entry.id === chainId)
  const createChain = config.chains.find((entry) => entry.id === (createChainId ?? chainId))
  const deployment = deployments[chainId]
  const availableChains = config.chains.filter((entry) => deployments[entry.id])
  const defaultModalChainId = deployment ? chainId : availableChains[0]?.id
  const vault = isAddress(initialVault) ? initialVault : null
  const client = chain ? getPublicClient(config, { chainId }) : null
  const blocked = busy || Boolean(pending)
  const myVaults = useSWRInfinite((index, previous) => {
    if (!mounted || !address || (index > 0 && previous?.nextCursor == null)) return null
    return `/api/v1/vaults?wallet=${address}&cursor=${index === 0 ? 0 : previous.nextCursor}`
  }, vaultRequest, { shouldRetryOnError: false, revalidateOnFocus: true })
  const snapshot = useSWR(client && vault && deployment ? ['personal-vault', chainId, vault] : null, () => readVault(client, vault, deployment), { refreshInterval: 15_000, shouldRetryOnError: false })
  const imported = useSWR(initialProposal && vault ? ['personal-vault-import', initialProposal, chainId, vault] : null, () => {
    if (initialProposal.length > 2500) throw new Error('Proposal link is too long.')
    return normalizeProposal(JSON.parse(initialProposal), chainId, vault)
  }, { shouldRetryOnError: false })
  const current = proposal || imported.data
  const status = useSWR(snapshot.data && current ? ['personal-vault-proposal', chainId, vault, JSON.stringify(current), snapshot.data.nonce.toString()] : null, () => proposalStatus(client, current, snapshot.data), { refreshInterval: 10_000, shouldRetryOnError: false })
  useEffect(() => {
    if (proposal) reviewRef.current?.focus()
  }, [proposal])

  const tokenAddress = token
  const tokenInfo = useSWR(snapshot.data && isAddress(tokenAddress) ? ['personal-vault-token', chainId, vault, tokenAddress] : null, () => readToken(client, tokenAddress, vault), { refreshInterval: 15_000, shouldRetryOnError: false })
  const proposalAsset = useSWR(snapshot.data && current && current.kind !== 'native' ? ['personal-vault-token', chainId, vault, current.token] : null, () => readToken(client, current.token, vault), { refreshInterval: 15_000, shouldRetryOnError: false })
  // LSP4 artwork resolves from the token itself; plain ERC20s use TokenIcon's fallback.
  const tokenLogo = useTokenIcon({ chainId, token: tokenAddress, enabled: Boolean(tokenInfo.data && isAddress(tokenAddress)) })
  const isOwner = snapshot.data?.owners.some((owner) => owner.toLowerCase() === address?.toLowerCase())
  const registration = useSWR(snapshot.data && address ? ['personal-vault-registration', address, chainId, vault, snapshot.data.nonce.toString()] : null, async () => {
    const record = await registerVault(chainId, vault)
    await myVaults.mutate().catch(() => null)
    return record
  }, { shouldRetryOnError: false, revalidateOnFocus: false })
  const approved = status.data?.approvals.filter((item) => item.approved) || []
  const mine = status.data?.approvals.find((item) => item.owner.toLowerCase() === address?.toLowerCase())

  const act = async (task, section = 'page') => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setFeedbackSection(section)
    setError('')
    setMessage('')
    try { await task() } catch (caught) { setError(errorText(caught)) } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  const copy = (text, section) => act(async () => {
    await navigator.clipboard.writeText(text)
    setMessage('Copied to clipboard.')
  }, section)
  const write = (label, functionName, args) => send({ chainId, account: address, label, address: vault, abi: safeAbi, functionName, args })
  const fresh = async () => {
    const latest = await readVault(client, vault, deployment)
    if (!latest.owners.some((owner) => owner.toLowerCase() === address?.toLowerCase())) throw new Error('Connect one of this vault’s signing wallets.')
    const checked = normalizeProposal(current, chainId, vault)
    return { latest, checked, state: await proposalStatus(client, checked, latest) }
  }

  const create = (event) => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    act(async () => {
      if (!address) throw new Error('Connect a signing wallet first.')
      const chainId = Number(fields.get('chainId'))
      const deployment = deployments[chainId]
      if (!deployment) throw new Error('Choose a supported vault network.')
      const client = getPublicClient(config, { chainId })
      const setup = vaultSetup(fields.getAll('owners').map((entry) => String(entry).trim()), Number(fields.get('threshold')), address)
      await verifyDeployment(client, deployment)
      const salt = BigInt(toHex(crypto.getRandomValues(new Uint8Array(32))))
      const args = [deployment.singleton.address, setup.initializer, salt]
      await client.simulateContract({ account: address, address: deployment.factory.address, abi: factoryAbi, functionName: 'createProxyWithNonce', args })
      const receipt = await send({ chainId, account: address, label: 'Create personal vault', address: deployment.factory.address, abi: factoryAbi, functionName: 'createProxyWithNonce', args })
      const created = receiptEvent(receipt, deployment.factory.address, factoryAbiFor(deployment), 'ProxyCreation')
      if (!created) throw new Error('Creation confirmed, but the vault address could not be read. Check the transaction before creating another vault.')
      await readVault(client, created.proxy, deployment)
      // A database outage must never turn a confirmed creation into a prompt to deploy again.
      // The opened vault page retries registration and exposes a retry action if needed.
      await registerVault(chainId, created.proxy).catch(() => null)
      createRef.current?.close()
      router.push(urlFor(chainId, created.proxy))
    })
  }

  const importVault = (event) => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    act(async () => {
      const targetChainId = Number(fields.get('chainId'))
      const targetDeployment = deployments[targetChainId]
      if (!targetDeployment) throw new Error('Choose a supported vault network.')
      const target = validAddress(String(fields.get('address')).trim())
      const targetClient = getPublicClient(config, { chainId: targetChainId })
      await readVault(targetClient, target, targetDeployment)
      await registerVault(targetChainId, target)
      await myVaults.mutate().catch(() => null)
      importRef.current?.close()
      router.push(urlFor(targetChainId, target))
    })
  }

  const propose = (event) => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    act(async () => {
      const latest = await readVault(client, vault, deployment)
      if (!latest.owners.some((owner) => owner.toLowerCase() === address?.toLowerCase())) throw new Error('Only a signing wallet can propose a transfer.')
      const selected = String(fields.get('kind'))
      const selectedToken = String(fields.get('token') || '').trim()
      const meta = selected === 'native' ? chain.nativeCurrency : await readToken(client, selectedToken, vault)
      const text = String(fields.get('amount')).trim()
      if (!/^\d+(\.\d+)?$/.test(text) || (text.split('.')[1]?.length || 0) > meta.decimals) throw new Error('Enter a positive amount within the asset’s decimal precision.')
      const units = parseUnits(text, meta.decimals)
      if (units > (selected === 'native' ? latest.balance : meta.balance)) throw new Error('The amount exceeds the vault balance.')
      const next = normalizeProposal({ version: 1, chainId, vault, nonce: latest.nonce.toString(), kind: selected, token: selectedToken, recipient: String(fields.get('recipient')).trim(), amount: units.toString() }, chainId, vault)
      await simulateTransfer(client, next)
      setProposal(next)
      setFeedbackSection('review')
      await snapshot.mutate()
    }, 'transfer')
  }

  const approve = () => act(async () => {
    const { state } = await fresh()
    if (state.approvals.some((item) => item.owner.toLowerCase() === address?.toLowerCase() && item.approved)) throw new Error('This wallet has already approved.')
    await write('Approve vault transfer', 'approveHash', [state.hash])
    await status.mutate()
    setMessage('Approval confirmed. Share the proposal link with any remaining signers.')
  }, 'review')
  const execute = () => act(async () => {
    const { latest, checked, state } = await fresh()
    const confirmed = state.approvals.filter((item) => item.approved).map((item) => item.owner)
    if (confirmed.length < latest.threshold) throw new Error('More signing wallets must approve this transfer.')
    await simulateTransfer(client, checked)
    const args = [...transactionArgs(checked), approvalSignatures(confirmed.slice(0, latest.threshold))]
    const simulation = await client.simulateContract({ account: address, address: vault, abi: safeAbi, functionName: 'execTransaction', args })
    if (!simulation.result) throw new Error('Transfer simulation failed. Nothing was sent.')
    const receipt = await write('Execute vault transfer', 'execTransaction', args)
    if (!receiptEvent(receipt, vault, safeAbiFor(deployment), 'ExecutionSuccess')) throw new Error('The vault did not report a successful execution. Check the explorer before proposing again.')
    setMessage('Transfer executed. The transaction is available in history.')
    await Promise.all([snapshot.mutate(), status.mutate(), tokenInfo.mutate(), proposalAsset.mutate()])
  }, 'review')

  const openCreate = () => {
    setError('')
    setCreateChainId(defaultModalChainId)
    createRef.current?.open()
  }
  const openImport = () => {
    setError('')
    setImportChainId(defaultModalChainId)
    importRef.current?.open()
  }
  const savedVaults = myVaults.data?.flatMap((page) => page.vaults) || []
  const explorer = chain?.blockExplorers?.default?.url
  const actionsDisabled = !mounted || !defaultModalChainId || blocked
  const feedback = (section) => feedbackSection === section && <>
    {error && <p className={styles.vault__error} role="alert">{error}</p>}
    {message && <p className={styles.vault__notice} role="status">{message}</p>}
    {blocked && <p className={styles.vault__status} role="status"><Spinner size={16} /> {pending || 'Checking vault…'}</p>}
  </>

  return (
    <>
      <PageTitle name="Vault" containerWidth="xlarge" />
      {mounted && <WalletConnectDialog ref={connectRef} />}
      {mounted && <CreateVaultDialog ref={createRef} address={address} chain={createChain} chains={availableChains} deployments={deployments} deployment={deployments[createChain?.id]} busy={blocked} pending={pending} error={error} onSubmit={create} onNetworkChange={(next) => {
        setError('')
        setCreateChainId(next)
      }} onConnect={() => {
        createRef.current?.close()
        connectRef.current?.open()
      }} />}
      {mounted && <ImportVaultDialog ref={importRef} chainId={importChainId ?? defaultModalChainId} chains={availableChains} deployments={deployments} busy={blocked} error={error} onSubmit={importVault} onNetworkChange={(next) => {
        setError('')
        setImportChainId(next)
      }} />}
      <div className={styles.vault}>
        <div className={clsx('__container', styles.vault__container)} data-width="xlarge">
          <div className={styles.vault__actions} role="group" aria-label="Vault actions" data-radio-clearance>
            <button type="button" className={clsx(styles.vault__secondary, styles.vault__iconButton)} title="Import vault" aria-label="Import vault" disabled={actionsDisabled} onClick={openImport}>
              <DownloadSimpleIcon size={20} aria-hidden="true" />
            </button>
            <button type="button" className={clsx(styles.vault__button, styles.vault__iconButton)} title="New vault" aria-label="New vault" disabled={actionsDisabled} onClick={openCreate}>
              <PlusIcon size={20} weight="bold" aria-hidden="true" />
            </button>
          </div>

          {feedback('page')}
          {!defaultModalChainId && <p role="alert" className={styles.vault__error}>Vaults are currently unavailable on the configured networks.</p>}
          {vault && !deployment && <p role="alert" className={styles.vault__error}>This vault’s network is not supported.</p>}
          {initialVault && !vault && <p role="alert" className={styles.vault__error}>Invalid vault address.</p>}

          <div className={clsx(styles.vault__layout, initialVault && styles['vault__layout--open'])}>
            <section className={clsx(styles.vault__section, styles.vault__list)} aria-labelledby="my-vaults-title">
              <h2 id="my-vaults-title" className={styles.vault__title}>My vaults</h2>
              {(!mounted || !address) ? (
                <div className={styles.vault__empty}>
                  <WalletIcon size={22} />
                  <p>Connect a signing wallet to find your saved vaults.</p>
                  <button type="button" className={styles.vault__secondary} disabled={!mounted} onClick={() => connectRef.current?.open()}>Connect wallet</button>
                </div>
              ) : <>
                {myVaults.isLoading && <Spinner size={20} label="Loading your vaults" />}
                {myVaults.error && <p className={styles.vault__error} role="alert">{errorText(myVaults.error)} <button type="button" className={styles.vault__inline} onClick={() => myVaults.mutate()}>Retry</button></p>}
                {registration.error && <div className={styles.vault__notice} role="alert"><p>Your vault exists onchain. {errorText(registration.error)}</p><button type="button" className={styles.vault__secondary} disabled={registration.isValidating} onClick={() => act(async () => {
                  await registration.mutate()
                  setMessage('Vault saved to My vaults.')
                })}>{registration.isValidating ? 'Saving…' : 'Save vault'}</button></div>}
                {myVaults.data && !savedVaults.length && (
                  <div className={styles.vault__empty}>
                    <VaultIcon size={22} />
                    <p>No saved vaults for this wallet.</p>
                  </div>
                )}
                {savedVaults.length > 0 && <ul className={styles.vault__grid}>
                  {savedVaults.map((item) => <SavedVaultCard key={`${item.chainId}-${item.address}`} item={item} active={item.chainId === chainId && item.address.toLowerCase() === vault?.toLowerCase()} />)}
                  <li>
                    <button type="button" className={styles.vault__addCard} title="New vault" aria-label="New vault" disabled={actionsDisabled} onClick={openCreate}>
                      <PlusIcon size={24} aria-hidden="true" />
                    </button>
                  </li>
                </ul>}
                {myVaults.data?.at(-1)?.nextCursor != null && <button type="button" className={styles.vault__more} disabled={myVaults.isValidating} onClick={() => myVaults.setSize(myVaults.size + 1)}>Show more</button>}
              </>}
            </section>

            {initialVault && <div className={styles.vault__detail}>
              {snapshot.isLoading && <Spinner label="Loading vault" />}
              {snapshot.error && <p className={styles.vault__error} role="alert">{errorText(snapshot.error)} <button type="button" className={styles.vault__inline} onClick={() => snapshot.mutate()}>Retry</button></p>}
              {snapshot.data && <>
                <section className={clsx(styles.vault__card, styles['vault__card--overview'])} aria-label="Vault overview">
                  <div className={styles.vault__overview}>
                    <span className={styles.vault__chain}><ChainLogo chainId={chainId} size={40} /></span>
                    <span className={styles.vault__overviewBody}>
                      <h2>{chain.name} vault</h2>
                      <span>Safe {deployment.version}</span>
                    </span>
                    <span className={styles.vault__pill}>{snapshot.data.threshold} of {snapshot.data.owners.length} signatures required</span>
                  </div>
                  <div className={styles.vault__balance} title={formatUnits(snapshot.data.balance, chain.nativeCurrency.decimals)}>
                    <span>Native balance</span>
                    <strong>{amountLabel(snapshot.data.balance, chain.nativeCurrency.decimals)} <small>{chain.nativeCurrency.symbol}</small></strong>
                  </div>
                  <div className={styles.vault__receive}>
                    <h3>Receiving address</h3>
                    <div className={styles.vault__address}>
                      <code>{vault}</code>
                      <CopyButton value={vault} title="Copy vault address" copiedTitle="Address copied" />
                      {explorer && <a href={`${explorer}/address/${vault}`} target="_blank" rel="noreferrer" title="View in explorer" aria-label="View in explorer"><ArrowSquareOutIcon size={15} /></a>}
                    </div>
                    <p className={styles.vault__hint}>Use this address for deposits and payouts on {chain.name}. LSP7 senders must allow transfers to a contract without LSP1 support.</p>
                    <div className={styles.vault__row}>
                      <button type="button" className={styles.vault__secondary} disabled={blocked} onClick={() => copy(`${window.location.origin}${urlFor(chainId, vault)}`, 'overview')}>Copy vault link</button>
                    </div>
                    {feedback('overview')}
                  </div>
                </section>

                <div className={styles.vault__split}>
                  <section className={styles.vault__card} aria-labelledby="signers-title">
                    <div className={styles.vault__cardHead}>
                      <h2 id="signers-title">Signing wallets</h2>
                      <span className={styles.vault__muted}>Nonce {snapshot.data.nonce.toString()}</span>
                    </div>
                    <ul className={styles.vault__rows}>{snapshot.data.owners.map((owner) => <li key={owner}>
                      <code title={owner}>{short(owner)}</code>
                      {owner.toLowerCase() === address?.toLowerCase() && <span className={styles.vault__tag}>You</span>}
                      <CopyButton value={owner} title="Copy signer address" copiedTitle="Address copied" size={13} className={styles.vault__rowEnd} />
                    </li>)}</ul>
                  </section>

                  <section className={styles.vault__card} aria-labelledby="transfer-title">
                    <h2 id="transfer-title">New transfer</h2>
                    {isOwner ? <form className={styles.vault__form} onSubmit={propose}>
                      <label className={styles.vault__field}>Asset<select name="kind" value={kind} onChange={(event) => setKind(event.target.value)}><option value="native">{chain.nativeCurrency.symbol} · native</option><option value="erc20">ERC20 token</option><option value="lsp7">LSP7 token</option></select></label>
                      {kind !== 'native' && <label className={styles.vault__field}>Token contract<input name="token" required pattern="0x[a-fA-F0-9]{40}" defaultValue={token} placeholder="0x…" autoCapitalize="none" spellCheck={false} /></label>}
                      <label className={styles.vault__field}>Recipient<input name="recipient" required pattern="0x[a-fA-F0-9]{40}" placeholder="0x…" autoCapitalize="none" spellCheck={false} /></label>
                      <label className={styles.vault__field}>Amount<input name="amount" required inputMode="decimal" placeholder="0.00" /></label>
                      <button className={styles.vault__button} disabled={!mounted || blocked}>Review transfer <ArrowRightIcon size={16} /></button>
                    </form> : <>
                      <p className={styles.vault__hint}>{address ? 'This wallet is not a signer. Switch to one of the signing wallets to propose or approve a transfer.' : 'Connect a signing wallet to propose or approve a transfer.'}</p>
                      <button type="button" className={styles.vault__secondary} disabled={!mounted || blocked} onClick={() => connectRef.current?.open()}>{address ? 'Choose wallet' : 'Connect wallet'}</button>
                    </>}
                    {feedback('transfer')}
                  </section>
                </div>

                {imported.error && <p role="alert" className={styles.vault__error}>Invalid proposal: {errorText(imported.error)}</p>}
                {current && <section className={clsx(styles.vault__card, styles['vault__card--review'])} aria-labelledby="review-title">
                  <div className={styles.vault__cardHead}>
                    <h2 ref={reviewRef} tabIndex={-1} id="review-title">Review and approve</h2>
                    {status.data && <span className={styles.vault__pill}>{approved.length} of {snapshot.data.threshold} approved</span>}
                  </div>
                  <dl className={styles.vault__details}>
                    <div><dt>Recipient</dt><dd><code>{current.recipient}</code></dd></div>
                    <div><dt>Asset</dt><dd>{current.kind === 'native' ? chain.nativeCurrency.symbol : <code>{current.token}</code>} · {current.kind}</dd></div>
                    <div><dt>Amount</dt><dd>{current.kind === 'native' ? `${formatUnits(BigInt(current.amount), chain.nativeCurrency.decimals)} ${chain.nativeCurrency.symbol}` : proposalAsset.data ? `${formatUnits(BigInt(current.amount), proposalAsset.data.decimals)} ${proposalAsset.data.symbol}` : `${current.amount} base units`}</dd></div>
                    <div><dt>Network</dt><dd>{chain.name} ({chainId})</dd></div>
                    <div><dt>Nonce</dt><dd>{current.nonce}</dd></div>
                    {status.data && <div><dt>Safe tx hash</dt><dd><code>{status.data.hash}</code></dd></div>}
                  </dl>
                  {status.isLoading && <Spinner size={16} label="Checking approvals" />}
                  {status.error && <p role="alert" className={styles.vault__error}>{errorText(status.error)}</p>}
                  {status.data && <ul className={styles.vault__rows}>{status.data.approvals.map((item) => <li key={item.owner}>
                    <code title={item.owner}>{short(item.owner)}</code>
                    <span className={clsx(styles.vault__tag, styles.vault__rowEnd, item.approved && styles['vault__tag--done'])}>{item.approved ? 'Approved' : 'Waiting'}</span>
                  </li>)}</ul>}
                  <p className={styles.vault__hint}>
                    Approvals are permanent. Proposals with the same nonce compete; executing one makes the others stale.
                    {current.kind === 'lsp7' && ' This LSP7 transfer allows delivery to contracts without an LSP1 receiver, so check the recipient can manage these tokens.'}
                    {current.kind === 'erc20' && ' Only standard ERC20 tokens are supported; fee-on-transfer tokens and tokens that return false are not.'}
                  </p>
                  <div className={styles.vault__row}>
                    <button type="button" className={styles.vault__secondary} disabled={blocked} onClick={() => copy(`${window.location.origin}${urlFor(chainId, vault, current)}`, 'review')}>Copy proposal link</button>
                    <span className={styles.vault__spacer} />
                    <button type="button" className={styles.vault__secondary} disabled={blocked || !isOwner || !status.data || Boolean(status.error) || mine?.approved} onClick={approve}>{mine?.approved ? 'Approved' : 'Approve'}</button>
                    <button type="button" className={styles.vault__button} disabled={blocked || !isOwner || !status.data || Boolean(status.error) || approved.length < snapshot.data.threshold} onClick={execute}>Execute transfer</button>
                  </div>
                  {feedback('review')}
                </section>}

                <details className={clsx(styles.vault__card, styles.vault__lookup)}>
                  <summary>Check token balance <CaretDownIcon size={16} /></summary>
                  <label className={styles.vault__field}>Token contract address<input value={token} onChange={(event) => setToken(event.target.value.trim())} placeholder="ERC20 or LSP7 contract address" autoCapitalize="none" spellCheck={false} /></label>
                  {token && !isAddress(token) && <p className={styles.vault__hint}>Enter a 42-character contract address starting with 0x.</p>}
                  {tokenInfo.isLoading && <Spinner size={16} label="Loading token" />}
                  {tokenInfo.error && <p role="alert" className={styles.vault__error}>{errorText(tokenInfo.error)}</p>}
                  {tokenInfo.data && <p className={styles.vault__token} role="status" title={formatUnits(tokenInfo.data.balance, tokenInfo.data.decimals)}><TokenIcon token={{ address: tokenAddress, logo: tokenLogo, symbol: tokenInfo.data.symbol }} chainId={chainId} size="md" /><span>{amountLabel(tokenInfo.data.balance, tokenInfo.data.decimals)} {tokenInfo.data.symbol}</span></p>}
                </details>

                <VaultHistory key={`${chainId}-${vault}`} client={client} vault={vault} chain={chain} deployment={deployment} nonce={snapshot.data.nonce.toString()} />
              </>}
            </div>}
          </div>

          <VaultFooter />
        </div>
      </div>
    </>
  )
}

/** Compact card in the launchpad style: network art, name and address on the left, balance on the right. */
function SavedVaultCard({ item, active }) {
  const config = useConfig()
  const chain = config.chains.find((entry) => entry.id === item.chainId)
  const balance = useSWR(chain ? ['personal-vault-native-balance', item.chainId, item.address] : null, () => getPublicClient(config, { chainId: item.chainId }).getBalance({ address: item.address }), { refreshInterval: 30_000, shouldRetryOnError: false })
  const currency = chain?.nativeCurrency
  const amount = balance.data == null || !currency ? null : formatUnits(balance.data, currency.decimals)
  const display = amount != null ? amountLabel(balance.data, currency.decimals) : '—'

  return <li className={clsx(styles.saved, active && styles['saved--active'])}>
    <Link className={styles.saved__link} href={urlFor(item.chainId, item.address)} aria-label={`Open ${chain?.name || 'network'} vault ${item.address}`} aria-current={active ? 'page' : undefined} />
    <span className={styles.saved__art}><ChainLogo chainId={item.chainId} size={30} /></span>
    <span className={styles.saved__body}>
      <span className={styles.saved__name}><strong>{chain?.name || `Network ${item.chainId}`}</strong><span>{item.threshold} of {item.signerCount}</span></span>
      <span className={styles.saved__meta}>
        <code title={item.address}>{short(item.address)}</code>
        <CopyButton value={item.address} title="Copy vault address" copiedTitle="Address copied" size={12} className={styles.saved__copy} />
      </span>
    </span>
    <span className={styles.saved__figures} title={amount != null ? `${amount} ${currency.symbol}` : undefined}>
      {balance.isLoading ? <Spinner size={14} label="Loading native balance" /> : <strong>{balance.error ? '—' : display}</strong>}
      <span>{currency?.symbol || 'Native'}</span>
    </span>
  </li>
}

function VaultHistory({ client, vault, chain, deployment, nonce }) {
  const [end, setEnd] = useState(null)
  const history = useSWR(['personal-vault-history', chain.id, vault, end?.toString(), nonce], async () => {
    const toBlock = end ?? await client.getBlockNumber()
    const fromBlock = toBlock > 1999n ? toBlock - 1999n : 0n
    const logs = await client.getLogs({ address: vault, events: historyEventsFor(deployment), fromBlock, toBlock })
    return { fromBlock, toBlock, logs: logs.sort((a, b) => a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber < b.blockNumber ? 1 : -1) }
  }, { shouldRetryOnError: false })
  const explorer = chain.blockExplorers?.default?.url
  return <section className={styles.vault__card} aria-labelledby="history-title">
    <div className={styles.vault__cardHead}>
      <h2 id="history-title">History</h2>
      {history.data && <span className={styles.vault__muted}>Blocks {history.data.fromBlock.toString()}–{history.data.toBlock.toString()}</span>}
    </div>
    {history.isLoading && <Spinner size={16} label="Loading history" />}
    {history.error && <p role="alert" className={styles.vault__error}>{errorText(history.error)} <button type="button" className={styles.vault__inline} onClick={() => history.mutate()}>Retry</button></p>}
    {history.data && <>
      {!history.data.logs.length && <p className={styles.vault__hint}>No vault activity in this block range. Token receipts are listed in the explorer.</p>}
      {history.data.logs.length > 0 && <ul className={styles.vault__rows}>{history.data.logs.map((log) => <li key={`${log.transactionHash}-${log.logIndex}`}>
        <span>{log.eventName === 'SafeReceived' ? `Received ${formatUnits(log.args.value, chain.nativeCurrency.decimals)} ${chain.nativeCurrency.symbol} from ${short(log.args.sender)}` : log.eventName === 'ExecutionSuccess' ? 'Transfer executed' : 'Execution failed'}</span>
        {explorer ? <a className={styles.vault__rowEnd} href={`${explorer}/tx/${log.transactionHash}`} target="_blank" rel="noreferrer">{short(log.transactionHash)}</a> : <code className={styles.vault__rowEnd}>{short(log.transactionHash)}</code>}
      </li>)}</ul>}
      <div className={styles.vault__row}>
        <button type="button" className={styles.vault__secondary} onClick={() => { setEnd(null); history.mutate() }}>Latest</button>
        <button type="button" className={styles.vault__secondary} disabled={history.data.fromBlock === 0n} onClick={() => setEnd(history.data.fromBlock - 1n)}>Older blocks</button>
      </div>
    </>}
  </section>
}

/** The small print: what the vault runs on, and what Hup can and cannot do. */
function VaultFooter() {
  return <footer className={styles.footer}>
    <a className={styles.footer__brand} href="https://safe.global" target="_blank" rel="noreferrer"><span className={styles.footer__logo} aria-hidden="true" />Built on Safe</a>
    <p>
      Vaults are Safe smart accounts created from Safe’s official, unmodified contracts. Hup is an independent
      interface and is not affiliated with Safe. Hup never holds your keys or funds, and cannot recover lost
      signers, reverse transfers or bypass required approvals. Onchain transactions are final.
    </p>
    <nav aria-label="Vault resources">
      <Link href="/terms">Terms</Link>
      <a href="https://docs.safe.global" target="_blank" rel="noreferrer">Safe docs</a>
      <a href="https://github.com/safe-global/safe-smart-account" target="_blank" rel="noreferrer">Contracts</a>
    </nav>
  </footer>
}
