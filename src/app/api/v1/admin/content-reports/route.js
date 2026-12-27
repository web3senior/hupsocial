/**
 * @file api/v1/admin/content-reports/route.js
 * @description Reported intros, songs and artists. Reporters are not public, so GET answers only to
 * a live admin pass. POST takes one of them down or keeps it: a write, so it takes a signature from
 * the admin wallet over contentDecisionMessage plus a fresh nonce, burned before anything is changed.
 */

import { NextResponse } from 'next/server'
import { hasAdminPass } from '@/lib/adminPassServer'
import { contentDecisionMessage, isContentDecision, isContentReportKind } from '@/lib/contentReports'
import { ContentReportError, decideContentReport, listContentReports } from '@/lib/contentReportsServer'
import pool from '@/lib/db'
import { verifyWalletSignature } from '@/lib/walletSignature'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()

const refuse = (error, status) => NextResponse.json({ success: false, error }, { status })

export async function GET(request) {
  if (!(await hasAdminPass(request))) return refuse('Sign in as the admin to read reports.', 401)
  const { searchParams } = new URL(request.url)
  try {
    const data = await listContentReports(pool, { status: searchParams.get('status'), page: searchParams.get('page') })
    return NextResponse.json({ success: true, data })
  } catch (error) {
    console.error('[ADMIN_CONTENT_REPORTS_READ_ERROR]:', error.message)
    return refuse('Could not read reports.', 500)
  }
}

export async function POST(request) {
  if (!ADMIN_WALLET) return refuse('Admin is not configured.', 503)
  try {
    const { decision, kind, subject, signature, nonce, chainId } = (await request.json().catch(() => null)) ?? {}
    if (!isContentDecision(decision) || !isContentReportKind(kind) || typeof subject !== 'string' || !signature || !nonce) {
      return refuse('decision, kind, subject, signature and nonce are required.', 400)
    }
    if (!(await verifyWalletSignature(ADMIN_WALLET, contentDecisionMessage({ decision, kind, subject, nonce }), signature, { chainId }))) {
      return refuse('Forbidden', 403)
    }
    const [burn] = await pool.execute('DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [nonce, ADMIN_WALLET])
    if (!burn.affectedRows) return refuse('Invalid or expired nonce', 401)
    return NextResponse.json({ success: true, data: await decideContentReport(pool, { kind, subject, decision }) })
  } catch (error) {
    if (error instanceof ContentReportError) return refuse(error.message, error.status)
    console.error('[ADMIN_CONTENT_REPORTS_WRITE_ERROR]:', error.message)
    return refuse('Could not save the decision.', 500)
  }
}
