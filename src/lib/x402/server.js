/**
 * @file lib/x402/server.js
 * @description Hup's x402 seller side: one resource server shared by every paid skill route, and
 * `paidSkill()` to wrap a route handler with it. Server-only.
 *
 * Settlement runs through @x402/next's `withX402`, which settles only after the handler answers
 * below 400 — so a skill that fails (upstream down, no data) costs the caller nothing. Input is
 * checked before the payment challenge, so a malformed call or an unsupported chain gets a free 400
 * instead of a 402 for something that could never succeed.
 *
 * Network and facilitator come from env so going live is configuration, not code:
 *   X402_NETWORK           eip155:84532 (Base Sepolia, default) or eip155:8453 (Base)
 *   X402_FACILITATOR_URL   default https://x402.org/facilitator (testnet only)
 *   X402_PAY_TO            the Base address that receives USDC (default: Hup's fee wallet)
 */

import { withX402, x402ResourceServer } from '@x402/next'
import { HTTPFacilitatorClient } from '@x402/core/server'
import { decodePaymentResponseHeader } from '@x402/core/http'
import { ExactEvmScheme } from '@x402/evm/exact/server'
import { isAddress } from 'viem'
import { skillEndpoint } from '@/config/skills'
import { STOCK_TRADE_FEE } from '@/config/stocks'
import { logSkillCall } from '@/lib/skills/calls'

// --- Config ---

const BASE_SEPOLIA = 'eip155:84532'
const BASE_MAINNET = 'eip155:8453'
const DEFAULT_FACILITATOR = 'https://x402.org/facilitator'
const FACILITATOR_TIMEOUT_MS = 15_000

export const x402Network = () => (process.env.X402_NETWORK === BASE_MAINNET ? BASE_MAINNET : BASE_SEPOLIA)

const payTo = () => {
  const configured = process.env.X402_PAY_TO
  return configured && isAddress(configured) ? configured : STOCK_TRADE_FEE.recipient
}

/* Built on first use, not at import: env is read at request time and `next build` never contacts
   the facilitator while it collects route modules. */
let resourceServer = null
const getResourceServer = () => {
  if (!resourceServer) {
    const facilitator = new HTTPFacilitatorClient({
      url: process.env.X402_FACILITATOR_URL || DEFAULT_FACILITATOR,
      timeoutMs: FACILITATOR_TIMEOUT_MS,
    })
    resourceServer = new x402ResourceServer(facilitator).register(x402Network(), new ExactEvmScheme())
  }
  return resourceServer
}

const siteOrigin = () => (process.env.NEXT_PUBLIC_BASE_URL || 'https://hup.social').replace(/\/+$/, '')

/** The x402 route config for one catalog endpoint: price, network, and what the Bazaar shows. */
const routeConfigFor = ({ skill, endpoint }) => ({
  accepts: {
    scheme: 'exact',
    price: `$${endpoint.priceUsd}`,
    network: x402Network(),
    payTo: payTo(),
  },
  description: `${skill.name}: ${endpoint.summary}`,
  mimeType: 'application/json',
  serviceName: 'Hup Skills',
  tags: [skill.category, skill.slug],
  iconUrl: `${siteOrigin()}/icon-192x192.png`,
})

// --- Logic ---

const readSettlement = (response) => {
  const header = response.headers.get('PAYMENT-RESPONSE') || response.headers.get('X-PAYMENT-RESPONSE')
  if (!header) return null
  try {
    return decodePaymentResponseHeader(header)
  } catch {
    return null
  }
}

/**
 * Wraps a skill's route handler with x402 payment.
 *
 * @param {string} endpointId An endpoint id from config/skills.js.
 * @param {(request: Request, input: object) => Promise<Response>} handler Runs only once paid;
 *   gets the validated input. Answer 4xx/5xx and the payment is not settled.
 * @param {(request: Request) => {input?: object, error?: Response}} validate Parses the query;
 *   an `error` response goes back free, before any payment is asked for.
 * @returns {(request: Request) => Promise<Response>}
 */
export const paidSkill = (endpointId, handler, validate) => {
  const entry = skillEndpoint(endpointId)
  if (!entry) throw new Error(`Unknown skill endpoint: ${endpointId}`)

  let protectedHandler = null
  // The validated input rides on the request object, so the paid handler never parses twice
  const inputs = new WeakMap()

  return async (request) => {
    const { input, error } = validate(request)
    if (error) return error

    protectedHandler ??= withX402(
      (paidRequest) => handler(paidRequest, inputs.get(paidRequest) ?? validate(paidRequest).input),
      routeConfigFor(entry),
      getResourceServer(),
    )

    const startedAt = Date.now()
    inputs.set(request, input)
    const response = await protectedHandler(request)
    if (response.status === 402) return response

    const settlement = readSettlement(response)
    logSkillCall({
      endpoint: endpointId,
      chainId: input.chainId,
      status: settlement?.success ? 'settled' : response.ok ? 'unsettled' : 'failed',
      payer: settlement?.payer ?? null,
      amountUsd: settlement?.success ? entry.endpoint.priceUsd : 0,
      network: settlement?.network ?? null,
      txHash: settlement?.transaction ?? null,
      latencyMs: Date.now() - startedAt,
    })
    return response
  }
}
