/**
 * @file api/v1/admin/island-seasons/route.js
 * @description The admin's Hup Island seasons, behind the admin pass (lib/adminPassServer.js). GET:
 * every season with its hunters, winner and payment; `?proof=<id>` one season's record of who found
 * each golden piece when (and by which dig), who completed all four when, and the winning dig. POST `{ action: 'create', name, jackpotLyx,
 * startsAt, endsAt }` starts one (its chest hidden on a random mini island); `{ action: 'update', id,
 * name, jackpotLyx, startsAt, endsAt }` changes one nobody has won yet; `{ action: 'end', id }`
 * ends one early; `{ action: 'paid', id, txHash }` records the transfer that paid its winner.
 * Digging: GET `?round=1` the round now (its period and how many spots are dug); `?digs=1&page=n` one
 * page (50) of everyone's digs, newest first, `?digs=1&wallet=0x…` one player's counts, rounds and last 200 digs;
 * `?rounds=<YYYYMMDD-n|now>` who dug in a round and who didn't, in full (free and bought, the day's
 * count toward the cap); POST
 * `{ action: 'reset-round' }` brings back every spot dug this round, `{ action: 'reset-digger', wallet }`
 * refills one player's free digs for the round and clears their count toward today's cap.
 * Owners: GET `?owners=1` every island owner with their islands, and how many are sold of all there are.
 */

import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import {
  createSeason,
  digRound,
  diggerReport,
  endSeason,
  listSeasons,
  readDigLogPage,
  readRoundReport,
  recordSeasonPayment,
  resetDigRound,
  resetDigger,
  seasonProof,
  updateSeason,
} from '@/lib/islandDig'
import { IslandError, listIslandOwners } from '@/lib/islandShop'
import { fail, ok } from '../../islands/_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const params = new URL(request.url).searchParams
    if (params.get('round')) return ok(await digRound(pool))
    if (params.get('rounds')) return ok(await readRoundReport(pool, params.get('rounds'), { full: true }))
    if (params.get('digs')) {
      const wallet = params.get('wallet')
      return ok(wallet ? await diggerReport(pool, wallet) : await readDigLogPage(pool, params.get('page')))
    }
    if (params.get('owners')) return ok(await listIslandOwners(pool))
    const proof = params.get('proof')
    if (proof) return ok(await seasonProof(pool, Number(proof)))
    return ok(await listSeasons(pool))
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_SEASONS_ERROR', 'Could not load the seasons')
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'create') return ok(await createSeason(pool, body))
    if (body?.action === 'update') return ok(await updateSeason(pool, Number(body.id), body))
    if (body?.action === 'end') return ok(await endSeason(pool, Number(body.id)))
    if (body?.action === 'paid') return ok(await recordSeasonPayment(pool, Number(body.id), body.txHash))
    if (body?.action === 'reset-round') return ok(await resetDigRound(pool))
    if (body?.action === 'reset-digger') return ok(await resetDigger(pool, body.wallet))
    throw new IslandError('Unknown action')
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_SEASONS_ERROR', 'Could not save that')
  }
}
