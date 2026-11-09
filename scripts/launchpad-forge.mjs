// Runs the launchpad's Foundry suite (src/contracts/launchpad/test) against Base Sepolia and
// Arbitrum Sepolia forks, each behind a local read-only proxy: it retries flaky upstream calls,
// refuses every write method, and answers "not found" for transactions that only exist on the fork.
// Node's HTTPS transport also avoids the fork client's intermittent native TLS failures.
//
//   node scripts/launchpad-forge.mjs [forge test args]   e.g. --match-test Stock -vv
//   node scripts/launchpad-forge.mjs --mainnet -vv       every CCIP route between the launch mainnets
// BASE_RPC / ARB_RPC override the endpoints. Arbitrum defaults to its official RPC, because
// publicnode prunes the forked block's state mid-run.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

const root = resolve('src/contracts/launchpad')
const forge = process.env.FORGE_BIN || resolve('node_modules/@foundry-rs/forge-win32-amd64/bin/forge.exe')

const ALLOWED = new Set([
  'eth_chainId', 'net_version', 'eth_blockNumber', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getTransactionByHash',
  'eth_getTransactionByBlockHashAndIndex', 'eth_getTransactionCount', 'eth_getTransactionReceipt', 'eth_getBalance', 'eth_getCode',
  'eth_getStorageAt', 'eth_getProof', 'eth_getLogs', 'eth_call', 'eth_feeHistory', 'eth_gasPrice',
])
const NOT_FOUND_ON_UPSTREAM = new Set(['eth_getTransactionReceipt', 'eth_getTransactionByHash'])
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

async function upstream(url, request) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: request.method, params: request.params || [] }),
    signal: AbortSignal.timeout(10_000),
  })
  const json = await response.json()
  if (json.error) throw Object.assign(new Error(json.error.message), { rpc: json.error })
  return json.result
}

// Rotates through the chain's endpoints on failure, so one slow RPC cannot stall a fork
async function proxy(urls) {
  async function handle(request) {
    if (!ALLOWED.has(request.method)) return { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Read-only fork proxy' } }
    let error
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return { jsonrpc: '2.0', id: request.id, result: await upstream(urls[attempt % urls.length], request) }
      } catch (caught) {
        error = caught
        if (attempt < 4) await wait(500 * (attempt + 1))
      }
    }
    if (NOT_FOUND_ON_UPSTREAM.has(request.method)) return { jsonrpc: '2.0', id: request.id, result: null }
    return { jsonrpc: '2.0', id: request.id, error: { code: error.rpc?.code || -32000, message: error.message, data: error.rpc?.data } }
  }

  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    try {
      const input = JSON.parse(body)
      const output = Array.isArray(input) ? await Promise.all(input.map(handle)) : await handle(input)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(output))
    } catch (error) {
      res.writeHead(400)
      res.end(error.message)
    }
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

// --mainnet runs only the route test across the seven launch mainnets, each behind its own proxy.
// Arbitrum and Robinhood default to their official RPCs, which keep the forked block's state.
const MAINNET_RPCS = {
  ARBITRUM_RPC: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'],
  ETHEREUM_RPC: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
  ROBINHOOD_RPC: ['https://rpc.mainnet.chain.robinhood.com', 'https://robinhood-rpc.publicnode.com'],
  AVALANCHE_RPC: ['https://avalanche-c-chain-rpc.publicnode.com', 'https://api.avax.network/ext/bc/C/rpc'],
  MONAD_RPC: ['https://rpc.monad.xyz', 'https://monad-mainnet-rpc.publicnode.com'],
  BSC_RPC: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org'],
  BASE_MAINNET_RPC: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'],
}

const mainnet = process.argv.includes('--mainnet')
const args = process.argv.slice(2).filter((arg) => arg !== '--mainnet')
const upstreams = mainnet
  ? Object.fromEntries(Object.entries(MAINNET_RPCS).map(([name, urls]) => [name, process.env[name] ? [process.env[name]] : urls]))
  : { BASE_RPC: [process.env.BASE_RPC || 'https://base-sepolia-rpc.publicnode.com'], ARB_RPC: [process.env.ARB_RPC || 'https://sepolia-rollup.arbitrum.io/rpc'] }

const proxies = Object.fromEntries(await Promise.all(Object.entries(upstreams).map(async ([name, url]) => [name, await proxy(url)])))
const env = { ...process.env, ...Object.fromEntries(Object.entries(proxies).map(([name, p]) => [name, p.url])) }
if (mainnet) {
  env.LAUNCHPAD_MAINNET = 'true'
  args.push('--match-path', 'test/HupLaunchpadMainnet.t.sol')
}

const child = spawn(forge, ['test', ...args], { cwd: root, stdio: 'inherit', env })
child.on('exit', (code) => {
  for (const p of Object.values(proxies)) p.close()
  process.exit(code ?? 1)
})
