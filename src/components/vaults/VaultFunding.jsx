'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { erc20Abi, zeroAddress } from 'viem'
import { Spinner } from '@/components/Loading'
import TextField from '@/components/ui/TextField'
import { publicClient } from '@/lib/launchpad/market'
import { formatPair } from '@/lib/launchpad/format'
import { parseVaultAmount } from '@/lib/vaultToken'
import styles from './VaultShell.module.scss'

export default function VaultFunding({ vault, chainKey, network, coin, pair, address, send, pending, staking = false, abi, onDone }) {
  const [currency, setCurrency] = useState(pair.address)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const asset = currency === coin.address ? coin : pair
  const parsed = parseVaultAmount(amount, asset.decimals)
  const { data: balance, mutate } = useSWR(address ? ['vault-funding-balance', chainKey, address, asset.address] : null, () => {
    const client = publicClient(chainKey)
    return asset.address === zeroAddress ? client.getBalance({ address }) : client.readContract({ address: asset.address, abi: erc20Abi, functionName: 'balanceOf', args: [address] })
  })
  const fund = async () => {
    if (!parsed || busy) return
    setBusy(true)
    try {
      if (asset.address === zeroAddress) await send({ chainId: network.chain.id, label: 'Fund the vault', to: vault, data: '0x', value: parsed })
      else await send({ chainId: network.chain.id, label: 'Fund the vault', address: asset.address, abi: erc20Abi, functionName: 'transfer', args: [vault, parsed] })
      setAmount('')
      await mutate()
      await onDone()
      if (staking) {
        await send({ chainId: network.chain.id, label: 'Start reward streaming', address: vault, abi, functionName: 'sync' })
        await onDone()
      }
    } catch {
      // Transaction errors are shown by useSendTx; a confirmed deposit remains in the vault if sync fails.
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className={styles.card} aria-label={staking ? 'Add rewards' : 'Fund buybacks'}>
      <h3 className={styles.card__title}>{staking ? 'Add rewards yourself' : 'Fund buybacks yourself'}</h3>
      <p className={styles.card__note}>
        {staking
          ? `Send ${pair.symbol} or ${coin.symbol} to share with everyone staking. It starts paying out right away. Anyone can contribute.`
          : `Send ${pair.symbol} to spend on buybacks, or ${coin.symbol} to burn on the next run. Anyone can contribute.`}
      </p>
      <label className={styles.shell__field}>Currency
        <select value={currency} onChange={(event) => { setCurrency(event.target.value); setAmount('') }}>
          {[pair, coin].map((item) => <option key={item.address} value={item.address}>{item.symbol}</option>)}
        </select>
      </label>
      <TextField label="Amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} error={amount && !parsed ? 'Enter a positive amount within this currency’s decimal precision.' : null} hint={balance != null ? `You hold ${formatPair(balance, asset)}${asset.address === zeroAddress ? ' · leave some for gas' : ''}` : null} />
      <button className={styles.card__button} type="button" disabled={!address || !parsed || balance == null || parsed > balance || Boolean(pending) || busy} onClick={fund}>
        {busy ? <Spinner size={16} color="currentColor" label="Funding vault" /> : !address ? 'Connect a wallet to contribute' : parsed ? `Send ${formatPair(parsed, asset)}` : 'Send'}
      </button>
    </section>
  )
}
