'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { erc20Abi, formatUnits, isAddressEqual, zeroAddress } from 'viem'
import Shimmer from '@/components/ui/Shimmer'
import SegmentedControl from '@/components/ui/SegmentedControl'
import TextField from '@/components/ui/TextField'
import VaultFunding from '@/components/vaults/VaultFunding'
import VaultFeeStatus from '@/components/vaults/VaultFeeStatus'
import VaultDetails from '@/components/vaults/VaultDetails'
import VaultIncoming, { formatBoth } from '@/components/vaults/VaultIncoming'
import vaultStyles from '@/components/vaults/VaultShell.module.scss'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { openConnect } from '@/lib/connectDialog'
import { parseVaultAmount } from '@/lib/vaultToken'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { VAULT_DEFAULTS } from '@/config/vaults'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { useNow } from '@/hooks/launchpad/useNow'
import { useSendTx } from '@/hooks/launchpad/useSendTx'
import { useVaultCoin } from '@/hooks/useVaultCoin'
import { formatAmount } from '@/lib/launchpad/format'
import { coinVaults, readFeeDestination, stakingVaultFactoryAddress, vaultArtifacts } from '@/lib/launchpad/feeDestination'
import { creatorShare, readPendingFees } from '@/lib/launchpad/pendingFees'
import { publicClient } from '@/lib/launchpad/market'
import { artifacts } from '@/lib/launchpad/protocol'

const YEAR = 365 * 24 * 3600
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const DAYS = Math.round(VAULT_DEFAULTS.rewardPeriodSeconds / 86_400)
const ZERO = { quote: 0n, coins: 0n }
const hasAny = (amounts) => Boolean(amounts) && (amounts.quote > 0n || amounts.coins > 0n)
const positive = (value) => (value > 0n ? value : 0n)
const endsIn = (seconds) => (seconds >= 86_400 ? relative.format(Math.round(seconds / 86_400), 'day') : relative.format(Math.max(1, Math.round(seconds / 3600)), 'hour'))

/**
 * One coin's staking vault on one chain: what it holds, fees on their way in, the wallet's stake,
 * and direct funding. Creates the vault when it does not exist yet. `onChange` runs after any
 * transaction, so the coin page's summary refreshes too.
 */
