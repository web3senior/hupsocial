'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import useSWR from 'swr'
import { isAddressEqual } from 'viem'
import { ArrowClockwiseIcon, CoinsIcon, FireIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import Shimmer from '@/components/ui/Shimmer'
import { Spinner } from '@/components/Loading'
import { formatBoth } from '@/components/vaults/VaultIncoming'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { formatAmount, formatPair } from '@/lib/launchpad/format'
import { buybackVaultFactoryAddress, coinVaults, readFeeDestination, stakingVaultFactoryAddress, vaultArtifacts } from '@/lib/launchpad/feeDestination'
import { publicClient, readLaunchRecord } from '@/lib/launchpad/market'
import StakingVaultPanel from './vaults/StakingVaultPanel'
import BuybackVaultPanel from './vaults/BuybackVaultPanel'
import styles from './CoinVaults.module.scss'

const hasCode = (code) => Boolean(code && code !== '0x')

const KINDS = {
  staking: { title: 'Staking', Icon: CoinsIcon, pitch: (symbol) => `Stake ${symbol} to share its rewards` },
  buyback: { title: 'Buyback', Icon: FireIcon, pitch: (symbol) => `Buys ${symbol} and burns it` },
}

/**
 * The coin's community vaults on every chain it trades on. Their addresses are known before they
 * exist, so each chain shows its staking and buyback vault as created (with what it holds) or not
 * yet, and either opens the full vault in a dialog.
 */
export default function CoinVaults({ launch, markets }) {
  const live = LAUNCH_CHAIN_KEYS.filter((key) => markets?.[key]?.launched && markets[key]?.pair)
  const dialogRef = useRef(null)
  const [target, setTarget] = useState(null)
  const refreshers = useRef({})
  // Stable across renders, so each chain registers its refresh once
  const [registerRefresh] = useState(() => (chainKey, refresh) => { refreshers.current[chainKey] = refresh })
  if (!live.length) return null

  const open = (chainKey, kind) => {
    setTarget({ chainKey, kind })
    dialogRef.current?.open()
  }
  const network = target ? LAUNCH_CHAINS[target.chainKey] : null

  return (
    <section id="coin-vaults" className={styles.vaults} aria-labelledby="coin-vaults-title">
      <header className={styles.vaults__header}>
        <h2 id="coin-vaults-title" className={styles.vaults__title}>Vaults</h2>
        <p className={styles.vaults__lede}>
          Stake {launch.symbol} to earn rewards, or fund buybacks that burn it. Each chain has its own vaults; anyone can create one, and the creator can send trading fees to it.
        </p>
      </header>
      <div className={styles.vaults__grid}>
        {live.map((key) => (
          <ChainVaults
            key={`${launch.token}:${key}`}
            launch={launch}
            markets={markets}
            chainKey={key}
            onOpen={open}
            register={registerRefresh}
          />
        ))}
      </div>

      <NativeDialog
        ref={dialogRef}
        className={styles.dialog}
        lightDismiss
        aria-labelledby="vault-dialog-title"
        onExited={() => setTarget(null)}
      >
        <header className={styles.dialog__header}>
          <h3 id="vault-dialog-title" className={styles.dialog__title}>
            {network && <img src={network.iconUrl} alt="" width={18} height={18} />}
            {target && `${launch.symbol} ${KINDS[target.kind].title.toLowerCase()} vault · ${network.shortName}`}
          </h3>
          <button type="button" className={styles.dialog__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
            <XIcon size={16} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.dialog__body}>
          {target?.kind === 'staking' && (
            <StakingVaultPanel token={launch.token} chainKey={target.chainKey} markets={markets} onChange={() => refreshers.current[target.chainKey]?.()} />
          )}
          {target?.kind === 'buyback' && (
            <BuybackVaultPanel token={launch.token} chainKey={target.chainKey} onChange={() => refreshers.current[target.chainKey]?.()} />
          )}
        </div>
      </NativeDialog>
    </section>
  )
}

function ChainVaults({ launch, markets, chainKey: key, onOpen, register }) {
  const network = LAUNCH_CHAINS[key]
  const pair = markets[key].pair
  const coin = { symbol: launch.symbol, decimals: 18 }
  const addresses = coinVaults(key, launch.token, pair.address, launch.factory)

  const { data, error, mutate, isValidating } = useSWR(['coin-vaults', key, launch.token, addresses.staking, addresses.buyback], async () => {
    const client = publicClient(key)
    const read = (address, abi, functionName, args = []) => client.readContract({ address, abi, functionName, args })
    const [stakingCode, buybackCode, stakingFactory, buybackFactory, record] = await Promise.all([
      client.getCode({ address: addresses.staking }),
      client.getCode({ address: addresses.buyback }),
      client.getCode({ address: stakingVaultFactoryAddress() }),
      client.getCode({ address: buybackVaultFactoryAddress() }),
      readLaunchRecord(key, launch.token, launch.factory),
    ])
    const destination = record?.positionTokenId
      ? await readFeeDestination(key, launch, record.positionTokenId, pair.address).catch(() => null)
      : null
    const staking = { exists: hasCode(stakingCode), placed: hasCode(stakingFactory), address: addresses.staking }
    const buyback = { exists: hasCode(buybackCode), placed: hasCode(buybackFactory), address: addresses.buyback }
    await Promise.all([
      staking.exists && Promise.all([
        read(addresses.staking, vaultArtifacts.stakingVaultAbi, 'totalStaked'),
        read(addresses.staking, vaultArtifacts.stakingVaultAbi, 'reserved', [pair.address]),
        read(addresses.staking, vaultArtifacts.stakingVaultAbi, 'reserved', [launch.token]),
      ]).then(([total, quote, coins]) => Object.assign(staking, { total, rewards: { quote, coins } })),
      buyback.exists && Promise.all([
        read(addresses.buyback, vaultArtifacts.buybackVaultAbi, 'pending'),
        read(addresses.buyback, vaultArtifacts.buybackVaultAbi, 'burned'),
      ]).then(([[toSpend], burned]) => Object.assign(buyback, { toSpend, burned })),
    ])
    return { staking, buyback, recipient: destination?.recipient ?? null }
  }, { refreshInterval: 30_000 })
  // Lets the vault dialog refresh this chain's summary after a transaction
  useEffect(() => register(key, mutate), [register, key, mutate])

  const getsFees = (address) => Boolean(data?.recipient) && isAddressEqual(data.recipient, address)

  const summary = (kind, vault) => {
    if (!vault.placed) return { state: 'unavailable', text: `Not available on ${network.shortName} yet` }
    if (!vault.exists) return { state: 'missing', text: 'Not created yet' }
    if (kind === 'staking') {
      return {
        state: 'live',
        text: `${formatBoth(vault.rewards, pair, coin)} in rewards`,
        detail: vault.total > 0n ? `${formatAmount(vault.total)} ${launch.symbol} staked` : 'Nobody staking yet',
      }
    }
    return {
      state: 'live',
      text: `${formatPair(vault.toSpend, pair)} ready to buy`,
      detail: `${formatAmount(vault.burned)} ${launch.symbol} burned`,
    }
  }

  return (
    <article className={styles.chain} aria-label={`${network.shortName} vaults`}>
      <header className={styles.chain__header}>
        <h3 className={styles.chain__name}><img src={network.iconUrl} alt="" width={18} height={18} />{network.shortName}</h3>
        <button type="button" className={styles.chain__refresh} onClick={() => mutate()} disabled={isValidating} aria-label={`Refresh ${network.shortName} vaults`} title="Refresh">
          {isValidating ? <Spinner size={14} label="Refreshing vaults" /> : <ArrowClockwiseIcon size={14} aria-hidden="true" />}
        </button>
      </header>
      {!data ? (
        error ? (
          <p className={styles.chain__note} role="alert">
            Vaults could not be loaded. <button type="button" className={styles.chain__retry} onClick={() => mutate()}>Try again</button>
          </p>
        ) : <Shimmer className={styles.chain__loading} />
      ) : (
        ['staking', 'buyback'].map((kind) => {
          const vault = data[kind]
          const { title, Icon, pitch } = KINDS[kind]
          const info = summary(kind, vault)
          return (
            <div key={kind} className={clsx(styles.vault, styles[`vault--${info.state}`])}>
              <span className={styles.vault__icon} aria-hidden="true"><Icon size={18} /></span>
              <div className={styles.vault__text}>
                <span className={styles.vault__title}>
                  {title}
                  {getsFees(vault.address) && <span className={styles.vault__tag}>Gets creator fees</span>}
                </span>
                <strong className={styles.vault__summary}>{info.text}</strong>
                <span className={styles.vault__detail}>{info.detail ?? pitch(launch.symbol)}</span>
              </div>
              {info.state !== 'unavailable' && (
                <button
                  type="button"
                  className={clsx(styles.vault__button, info.state === 'missing' && styles['vault__button--create'])}
                  onClick={() => onOpen(key, kind)}
                >
                  {info.state === 'missing' ? 'Create' : 'Open'}
                </button>
              )}
            </div>
          )
        })
      )}
    </article>
  )
}
