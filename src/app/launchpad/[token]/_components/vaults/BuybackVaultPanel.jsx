'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { isAddressEqual } from 'viem'
import Shimmer from '@/components/ui/Shimmer'
import VaultFunding from '@/components/vaults/VaultFunding'
import VaultFeeStatus from '@/components/vaults/VaultFeeStatus'
import VaultDetails from '@/components/vaults/VaultDetails'
import VaultIncoming, { formatBoth } from '@/components/vaults/VaultIncoming'
import vaultStyles from '@/components/vaults/VaultShell.module.scss'
import { Spinner } from '@/components/Loading'
import { openConnect } from '@/lib/connectDialog'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { buybackVaultAddress } from '@/lib/vaults'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { useSendTx } from '@/hooks/launchpad/useSendTx'
import { useVaultCoin } from '@/hooks/useVaultCoin'
import { formatAmount, formatBps, formatPair, formatWait, shortAddress } from '@/lib/launchpad/format'
import { buybackVaultFactoryAddress, readFeeDestination, vaultArtifacts } from '@/lib/launchpad/feeDestination'
import { creatorShare, readPendingFees } from '@/lib/launchpad/pendingFees'
import { publicClient } from '@/lib/launchpad/market'
import { artifacts } from '@/lib/launchpad/protocol'

const ZERO = { quote: 0n, coins: 0n }
const hasAny = (amounts) => Boolean(amounts) && (amounts.quote > 0n || amounts.coins > 0n)

/**
 * One coin's buyback vault on one chain: what it can spend, what it burned, fees on their way in,
 * and running a buyback. Creates the vault when it does not exist yet. `onChange` runs after any
 * transaction, so the coin page's summary refreshes too.
 */
