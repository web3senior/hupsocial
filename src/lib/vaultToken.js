import { erc20Abi, parseUnits, zeroAddress } from 'viem'

export function parseVaultAmount(value, decimals) {
  if (!/^\d+(\.\d+)?$/.test(value) || (value.split('.')[1]?.length ?? 0) > decimals) return null
  try {
    const amount = parseUnits(value, decimals)
    return amount > 0n && amount < 2n ** 256n ? amount : null
  } catch {
    return null
  }
}

export async function readVaultToken(client, address, nativeCurrency) {
  if (address === zeroAddress) return { ...nativeCurrency, address, kind: 'native' }
  const code = await client.getCode({ address })
  if (!code || code === '0x') throw new Error('No token contract exists at this address on this network.')
  const [decimals, symbol] = await Promise.all([
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }).catch(() => 'TOKEN'),
  ])
  return { address, decimals: Number(decimals), symbol, kind: 'erc20' }
}
