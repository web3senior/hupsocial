// A paying agent, end to end: calls a paid Hup skill, answers the 402 by signing a USDC
// authorization, and prints the data plus the settlement. Not part of `pnpm skills:test` — it
// spends real (testnet) USDC.
//
//   BUYER_PRIVATE_KEY=0x… node src/tests/skills/buyer.mjs [url]
//
// The key's wallet needs USDC on the network the server charges on (Base Sepolia by default:
// https://faucet.circle.com). Default URL: Token Security for USDC on Base, on the local dev server.
import { x402Client, wrapFetchWithPayment } from '@x402/fetch'
import { registerExactEvmScheme } from '@x402/evm/exact/client'
import { decodePaymentResponseHeader } from '@x402/core/http'
import { privateKeyToAccount } from 'viem/accounts'

const url = process.argv[2] ?? 'http://localhost:3000/api/v1/skills/security?chainId=8453&token=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const key = process.env.BUYER_PRIVATE_KEY
if (!/^0x[0-9a-fA-F]{64}$/.test(key ?? '')) {
  console.error('Set BUYER_PRIVATE_KEY to a 0x-prefixed private key of a wallet holding testnet USDC.')
  process.exit(1)
}

const account = privateKeyToAccount(key)
const client = new x402Client()
registerExactEvmScheme(client, { signer: account })
const pay = wrapFetchWithPayment(fetch, client)

console.log(`Buyer ${account.address}\nCalling ${url}`)
const response = await pay(url)
const body = await response.json().catch(() => null)
console.log(`HTTP ${response.status}`)
console.log(JSON.stringify(body, null, 2))

const header = response.headers.get('PAYMENT-RESPONSE') || response.headers.get('X-PAYMENT-RESPONSE')
if (header) console.log('Settlement:', decodePaymentResponseHeader(header))
else console.log('No settlement header (a failed call is not charged).')
