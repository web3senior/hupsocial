// Rebuilds src/config/ondoStocks.json: Ondo's tokenized stocks on Ethereum mainnet.
//
// Ondo publishes no keyless list API, so the candidates come from CoinGecko's coin list (every
// "(Ondo Tokenized …)" coin with an Ethereum address). CoinGecko is only where a candidate comes
// from, never why it is trusted: each one is kept only if it is the beacon proxy every genuine Ondo
// token is (its EIP-1967 beacon slot holds ONDO_BEACON) and has a positive supply. Symbol, name and
// decimals are read from the token itself. lib/stocks/universe.js re-checks the beacon on every load.
//
// Ondo adds stocks over time; rerun this to pick them up, then review the diff.
//
//   node scripts/ondo-stocks.mjs
//   RPC_URL_1=https://… node scripts/ondo-stocks.mjs   a different Ethereum endpoint
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPublicClient, erc20Abi, getAddress, http, isAddress, isAddressEqual } from 'viem'
import { mainnet } from 'viem/chains'

// Keep in sync with ONDO_BEACON in src/config/stocks.js
const ONDO_BEACON = '0x985462c9aa4d6c3ad59ae6e1e9c0c11347ed1598'
const BEACON_SLOT = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50'
const OUT = resolve('src/config/ondoStocks.json')

const client = createPublicClient({
  chain: mainnet,
  transport: http(process.env.RPC_URL_1 || 'https://ethereum-rpc.publicnode.com', { batch: { batchSize: 100 }, timeout: 30_000 }),
})

const response = await fetch('https://api.coingecko.com/api/v3/coins/list?include_platform=true', { signal: AbortSignal.timeout(60_000) })
if (!response.ok) throw new Error(`CoinGecko answered ${response.status}`)
const candidates = (await response.json())
  .filter((coin) => /\(Ondo Tokenized/i.test(coin.name) && isAddress(coin.platforms?.ethereum ?? ''))
  .map((coin) => getAddress(coin.platforms.ethereum))
console.log(`${candidates.length} candidates from CoinGecko`)

const read = (address, functionName) => client.readContract({ address, abi: erc20Abi, functionName }).catch(() => null)

const stocks = []
const CHUNK = 50
for (let index = 0; index < candidates.length; index += CHUNK) {
  const chunk = candidates.slice(index, index + CHUNK)
  const rows = await Promise.all(
    chunk.map(async (address) => {
      const [slot, symbol, name, decimals, supply] = await Promise.all([
        client.getStorageAt({ address, slot: BEACON_SLOT }).catch(() => null),
        read(address, 'symbol'),
        read(address, 'name'),
        read(address, 'decimals'),
        read(address, 'totalSupply'),
      ])
      return { address, slot, symbol, name, decimals, supply }
    }),
  )
  for (const row of rows) {
    if (!row.slot || !isAddressEqual(`0x${row.slot.slice(-40)}`, ONDO_BEACON)) continue
    if (!row.supply || !row.symbol || !/on$/.test(row.symbol)) continue
    stocks.push({
      symbol: row.symbol,
      // "NVIDIA (Ondo Tokenized)" → "NVIDIA"
      name: String(row.name || row.symbol).replace(/\s*\(Ondo Tokenized[^)]*\)\s*$/i, '').trim(),
      address: row.address,
      decimals: Number(row.decimals ?? 18),
    })
  }
}

if (!stocks.length) throw new Error('No candidate passed the beacon check: the RPC is likely down, nothing written')
stocks.sort((a, b) => a.symbol.localeCompare(b.symbol))
writeFileSync(OUT, `${JSON.stringify(stocks, null, 2)}\n`)
console.log(`${stocks.length} genuine, minted Ondo stocks written to ${OUT}`)
