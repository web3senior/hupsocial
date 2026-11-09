'use client'

import useSWR from 'swr'
import clsx from 'clsx'
import { formatUnits, zeroAddress } from 'viem'
import { useConnection } from 'wagmi'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { nativePair } from '@/config/launchpadStocks'
import { pairUsd } from '@/lib/launchpad/pairs'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { useSendTx } from '@/hooks/launchpad/useSendTx'
import { lockerAddress } from '@/lib/launchpad/deploy'
import { formatAmount, formatUsd, shortAddress } from '@/lib/launchpad/format'
import { publicClient } from '@/lib/launchpad/market'
import { creatorShare, readPendingFees } from '@/lib/launchpad/pendingFees'
import { artifacts, PROTOCOL_SHARE_LABEL } from '@/lib/launchpad/protocol'
import styles from './page.module.scss'

const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase()

// Multicall where the chain has one, single reads otherwise; a failed read is undefined
async function readAll(client, calls) {
  if (!calls.length) return []
  if (client.chain?.contracts?.multicall3) {
    const results = await client.multicall({ contracts: calls, allowFailure: true })
    return results.map((result) => (result.status === 'success' ? result.result : undefined))
  }
  const settled = await Promise.allSettled(calls.map((call) => client.readContract(call)))
  return settled.map((result) => (result.status === 'fulfilled' ? result.value : undefined))
}

/**
 * The protocol's share of trading fees on each chain, in the configured factory's locker: what the
 * protocol recipient can claim now, per currency, and what still waits uncollected in the pools.
 * Anyone may collect a pool; only the recipient's own wallet can claim.
 */
export default function ProtocolFeesSection({ factory, placed }) {
  const { data: stocks } = useSWR('/api/v1/launchpad/pairs', fetchData)
  const live = LAUNCH_CHAIN_KEYS.filter((key) => placed[key]?.factory)
  if (!factory) return null

  return (
    <section className={styles['launchpad-deploy__fees']} aria-labelledby="protocol-fees-title">
      <header>
        <h2 id="protocol-fees-title" className={styles['launchpad-deploy__title']}>Protocol fees</h2>
        <p className={styles['launchpad-deploy__subtitle']}>
          The protocol earns {PROTOCOL_SHARE_LABEL} of every trading fee on this factory&apos;s coins. Fees wait in each pool until someone collects them, then the protocol recipient claims them
          from the chain&apos;s locker.
        </p>
      </header>
      {live.length ? (
        <div className={styles['launchpad-deploy__chains']}>
          {live.map((key) => (
            <ChainProtocolFees key={key} chainKey={key} factory={factory} stocks={stocks} />
          ))}
        </div>
      ) : (
        <p className={styles['launchpad-deploy__note']}>No chain has the factory placed yet.</p>
      )}
    </section>
  )
}