export default function BuybackVaultPanel({ token: rawToken, chainKey: rawChain, onChange }) {
  const { address } = useEvmWallet()
  const { send, pending } = useSendTx()
  const [working, setWorking] = useState(null)
  const { token, launch, coin, isLoading, chainKey, pair, positionTokenId, error, retry, key, maxImpactBps, poolError } = useVaultCoin(rawToken, rawChain, {}, true)
  const vault = token && coin && key ? buybackVaultAddress(LAUNCH_CHAINS[chainKey].poolManager, key, token, { maxImpactBps }) : null

  const { data, error: vaultError, mutate } = useSWR(vault ? ['buyback-vault', chainKey, vault] : null, async () => {
    const client = publicClient(chainKey)
    const [code, factoryCode, destination] = await Promise.all([
      client.getCode({ address: vault }),
      client.getCode({ address: buybackVaultFactoryAddress() }),
      positionTokenId != null ? readFeeDestination(chainKey, launch, positionTokenId, pair.address).catch(() => null) : null,
    ])
    const exists = Boolean(code && code !== '0x')
    const routesHere = Boolean(destination) && isAddressEqual(destination.recipient, vault)
    const owedOf = (currency) => client.readContract({ address: destination.locker, abi: artifacts.lockerAbi, functionName: 'claimable', args: [vault, currency] })
    const [owedQuote, owedCoins, poolFees] = await Promise.all([
      destination ? owedOf(pair.address) : 0n,
      destination ? owedOf(token) : 0n,
      routesHere ? readPendingFees(chainKey, positionTokenId, token).then(creatorShare).catch(() => null) : null,
    ])
    const base = { exists, destination, routesHere, owed: { quote: owedQuote, coins: owedCoins }, pool: poolFees ?? ZERO }
    if (!exists) return { ...base, factoryPlaced: Boolean(factoryCode && factoryCode !== '0x') }
    const abi = vaultArtifacts.buybackVaultAbi
    const [[toSpend, toBurn], burned, lastRunTime, runInterval, block] = await Promise.all([
      client.readContract({ address: vault, abi, functionName: 'pending' }),
      client.readContract({ address: vault, abi, functionName: 'burned' }),
      client.readContract({ address: vault, abi, functionName: 'lastRunTime' }),
      client.readContract({ address: vault, abi, functionName: 'RUN_INTERVAL' }),
      client.getBlock(),
    ])
    // Runs are RUN_INTERVAL apart by the chain's own clock, so the wait is measured against it
    const wait = Number(lastRunTime + runInterval - block.timestamp)
    return { ...base, factoryPlaced: true, toSpend, toBurn, burned, wait: wait > 0 ? wait : 0 }
  }, { refreshInterval: 20_000, shouldRetryOnError: false })

  const network = chainKey ? LAUNCH_CHAINS[chainKey] : null
  const chainId = network?.chain.id
  const done = () => Promise.all([mutate(), onChange?.()])
  const busy = Boolean(pending) || Boolean(working)
  const connect = () => openConnect()

  const create = () =>
    send({
      chainId,
      label: `Create the ${coin.symbol} buyback vault`,
      address: buybackVaultFactoryAddress(),
      abi: vaultArtifacts.buybackVaultFactoryAbi,
      functionName: 'create',
      args: [network.poolManager, key, token, maxImpactBps],
    })
      .then(done)
      .catch(() => {})

  // Collect what is in the pool and push what the locker owes; steps with nothing to move are skipped
  const bringIn = async () => {
    setWorking('Bringing fees in')
    const locker = data.destination.locker
    const tx = (label, functionName, args) => send({ chainId, label, address: locker, abi: artifacts.lockerAbi, functionName, args })
    try {
      if (hasAny(data.pool)) await tx('Collect the coin’s fees', 'collect', [BigInt(positionTokenId)])
      const owed = await Promise.all([pair.address, token].map((currency) => publicClient(chainKey).readContract({ address: locker, abi: artifacts.lockerAbi, functionName: 'claimable', args: [vault, currency] })))
      if (owed[0] > 0n) await tx(`Send ${pair.symbol} fees to the vault`, 'claimFor', [vault, pair.address])
      if (owed[1] > 0n) await tx(`Send ${coin.symbol} fees to the vault`, 'claimFor', [vault, token])
    } catch {
      // Each step toasts its own failure
    } finally {
      setWorking(null)
      done()
    }
  }

  const run = () =>
    send({ chainId, label: `Buy back and burn ${coin.symbol}`, address: vault, abi: vaultArtifacts.buybackVaultAbi, functionName: 'execute' })
      .then(done)
      .catch(() => {})

  const retryButton = (onClick) => <button type="button" className={vaultStyles.card__inlineButton} onClick={() => onClick().catch(() => {})}>Retry</button>
  if (error || vaultError) {
    return <p className={vaultStyles.card__note} role="alert">{error || vaultError?.shortMessage || vaultError?.message} {retryButton(error ? retry : mutate)}</p>
  }
  if (!isLoading && coin && !key) {
    return <p className={vaultStyles.card__note} role="alert">{poolError} {retryButton(retry)}</p>
  }
  if (isLoading || !data || !coin || !pair) return <Shimmer className={vaultStyles.skeleton} />

  const hasWork = data.exists && (data.toSpend > 0n || data.toBurn > 0n)
  const waiting = hasWork && data.wait > 0
  const canRun = hasWork && !waiting && !(poolError && data.toSpend > 0n)
  const runLabel = !data.exists ? null
    : waiting ? `Next run ${formatWait(data.wait)}`
    : data.toSpend > 0n ? `Buy back with ${formatPair(data.toSpend, pair)}`
    : data.toBurn > 0n ? `Burn ${formatAmount(data.toBurn, coin)} ${coin.symbol}`
    : 'Nothing to buy back yet'
  const supported = Boolean(launch) && positionTokenId != null

  return (
    <div className={vaultStyles.panel}>
      <section className={vaultStyles.card} aria-label="Vault">
        <VaultFeeStatus destination={data.destination} vault={vault} supported={supported} />
        {poolError && <p className={vaultStyles.card__note} role="alert">{poolError} Creating the vault and buying are unavailable until the pool check passes. {retryButton(retry)}</p>}

        {!data.exists ? (
          <>
            <p className={vaultStyles.card__note}>
              This vault hasn&rsquo;t been created yet. Create it once, then anyone can fund it and run buybacks of {coin.symbol}.
              {hasAny(data.owed) && ` ${formatBoth(data.owed, pair, coin)} of creator fees is already waiting for it.`}
            </p>
            {data.factoryPlaced ? (
              <button type="button" className={vaultStyles.card__button} disabled={busy || Boolean(poolError)} onClick={address ? create : connect}>
                {pending?.startsWith('Create') ? <Spinner size={16} color="currentColor" label={pending} /> : address ? 'Create the vault' : 'Connect a wallet to create it'}
              </button>
            ) : (
              <p className={vaultStyles.card__note}>Buyback vaults are not available on {network.name} yet.</p>
            )}
          </>
        ) : (
          <>
            <div className={vaultStyles.card__tiles}>
              <div className={vaultStyles.card__tile}>
                <span className={vaultStyles.card__label}>Ready to buy with</span>
                <strong>{formatPair(data.toSpend, pair)}</strong>
                <span>{data.toSpend > 0n ? 'Spent on the next buyback' : 'Empty for now. Creator fees and contributions fill it.'}</span>
              </div>
              <div className={vaultStyles.card__tile}>
                <span className={vaultStyles.card__label}>Burned so far</span>
                <strong>{formatAmount(data.burned, coin)} {coin.symbol}</strong>
                <span>{data.toBurn > 0n ? `+ ${formatAmount(data.toBurn, coin)} ${coin.symbol} burns on the next run` : 'Sent to the dead address'}</span>
              </div>
            </div>

            <VaultIncoming
              rows={[
                { label: 'Creator fees in the pool', amounts: data.pool },
                { label: 'Credited to this vault', amounts: data.owed },
              ]}
              pair={pair}
              coin={coin}
              actionLabel="Bring in"
              idleNote={data.routesHere ? 'No new creator fees waiting right now.' : null}
              address={address}
              busy={busy}
              working={working}
              onBringIn={bringIn}
              onConnect={connect}
            />

            <button type="button" className={vaultStyles.card__button} disabled={busy || Boolean(address && !canRun)} onClick={address ? run : connect}>
              {pending?.startsWith('Buy back') ? <Spinner size={16} color="currentColor" label={pending} /> : address ? runLabel : 'Connect a wallet to run a buyback'}
            </button>
            <p className={vaultStyles.card__note}>
              Anyone can run it, once every two minutes. Each run moves the price at most {formatBps(maxImpactBps)}; anything left over waits for the next run. Bought {coin.symbol} goes to the dead address, which does not change the reported total supply.
            </p>
          </>
        )}

        <VaultDetails vault={vault} network={network} destination={data.destination} supported={supported}>
          <div><dt>Max price impact per run</dt><dd>{formatBps(maxImpactBps)}</dd></div>
          <div><dt>Pool fee</dt><dd>{formatBps(key.fee / 100)}</dd></div>
          <div><dt>Tick spacing</dt><dd>{key.tickSpacing}</dd></div>
          <div><dt>Pool hook</dt><dd title={key.hooks}>{shortAddress(key.hooks, 6)}</dd></div>
        </VaultDetails>
      </section>
      {data.exists && <VaultFunding key={`${chainKey}-${vault}`} vault={vault} chainKey={chainKey} network={network} coin={coin} pair={pair} address={address} send={send} pending={pending} abi={vaultArtifacts.buybackVaultAbi} onDone={done} />}
    </div>
  )
}
