/**
 * @file api/v1/admin/island-market/route.js
 * @description The island real estate market, for the admin, behind the admin pass
 * (lib/adminPassServer.js). GET: the market contract's address (the admin's setting), what it
 * says onchain (fee, treasury, owner, version), the island treasury to deploy it with, and sales
 * so far, and whether owners may transfer islands to other wallets; and the escrowed offers
 * contract (lib/islandOffers.js): its address, what it says onchain, and the signer address this
 * server signs tickets as (the one to deploy it with). POST `{ action: 'address', address }` sets
 * the market contract (empty turns buying off); `{ action: 'offersAddress', address }` the offers
 * contract (empty turns offers off); `{ action: 'transfers', open }` turns transfers on or off.
 */

import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { MARKET_CHAIN_ID, readMarketAddress, readMarketContract, readTransfersOpen, setMarketAddress, setTransfersOpen } from '@/lib/islandMarket'
import { readOffersAddress, readOffersContract, setOffersAddress, ticketSignerAddress } from '@/lib/islandOffers'
import { IslandError, islandTreasury } from '@/lib/islandShop'
import { fail, ok } from '../../islands/_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const read = async () => {
  const address = await readMarketAddress(pool)
  const [[sold]] = await pool.execute("SELECT COUNT(*) AS sales, COUNT(DISTINCT plot_id) AS islands FROM island_plot_history WHERE kind = 'sale'")
  const [[listed]] = await pool.execute('SELECT COUNT(*) AS n FROM island_listings')
  const [[signed]] = await pool.execute('SELECT COUNT(*) AS n FROM island_market_signatures')
  const [sums] = await pool.execute("SELECT price_wei FROM island_plot_history WHERE kind = 'sale'")
  const volumeWei = sums.reduce((total, row) => total + BigInt(row.price_wei || 0), 0n).toString()
  const offersAddress = await readOffersAddress(pool)
  const [held] = await pool.execute("SELECT price_wei FROM island_offers WHERE chain_offer_id IS NOT NULL AND status = 'open'")
  return {
    address,
    chainId: MARKET_CHAIN_ID,
    contract: await readMarketContract(address, { fresh: true }),
    treasury: islandTreasury(),
    transfers: await readTransfersOpen(pool),
    stats: { sales: Number(sold.sales), islands: Number(sold.islands), listed: Number(listed.n), signed: Number(signed.n), volumeWei },
    offers: {
      address: offersAddress,
      contract: await readOffersContract(offersAddress, { fresh: true }),
      signer: ticketSignerAddress(),
      open: held.length,
      heldWei: held.reduce((total, row) => total + BigInt(row.price_wei || 0), 0n).toString(),
    },
  }
}

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    return ok(await read())
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_MARKET_ERROR', 'Could not load island real estate')
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'address') await setMarketAddress(pool, body.address)
    else if (body?.action === 'offersAddress') await setOffersAddress(pool, body.address)
    else if (body?.action === 'transfers') await setTransfersOpen(pool, body.open === true)
    else throw new IslandError('Unknown action')
    return ok(await read())
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_MARKET_ERROR', 'Could not save that')
  }
}
