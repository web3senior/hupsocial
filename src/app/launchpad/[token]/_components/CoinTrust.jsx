'use client'

import useSWR from 'swr'
import { zeroAddress } from 'viem'
import InfoHint from '@/components/ui/InfoHint'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { launchTotalSupply, artifacts } from '@/lib/launchpad/protocol'
import { publicClient } from '@/lib/launchpad/market'
import { metricUsd } from '@/lib/launchpad/metrics'
import { formatBps, formatCount } from '@/lib/launchpad/format'
import styles from './CoinTrust.module.scss'

const read = async (url) => {
  const response = await fetch(url)
  const json = await response.json()
  if (!response.ok || !json.success) throw new Error('Holder data unavailable')
  return json.data
}

export default function CoinTrust({ launch, markets }) {
  const { data, error } = useSWR(`/api/v1/launchpad/${launch.token}/holders?limit=100`, read, { refreshInterval: 60_000 })
  const { data: prices } = usePairPrices()
  const { data: locks } = useSWR(['liquidity-lock', launch.token], async () => Object.fromEntries(await Promise.all(
    launch.chains.filter((chain) => chain.status === 'launched').map(async (chain) => {
      try {
        if (!chain.positionTokenId) return [chain.chainKey, false]
        const client = publicClient(chain.chainKey)
        const locker = await client.readContract({ address: launch.factory, abi: artifacts.factoryAbi, functionName: 'locker' })
        const position = await client.readContract({ address: locker, abi: artifacts.lockerAbi, functionName: 'lockedPositions', args: [BigInt(chain.positionTokenId)] })
        return [chain.chainKey, Boolean(position[3]) && position[0].toLowerCase() === launch.creator.toLowerCase()]
      } catch {
        return [chain.chainKey, null]
      }
    }),
  )), { refreshInterval: 60_000 })
  const supply = launchTotalSupply(launch)
  const share = (amount) => formatBps(Number(BigInt(amount) * 10000n / supply))
  const top = data?.holders.slice(0, 10).reduce((sum, holder) => sum + BigInt(holder.total), 0n)
  const live = Object.values(markets ?? {}).filter((market) => market.launched)
  const tokenValue = live.length && live.every((market) => market.price != null && market.poolTokens != null) && prices?.[zeroAddress] > 0
    ? live.reduce((sum, market) => sum + Number(market.poolTokens * market.price / 10n ** 18n) / 1e18 * prices[zeroAddress], 0) : null
  return (
    <section className={styles.trust} aria-label="Ownership and liquidity">
      <h2 className={styles.trust__title}>
        Ownership & liquidity
        <InfoHint label="About these figures">
          Holder shares exclude infrastructure and use indexed balances, which may lag. Pool inventory values only the token side at spot price; it is
          not withdrawable liquidity. Locked positions are held by the launch locker, whose current implementation has no liquidity removal function.
        </InfoHint>
      </h2>
      <dl className={styles.trust__stats}>
        <div><dt>Indexed holders</dt><dd>{data ? formatCount(data.count) : error ? 'Unavailable' : 'Loading…'}</dd></div>
        <div><dt>Creator holdings</dt><dd>{data?.creatorBalance != null ? share(data.creatorBalance) : 'Unavailable'}</dd></div>
        <div><dt>Top 10 hold</dt><dd>{top == null ? 'Unavailable' : share(top)}</dd></div>
        <div><dt>Pool token value</dt><dd>{metricUsd(tokenValue)}</dd></div>
        {launch.chains.filter((chain) => chain.status === 'launched').map((chain) => (
          <div key={chain.chainKey}><dt>Liquidity · {LAUNCH_CHAINS[chain.chainKey]?.shortName ?? chain.chainKey}</dt><dd>{locks?.[chain.chainKey] === true ? 'Locked' : locks?.[chain.chainKey] === false ? 'Not verified' : 'Unavailable'}</dd></div>
        ))}
      </dl>
    </section>
  )
}