export default function StakingVaultPanel({ token: rawToken, chainKey: rawChain, markets, onChange }) {
  const { address } = useEvmWallet()
  const { send, pending } = useSendTx()
  const now = useNow()
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState('stake')
  const [working, setWorking] = useState(null)
  const { token, launch, coin, isLoading, chainKey, pair, positionTokenId, error, retry } = useVaultCoin(rawToken, rawChain)
  const vault = token && coin && pair ? coinVaults(chainKey, token, pair.address, launch?.factory).staking : null

  const { data, error: vaultError, mutate } = useSWR(vault ? ['staking-vault', chainKey, vault, address] : null, async () => {
    const client = publicClient(chainKey)
    const read = (target, abi, functionName, args = []) => client.readContract({ address: target, abi, functionName, args })
    const [code, factoryCode, destination] = await Promise.all([
      client.getCode({ address: vault }),
      client.getCode({ address: stakingVaultFactoryAddress() }),
      positionTokenId != null ? readFeeDestination(chainKey, launch, positionTokenId, pair.address).catch(() => null) : null,
    ])
    const exists = Boolean(code && code !== '0x')
    const routesHere = Boolean(destination) && isAddressEqual(destination.recipient, vault)
    const [owedQuote, owedCoins, poolFees] = await Promise.all([
      destination ? read(destination.locker, artifacts.lockerAbi, 'claimable', [vault, pair.address]) : 0n,
      destination ? read(destination.locker, artifacts.lockerAbi, 'claimable', [vault, token]) : 0n,
      // Only the creator's share lands here, and only while this vault is the recipient
      routesHere ? readPendingFees(chainKey, positionTokenId, token).then(creatorShare).catch(() => null) : null,
    ])
    const base = { exists, destination, routesHere, owed: { quote: owedQuote, coins: owedCoins }, pool: poolFees ?? ZERO }
    if (!exists) return { ...base, factoryPlaced: Boolean(factoryCode && factoryCode !== '0x') }
    const abi = vaultArtifacts.stakingVaultAbi
    const [total, streamQuote, streamCoins, reservedQuote, reservedCoins, heldQuote, heldCoins, mine, earnedQuote, earnedCoins, wallet] = await Promise.all([
      read(vault, abi, 'totalStaked'),
      read(vault, abi, 'streams', [pair.address]),
      read(vault, abi, 'streams', [token]),
      read(vault, abi, 'reserved', [pair.address]),
      read(vault, abi, 'reserved', [token]),
      pair.address === zeroAddress ? client.getBalance({ address: vault }) : read(pair.address, erc20Abi, 'balanceOf', [vault]),
      read(token, erc20Abi, 'balanceOf', [vault]),
      address ? read(vault, abi, 'stakedOf', [address]) : 0n,
      address ? read(vault, abi, 'earned', [pair.address, address]) : 0n,
      address ? read(vault, abi, 'earned', [token, address]) : 0n,
      address ? read(token, erc20Abi, 'balanceOf', [address]) : 0n,
    ])
    return {
      ...base,
      factoryPlaced: true,
      total,
      stream: streamQuote,
      periodFinish: Math.max(Number(streamQuote[3]), Number(streamCoins[3])),
      // Everything the vault owes stakers, paid out or still streaming
      rewards: { quote: reservedQuote, coins: reservedCoins },
      // Sent to the vault but not noticed by sync yet; staked principal is never a reward
      unsynced: { quote: positive(heldQuote - reservedQuote), coins: positive(heldCoins - reservedCoins - total) },
      mine,
      earned: { quote: earnedQuote, coins: earnedCoins },
      wallet,
    }
  }, { refreshInterval: 20_000, shouldRetryOnError: false })

  const network = chainKey ? LAUNCH_CHAINS[chainKey] : null
  const chainId = network?.chain.id
  const done = () => Promise.all([mutate(), onChange?.()])
  const parsed = coin ? parseVaultAmount(amount, coin.decimals) : null
  const busy = Boolean(pending) || Boolean(working)
  const connect = () => openConnect()

  const create = () =>
    send({
      chainId,
      label: `Create the ${coin.symbol} staking vault`,
      address: stakingVaultFactoryAddress(),
      abi: vaultArtifacts.stakingVaultFactoryAbi,
      functionName: 'create',
      args: [token, VAULT_DEFAULTS.rewardPeriodSeconds, [pair.address, token]],
    })
      .then(done)
      .catch(() => {})

  // Collect what is in the pool, push what the locker owes, then let the vault count it all.
  // Steps with nothing to move are skipped.
  const bringIn = async () => {
    setWorking('Bringing fees in')
    const locker = data.destination?.locker
    const lockerTx = (label, functionName, args) => send({ chainId, label, address: locker, abi: artifacts.lockerAbi, functionName, args })
    try {
      if (hasAny(data.pool)) await lockerTx('Collect the coin’s fees', 'collect', [BigInt(positionTokenId)])
      if (locker) {
        const client = publicClient(chainKey)
        const owed = await Promise.all([pair.address, token].map((currency) => client.readContract({ address: locker, abi: artifacts.lockerAbi, functionName: 'claimable', args: [vault, currency] })))
        if (owed[0] > 0n) await lockerTx(`Send ${pair.symbol} fees to the vault`, 'claimFor', [vault, pair.address])
        if (owed[1] > 0n) await lockerTx(`Send ${coin.symbol} fees to the vault`, 'claimFor', [vault, token])
      }
      await send({ chainId, label: 'Add them to staking rewards', address: vault, abi: vaultArtifacts.stakingVaultAbi, functionName: 'sync' })
    } catch {
      // Each step toasts its own failure
    } finally {
      setWorking(null)
      done()
    }
  }

  const stake = async () => {
    if (!parsed) return
    let allowance
    try {
      allowance = await publicClient(chainKey).readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [address, vault] })
    } catch (failure) {
      toast(failure.shortMessage || 'Could not read the token allowance. Try again.', 'error')
      return
    }
    try {
      if (allowance < parsed) await send({ chainId, label: 'Allow the vault this amount', address: token, abi: erc20Abi, functionName: 'approve', args: [vault, parsed] })
      await send({ chainId, label: `Stake ${coin.symbol}`, address: vault, abi: vaultArtifacts.stakingVaultAbi, functionName: 'stake', args: [parsed] })
      setAmount('')
      await done()
    } catch {
      // useSendTx reports transaction failures and preserves the entered amount for retry.
    }
  }

  const call = (label, functionName, args = []) =>
    send({ chainId, label, address: vault, abi: vaultArtifacts.stakingVaultAbi, functionName, args })
      .then(() => { setAmount(''); return done() })
      .catch(() => {})

  if (error || vaultError) {
    return (
      <p className={vaultStyles.card__note} role="alert">
        {error || vaultError?.shortMessage || vaultError?.message}{' '}
        <button type="button" className={vaultStyles.card__inlineButton} onClick={() => (error ? retry() : mutate()).catch(() => {})}>Retry</button>
      </p>
    )
  }
  if (isLoading || !data || !coin || !pair) return <Shimmer className={vaultStyles.skeleton} />

  // A yearly rate at today's stream and price, in the pair, against the coins staked
  const market = markets?.[chainKey]
  const streaming = data.exists && data.periodFinish > now
  const apr = streaming && data.total > 0n && market?.pairPrice
    ? Number((data.stream[0] * BigInt(YEAR)) / 10n ** 27n) / Number((data.total * market.pairPrice * 10n ** BigInt(pair.decimals)) / 10n ** 36n)
    : null

  const rewardsNote = !data.exists ? null
    : !hasAny(data.rewards) ? 'Empty for now. Creator fees and contributions fill it.'
    : data.total === 0n ? `Nobody is staking yet. The first staker starts a fresh ${DAYS}-day payout of all of it.`
    : streaming ? `Paying out to stakers · ends ${endsIn(data.periodFinish - now)}`
    : `Payout finished. New rewards start a fresh ${DAYS}-day payout.`

  const limit = mode === 'stake' ? data.wallet ?? 0n : data.mine ?? 0n
  const share = data.total > 0n && data.mine > 0n ? Number((data.mine * 10_000n) / data.total) / 10_000 : null
  const supported = Boolean(launch) && positionTokenId != null

  return (
    <div className={vaultStyles.panel}>
      <section className={vaultStyles.card} aria-label="Vault">
        <VaultFeeStatus destination={data.destination} vault={vault} supported={supported} />
        {!data.exists ? (
          <>
            <p className={vaultStyles.card__note}>
              This vault hasn&rsquo;t been created yet. Create it once, then anyone can stake {coin.symbol} and send it rewards.
              {hasAny(data.owed) && ` ${formatBoth(data.owed, pair, coin)} of creator fees is already waiting for it.`}
            </p>
            {data.factoryPlaced ? (
              <button type="button" className={vaultStyles.card__button} disabled={busy} onClick={address ? create : connect}>
                {pending?.startsWith('Create') ? <Spinner size={16} color="currentColor" label={pending} /> : address ? 'Create the vault' : 'Connect a wallet to create it'}
              </button>
            ) : (
              <p className={vaultStyles.card__note}>Staking vaults are not available on {network.name} yet.</p>
            )}
          </>
        ) : (
          <>
            <div className={vaultStyles.card__tiles}>
              <div className={vaultStyles.card__tile}>
                <span className={vaultStyles.card__label}>Rewards in the vault</span>
                <strong>{formatBoth(data.rewards, pair, coin)}</strong>
                <span>{rewardsNote}</span>
              </div>
              <div className={vaultStyles.card__tile}>
                <span className={vaultStyles.card__label}>Total staked</span>
                <strong>{formatAmount(data.total, coin)} {coin.symbol}</strong>
                <span>{apr != null ? `≈ ${percent.format(apr)} a year at today’s rate` : data.total === 0n ? 'Be the first staker' : 'Shared by everyone staking'}</span>
              </div>
            </div>
            <VaultIncoming
              rows={[
                { label: 'Creator fees in the pool', amounts: data.pool },
                { label: 'Credited to this vault', amounts: data.owed },
                { label: 'Sent here, not counted yet', amounts: data.unsynced ?? ZERO },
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
          </>
        )}
        <VaultDetails vault={vault} network={network} destination={data.destination} supported={supported} />
      </section>

      {data.exists && (
        <section className={vaultStyles.card} aria-label="Your stake">
          <h3 className={vaultStyles.card__title}>Your stake</h3>
          {!address ? (
            <button type="button" className={vaultStyles.card__button} onClick={connect}>Connect a wallet to stake</button>
          ) : (
            <>
              <dl className={vaultStyles.card__stats}>
                <div>
                  <dt>Staked</dt>
                  <dd>{formatAmount(data.mine, coin)} {coin.symbol}{share != null && ` · ${percent.format(share)} of the vault`}</dd>
                </div>
                <div>
                  <dt>Rewards earned</dt>
                  <dd>{formatBoth(data.earned, pair, coin)}</dd>
                </div>
              </dl>
              {hasAny(data.earned) && (
                <button type="button" className={vaultStyles.card__button} disabled={busy} onClick={() => call('Claim staking rewards', 'claim')}>
                  Claim {formatBoth(data.earned, pair, coin)}
                </button>
              )}
              <SegmentedControl
                as="tabs"
                fullWidth
                label="Stake or unstake"
                value={mode}
                onChange={(next) => { setMode(next); setAmount('') }}
                options={[{ value: 'stake', label: 'Stake' }, { value: 'unstake', label: 'Unstake' }]}
              />
              <TextField
                label={mode === 'stake' ? `${coin.symbol} to stake` : `${coin.symbol} to unstake`}
                value={amount}
                inputMode="decimal"
                placeholder="0"
                hint={mode === 'stake' ? `You hold ${formatAmount(data.wallet, coin)} ${coin.symbol}` : `You have ${formatAmount(data.mine, coin)} ${coin.symbol} staked`}
                error={amount && !parsed ? 'Not an amount' : parsed > limit ? (mode === 'stake' ? 'More than you hold' : 'More than you staked') : null}
                trailing={(
                  <button type="button" className={vaultStyles.card__max} disabled={limit === 0n} onClick={() => setAmount(formatUnits(limit, coin.decimals))}>
                    Max
                  </button>
                )}
                onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ''))}
              />
              <button
                type="button"
                className={vaultStyles.card__button}
                disabled={!parsed || parsed > limit || busy}
                onClick={mode === 'stake' ? stake : () => call(`Unstake ${coin.symbol}`, 'unstake', [parsed])}
              >
                {mode === 'stake' ? 'Stake' : 'Unstake'}{parsed ? ` ${formatAmount(parsed, coin)} ${coin.symbol}` : ''}
              </button>
              <p className={vaultStyles.card__note}>
                {mode === 'stake' ? 'You start earning right away and can unstake any time.' : 'Rewards you have earned stay claimable after you unstake.'}
              </p>
            </>
          )}
        </section>
      )}

      {data.exists && <VaultFunding key={`${chainKey}-${vault}`} vault={vault} chainKey={chainKey} network={network} coin={coin} pair={pair} address={address} send={send} pending={pending} staking abi={vaultArtifacts.stakingVaultAbi} onDone={done} />}
    </div>
  )
}