function ChainProtocolFees({ chainKey: key, factory, stocks }) {
  const { address } = useConnection()
  const { send, pending } = useSendTx()
  const { data: prices } = usePairPrices()
  const network = LAUNCH_CHAINS[key]
  const locker = lockerAddress(factory)

  const { data, error, mutate, isValidating } = useSWR(
    stocks ? ['protocol-fees', key, factory] : null,
    async () => {
      const client = publicClient(key)
      const coins = (await fetchData(`/api/v1/launchpad?chain=${key}&limit=100`))
        .filter((coin) => same(coin.factory, factory))
        .map((coin) => ({ ...coin, positionTokenId: coin.chains.find((chain) => chain.chainKey === key)?.positionTokenId }))
      const recipient = await client.readContract({ address: locker, abi: artifacts.lockerAbi, functionName: 'protocolRecipient' })

      // Every currency the locker can owe here: the pairs buys pay in, and each coin from sells
      const currencies = [
        nativePair(key),
        ...(stocks ?? []).filter((stock) => stock.chainKey === key),
        ...coins.map((coin) => ({ address: coin.token, symbol: coin.symbol, decimals: 18, kind: 'coin' })),
      ]
      const balances = await readAll(
        client,
        currencies.map((currency) => ({ address: locker, abi: artifacts.lockerAbi, functionName: 'claimable', args: [recipient, currency.address] })),
      )
      const ready = currencies.map((currency, i) => ({ ...currency, amount: balances[i] ?? 0n })).filter((row) => row.amount > 0n)

      // The protocol's part of each pool's uncollected fees: what the creator's share leaves
      const pools = await Promise.all(
        coins
          .filter((coin) => coin.positionTokenId)
          .map(async (coin) => {
            const fees = await readPendingFees(key, coin.positionTokenId, coin.token).catch(() => null)
            if (!fees) return null
            const creator = creatorShare(fees)
            const quote = currencies.find((currency) => currency.kind !== 'coin' && same(currency.address, poolQuote(coin, key))) ?? nativePair(key)
            return { coin, quote, protocol: { quote: fees.quote - creator.quote, coins: fees.coins - creator.coins }, total: fees }
          }),
      )
      const uncollected = pools.filter((pool) => pool && (pool.total.quote > 0n || pool.total.coins > 0n))
      return { recipient, ready, uncollected, coinCount: coins.length }
    },
    { refreshInterval: 60_000 },
  )

  const busy = Boolean(pending)
  const isRecipient = same(address, data?.recipient)
  const usdOf = (row) => {
    const price = row.kind === 'coin' ? null : pairUsd(row, prices)
    return row.kind !== 'coin' && price > 0 ? Number(formatUnits(row.amount, row.decimals)) * price : 0
  }
  const readyUsd = data?.ready.reduce((sum, row) => sum + usdOf(row), 0) ?? 0

  const collectAll = async () => {
    for (const pool of data.uncollected) {
      try {
        await send({
          chainId: network.chain.id,
          label: `Collect ${pool.coin.symbol} fees on ${network.shortName}`,
          address: locker,
          abi: artifacts.lockerAbi,
          functionName: 'collect',
          args: [BigInt(pool.coin.positionTokenId)],
        })
      } catch {
        break
      }
    }
    mutate()
  }

  // One claim per currency, paid to the recipient's own wallet; stops at the first refusal
  const claimAll = async () => {
    for (const row of data.ready) {
      try {
        await send({
          chainId: network.chain.id,
          label: `Claim ${formatAmount(row.amount, { decimals: row.decimals })} ${row.symbol} on ${network.shortName}`,
          address: locker,
          abi: artifacts.lockerAbi,
          functionName: 'claim',
          args: [row.address, address],
        })
      } catch {
        break
      }
    }
    mutate()
  }

  return (
    <section className={styles['launchpad-deploy__card']} style={{ '--chain-color': network.primaryColor }} aria-label={`Protocol fees on ${network.name}`}>
      <div className={styles['launchpad-deploy__card-header']}>
        <h3 className={styles['launchpad-deploy__card-title']}>
          <img src={network.iconUrl} alt="" width={22} height={22} />
          {network.name}
        </h3>
        <button
          type="button"
          className={clsx(styles['launchpad-deploy__button'], styles['launchpad-deploy__button--secondary'], styles['launchpad-deploy__button--icon'])}
          onClick={() => mutate()}
          disabled={isValidating || busy}
          aria-label={`Refresh ${network.shortName} protocol fees`}
        >
          {isValidating ? <Spinner size={14} label="Refreshing" /> : <ArrowClockwiseIcon size={14} aria-hidden="true" />}
        </button>
      </div>

      {!data ? (
        error ? (
          <p className={clsx(styles['launchpad-deploy__note'], styles['launchpad-deploy__note--error'])}>{error.shortMessage || error.message}</p>
        ) : (
          <Spinner size={18} label="Loading protocol fees" />
        )
      ) : (
        <>
          <p className={styles['launchpad-deploy__note']}>
            Recipient{' '}
            <a href={`${network.explorer}/address/${data.recipient}`} target="_blank" rel="noopener noreferrer">
              <code>{shortAddress(data.recipient, 6)}</code>
            </a>
            {isRecipient ? ' · your wallet' : ''} · {data.coinCount} coin{data.coinCount === 1 ? '' : 's'}
          </p>

          <div className={styles['launchpad-deploy__fee-group']}>
            <span className={styles['launchpad-deploy__label']}>
              Ready to claim{readyUsd > 0 ? ` · ≈ ${formatUsd(readyUsd)}` : ''}
            </span>
            {data.ready.length ? (
              <ul className={styles['launchpad-deploy__fee-list']}>
                {data.ready.map((row) => (
                  <li key={row.address} className={styles['launchpad-deploy__fee-row']}>
                    <span>{row.symbol}</span>
                    <strong>{formatAmount(row.amount, { decimals: row.decimals })}</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles['launchpad-deploy__note']}>Nothing credited yet.</p>
            )}
          </div>

          <div className={styles['launchpad-deploy__fee-group']}>
            <span className={styles['launchpad-deploy__label']}>Uncollected in pools</span>
            {data.uncollected.length ? (
              <ul className={styles['launchpad-deploy__fee-list']}>
                {data.uncollected.map((pool) => (
                  <li key={pool.coin.token} className={styles['launchpad-deploy__fee-row']}>
                    <span>{pool.coin.symbol}</span>
                    <strong>
                      {[
                        pool.protocol.quote > 0n && `${formatAmount(pool.protocol.quote, { decimals: pool.quote.decimals })} ${pool.quote.symbol}`,
                        pool.protocol.coins > 0n && `${formatAmount(pool.protocol.coins)} ${pool.coin.symbol}`,
                      ]
                        .filter(Boolean)
                        .join(' + ') || 'dust'}
                    </strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles['launchpad-deploy__note']}>Every pool is collected.</p>
            )}
          </div>

          {!isRecipient && data.ready.length > 0 && (
            <p className={clsx(styles['launchpad-deploy__note'], styles['launchpad-deploy__note--warning'])}>
              {address ? 'Only the protocol recipient can claim: switch to that wallet.' : 'Connect the protocol recipient wallet to claim.'}
            </p>
          )}
          {pending && <p className={styles['launchpad-deploy__note']} role="status">{pending}</p>}

          <div className={clsx(styles['launchpad-deploy__actions'], styles['launchpad-deploy__actions--end'])}>
            <button
              type="button"
              className={clsx(styles['launchpad-deploy__button'], styles['launchpad-deploy__button--secondary'])}
              disabled={busy || !address || !data.uncollected.length}
              onClick={collectAll}
            >
              Collect {data.uncollected.length || ''} pool{data.uncollected.length === 1 ? '' : 's'}
            </button>
            <button type="button" className={styles['launchpad-deploy__button']} disabled={busy || !isRecipient || !data.ready.length} onClick={claimAll}>
              Claim{data.ready.length > 1 ? ` (${data.ready.length} txs)` : ''}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

// The pair a coin trades against on this chain, from its stored params (ETH when it has none)
function poolQuote(coin, key) {
  const params = coin.params
  if (!params?.quotes) return zeroAddress
  const i = params.chainSelectors.findIndex((item) => String(item) === String(LAUNCH_CHAINS[key].selector))
  return i < 0 ? zeroAddress : params.quotes[i]
}
