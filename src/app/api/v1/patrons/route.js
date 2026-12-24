import pool from '@/lib/db'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { appChains } from '@/config/contracts'
import { isTxHash, paymentChain, PaymentError } from '@/lib/onchainPayment'
import { patronSettingsMessage } from '@/lib/patrons'
import { confirmContribution, creditContribution, fundingReady, quoteContribution, readGoal } from '@/lib/patronsServer'
import { resolveWallet } from '@/lib/rolesServer'
import { verifyWalletSignature } from '@/lib/walletSignature'

const treasury = normalizeAddress(process.env.PATRONS_TREASURY_ADDRESS || '')
const ids = (process.env.PATRONS_CHAIN_IDS || '').split(',').map(Number)
const networks = appChains.filter((chain) => !chain.testnet && ids.includes(chain.id))
const configured = isEvmAddress(treasury) && !/^0x0+$/.test(treasury)

export async function GET(request) {
  const available = await fundingReady()
  const chains = available && configured
    ? networks.map(({ id, name, nativeCurrency }) => ({ id, name, symbol: nativeCurrency.symbol, decimals: nativeCurrency.decimals }))
    : []
  const wallet = normalizeAddress(new URL(request.url).searchParams.get('wallet'))
  let visible = false
  if (available && isEvmAddress(wallet)) {
    const [[row]] = await pool.execute('SELECT is_public FROM patron_visibility WHERE wallet = ?', [wallet])
    visible = Boolean(row?.is_public)
  }
  return Response.json({ chains, available, visible, goal: available ? await readGoal() : 0 }, {
    headers: { 'Cache-Control': 'no-store' },
  })
}

export async function POST(request) {
  try {
    const body = await request.json()
    const chain = networks.find(({ id }) => id === body.chainId)
    if (!chain || !configured || !(await fundingReady())) throw new PaymentError(503, 'Funding is unavailable on this network.')
    const payer = normalizeAddress(body.wallet)
    if (!isEvmAddress(payer) || payer === treasury) throw new PaymentError(400, 'Check the connected wallet.')

    const result = body.txHash === undefined
      ? await quoteContribution(chain, payer, treasury, body.usd)
      : await confirmContribution(chain, payer, treasury, body)
    return Response.json(result)
  } catch (error) {
    if (error instanceof PaymentError) return Response.json({ error: error.message }, { status: error.status })
    return Response.json({ error: 'Could not process this request. Try again.' }, { status: 503 })
  }
}

export async function PATCH(request) {
  try {
    const { setting, value, wallet: input, signature, nonce, chainId } = await request.json()
    const wallet = normalizeAddress(input)
    if (!isEvmAddress(wallet) || typeof nonce !== 'string' || !/^[0-9a-f]{32}$/.test(nonce)) {
      throw new PaymentError(400, 'Invalid wallet or challenge.')
    }
    if ((setting === 'goal' || setting === 'receipt') && wallet !== normalizeAddress(process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS)) {
      throw new PaymentError(403, 'Only the HUP admin can change this.')
    }
    if (setting === 'receipt') {
      if (!configured) throw new PaymentError(503, 'Set PATRONS_TREASURY_ADDRESS first.')
      if (typeof value?.recipient !== 'string' || !isTxHash(value.txHash) || typeof value.show !== 'boolean') {
        throw new PaymentError(400, 'Check the profile and transaction hash.')
      }
      if (!Number.isSafeInteger(value.cents) || value.cents < 0) throw new PaymentError(400, 'Invalid USD value.')
      paymentChain(value.networkId)
    } else if (setting === 'goal') {
      if (!Number.isSafeInteger(value) || value < 0 || Math.round(value / 100 * 100) !== value) {
        throw new PaymentError(400, 'Invalid USD goal.')
      }
    } else if (setting !== 'visibility' || typeof value !== 'boolean') {
      throw new PaymentError(400, 'Invalid setting.')
    }
    if (!(await fundingReady())) throw new PaymentError(503, 'Apply the patron funding migration first.')
    const message = patronSettingsMessage({ setting, value, wallet, nonce })
    if (!(await verifyWalletSignature(wallet, message, signature, { chainId }))) {
      throw new PaymentError(401, 'Wallet signature does not match.')
    }
    const [burn] = await pool.execute(
      'DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [nonce, wallet],
    )
    if (!burn.affectedRows) throw new PaymentError(401, 'Challenge expired. Try signing again.')

    if (setting === 'receipt') {
      const recipient = await resolveWallet(value.recipient)
      if (!isEvmAddress(recipient)) throw new PaymentError(404, 'No profile matches that address or handle.')
      const credited = await creditContribution(paymentChain(value.networkId), recipient, treasury, value)
      return Response.json({ success: true, ...credited })
    }

    if (setting === 'goal') {
      await pool.execute(
        'INSERT INTO patron_funding (id, goal_cents) VALUES (1, ?) ON DUPLICATE KEY UPDATE goal_cents = VALUES(goal_cents)',
        [value],
      )
    } else {
      await pool.execute(
        'INSERT INTO patron_visibility (wallet, is_public) VALUES (?, ?) ON DUPLICATE KEY UPDATE is_public = VALUES(is_public)',
        [wallet, value],
      )
    }
    return Response.json({ success: true })
  } catch (error) {
    if (error instanceof PaymentError) return Response.json({ error: error.message }, { status: error.status })
    return Response.json({ error: 'Could not save your setting.' }, { status: 503 })
  }
}
